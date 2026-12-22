// altaria web: serves the PWA and proxies SoundCloud's public api-v2.
// The browser cannot call api-v2 or discover a client id itself (CORS), so this does it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
import { cleanLibrary } from './public/library.js';
import { toM4a } from './m4a.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TIMEOUT = 20000;
const BODY_LIMIT = 10 * 1024 * 1024;
const SONG_MAX_SECONDS = 3600; // shortcut: songs are joined in memory, write them to disk to allow longer sets
const SONG_CACHE = 3;
const SESSION_DAYS = 365;
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
};

// Audio is only proxied from SoundCloud's own CDNs, so this is not an open proxy.
export function isMediaUrl(value, extraHost) {
  let u;
  try { u = new URL(value); } catch { return false; }
  if (extraHost && u.host === extraHost) return true;
  return u.protocol === 'https:' &&
    /(^|\.)(sndcdn\.com|soundcloud\.cloud|soundcloud\.com)$/.test(u.hostname);
}

// soundcloud.com, m., www. and on. (the app's short share links). Anything else is refused,
// so /api/resolve cannot be used to make the server fetch arbitrary URLs.
export function isSoundCloudLink(value, testHost) {
  let u;
  try { u = new URL(value); } catch { return false; }
  if (testHost && u.host === testHost) return true;
  return u.protocol === 'https:' && /^((www|m|on)\.)?soundcloud\.com$/.test(u.hostname);
}

// Points every segment, key and init-map URI of an HLS playlist back through /api/media.
export function rewritePlaylist(text, baseUrl) {
  const wrap = (ref) => '/api/media?u=' + encodeURIComponent(new URL(ref, baseUrl).href);
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, ref) => `URI="${wrap(ref)}"`);
    return wrap(t);
  }).join('\n');
}

// Same order as the Flutter app: full streams before previews, progressive first, then aac.
export function playbackOrder(track) {
  const all = (track?.media?.transcodings ?? []).filter(
    (t) => t.url && ['progressive', 'hls'].includes(t.format?.protocol));
  const full = all.filter((t) => !t.snipped);
  const rank = (t) => t.format.protocol === 'progressive' ? 0
    : ({ aac_160k: 1, aac_96k: 2, abr_sq: 9 })[t.preset] ?? 5;
  return (full.length ? full : all).sort((a, b) => rank(a) - rank(b));
}

// "alice:pw,bob:pw2" -> Map. Names become file names, so they are restricted.
export function parseUsers(value) {
  const users = new Map();
  for (const pair of (value ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const i = pair.indexOf(':');
    const name = pair.slice(0, i).toLowerCase();
    if (i < 1 || !/^[a-z0-9_-]{1,32}$/.test(name) || i === pair.length - 1) {
      throw new Error(`ALTARIA_USERS: "${pair.slice(0, Math.max(i, 0)) || pair}" needs to be name:password, name a-z 0-9 _ -`);
    }
    users.set(name, pair.slice(i + 1));
  }
  return users;
}

const sameSecret = (a, b) => crypto.timingSafeEqual(
  crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > BODY_LIMIT) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

export function createApp({
  api = 'https://api-v2.soundcloud.com',
  player = 'https://soundcloud.com/',
  assetPrefix = 'https://a-v2.sndcdn.com/assets/',
  testHost, // tests only: treated as a SoundCloud host
  users = new Map(), // empty: no login, one shared library
  dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data'),
} = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const secretFile = path.join(dataDir, 'secret');
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  const secret = fs.readFileSync(secretFile, 'utf8').trim();
  const loginRequired = users.size > 0;

  const sign = (value) => crypto.createHmac('sha256', secret).update(value).digest('base64url');
  function sessionUser(req) {
    if (!loginRequired) return 'default';
    const raw = /(?:^|;\s*)altaria=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    const [name, exp, sig] = (raw ?? '').split('.');
    if (!name || !sig || !users.has(name) || Number(exp) < Date.now()) return null;
    return sameSecret(sig, sign(`${name}.${exp}`)) ? name : null;
  }
  function setSession(req, res, name) {
    const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    if (!name) return res.setHeader('Set-Cookie', `altaria=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
    const exp = Date.now() + SESSION_DAYS * 864e5;
    res.setHeader('Set-Cookie', `altaria=${name}.${exp}.${sign(`${name}.${exp}`)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
  }

  const libraryFile = (name) => path.join(dataDir, `library-${name}.json`);
  function readLibrary(name) {
    try { return JSON.parse(fs.readFileSync(libraryFile(name), 'utf8')); } catch { return { rev: 0, library: null }; }
  }
  function writeLibrary(name, doc) {
    const tmp = libraryFile(name) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(doc));
    fs.renameSync(tmp, libraryFile(name)); // atomic, so a crash never leaves half a file
  }
  let clientId = null;
  let discovery = null;

  const get = (url, headers = {}) =>
    fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(TIMEOUT) });

  async function discover() {
    const page = await get(player);
    if (!page.ok) throw new Error(`Could not load the SoundCloud player page (${page.status})`);
    const html = await page.text();
    const esc = assetPrefix.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const assets = [...new Set(html.match(new RegExp(esc + '[^"\\s]+\\.js', 'g')) ?? [])];
    if (!assets.length) throw new Error('The SoundCloud player page referenced no assets');
    for (const asset of assets.slice(0, 12)) {
      const r = await get(asset);
      if (!r.ok) continue;
      const m = (await r.text()).match(/client_id:"([A-Za-z0-9]{32})"/);
      if (m) return m[1];
    }
    throw new Error('No client id in the SoundCloud player assets');
  }

  // Concurrent callers share one discovery.
  function rediscover() {
    discovery ??= discover().then((id) => (clientId = id)).finally(() => (discovery = null));
    return discovery;
  }

  async function scGet(url) {
    const stale = clientId ?? (await rediscover());
    const withId = (id) => { const u = new URL(url); u.searchParams.set('client_id', id); return u; };
    let r = await get(withId(stale));
    if (r.status === 401) {
      const fresh = clientId !== stale ? clientId : await rediscover();
      if (fresh !== stale) r = await get(withId(fresh));
    }
    return r;
  }

  async function resolveStream(id) {
    const tr = await scGet(`${api}/tracks/${encodeURIComponent(id)}`);
    if (!tr.ok) return { status: tr.status, body: { error: `SoundCloud returned HTTP ${tr.status}` } };
    const candidates = playbackOrder(await tr.json());
    for (const c of candidates) {
      const r = await scGet(c.url);
      if (r.status === 404) continue;
      if (!r.ok) return { status: 502, body: { error: `SoundCloud returned HTTP ${r.status}` } };
      const { url } = await r.json();
      if (!url) continue;
      const hls = c.format.protocol === 'hls';
      return { status: 200, body: { type: hls ? 'hls' : 'progressive', src: hls ? '/api/hls?u=' + encodeURIComponent(url) : url } };
    }
    return { status: 422, body: { error: 'This track cannot be played' } };
  }

  // HLS playlist URL -> the whole song as one .m4a. Players ask for a file in several
  // ranges, so the last few are kept.
  const songs = new Map();
  function joinedSong(url) {
    if (!songs.has(url)) {
      if (songs.size >= SONG_CACHE) songs.delete(songs.keys().next().value);
      const song = joinSong(url);
      songs.set(url, song);
      song.catch(() => songs.delete(url));
    }
    return songs.get(url);
  }
  async function joinSong(url) {
    const bytes = async (ref) => {
      const target = new URL(ref, url).href;
      if (!isMediaUrl(target, testHost)) throw new Error('Not a SoundCloud media URL');
      const r = await get(target);
      if (!r.ok) throw new Error(`CDN returned HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    };
    const list = (await bytes(url)).toString('utf8');
    const seconds = [...list.matchAll(/^#EXTINF:([\d.]+)/gm)].reduce((sum, m) => sum + Number(m[1]), 0);
    if (seconds > SONG_MAX_SECONDS) throw new Error('Too long to join');
    const init = /^#EXT-X-MAP:.*URI="([^"]+)"/m.exec(list)?.[1];
    if (!init) throw new Error('Not an MP4 stream');
    const refs = list.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    const parts = [];
    for (let i = 0; i < refs.length; i += 8) parts.push(...await Promise.all(refs.slice(i, i + 8).map(bytes)));
    return toM4a(await bytes(init), parts);
  }

  // Safari only plays files from servers that answer range requests.
  function sendRange(req, res, buf, type) {
    const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '') ?? [];
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const ranged = !!(from || to);
    const start = from ? Number(from) : to ? Math.max(0, buf.length - Number(to)) : 0;
    const end = from && to ? Math.min(Number(to), buf.length - 1) : buf.length - 1;
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${buf.length}` }); return res.end(); }
    if (ranged) headers['Content-Range'] = `bytes ${start}-${end}/${buf.length}`;
    res.writeHead(ranged ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
    res.end(req.method === 'HEAD' ? undefined : buf.subarray(start, end + 1));
  }

  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;

    if (p === '/api/session' && req.method === 'GET') {
      const user = sessionUser(req);
      return json(res, user ? 200 : 401, { user, loginRequired });
    }
    if (p === '/api/login' && req.method === 'POST') {
      const { user = '', password = '' } = await readBody(req);
      const name = String(user).trim().toLowerCase();
      if (!users.has(name) || !sameSecret(String(password), users.get(name))) {
        await new Promise((r) => setTimeout(r, 600)); // slows down guessing
        return json(res, 401, { error: 'Wrong name or password' });
      }
      setSession(req, res, name);
      return json(res, 200, { user: name });
    }
    if (p === '/api/logout' && req.method === 'POST') { setSession(req, res, null); return json(res, 200, {}); }

    const user = p.startsWith('/api/') ? sessionUser(req) : 'static';
    if (!user) return json(res, 401, { error: 'Log in first', loginRequired });

    if (p === '/api/library') {
      if (req.method === 'GET') return json(res, 200, readLibrary(user));
      if (req.method === 'PUT') {
        const body = await readBody(req);
        const current = readLibrary(user);
        // A stale rev means another device saved first; the client merges and retries.
        if (body.rev !== current.rev) return json(res, 409, { error: 'Library changed on another device', rev: current.rev });
        let library;
        try { library = cleanLibrary(body.library); } catch (e) { return json(res, 400, { error: e.message }); }
        const doc = { rev: current.rev + 1, savedAt: new Date().toISOString(), library };
        writeLibrary(user, doc);
        return json(res, 200, { rev: doc.rev });
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'GET only' });

    if (p.startsWith('/api/v2/')) {
      const r = await scGet(api + p.slice('/api/v2'.length) + url.search);
      res.writeHead(r.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(await r.text());
    }
    if (p === '/api/resolve') {
      let link = url.searchParams.get('url') ?? '';
      if (!/^https?:\/\//i.test(link)) link = 'https://' + link;
      if (!isSoundCloudLink(link, testHost)) return json(res, 400, { error: 'Not a SoundCloud link' });
      // Short links redirect to the real page; follow them to get a URL api-v2 can resolve.
      if (new URL(link).hostname === 'on.soundcloud.com') {
        const r = await get(link);
        if (!isSoundCloudLink(r.url, testHost)) return json(res, 400, { error: 'That short link does not lead to SoundCloud' });
        link = r.url;
      }
      const clean = new URL(link);
      clean.search = '';
      clean.hash = '';
      if (clean.hostname !== 'soundcloud.com' && !(testHost && clean.host === testHost)) clean.hostname = 'soundcloud.com';
      const r = await scGet(`${api}/resolve?url=${encodeURIComponent(clean.href)}`);
      res.writeHead(r.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(await r.text());
    }
    const stream = p.match(/^\/api\/stream\/(\d+)$/);
    if (stream) { const { status, body } = await resolveStream(stream[1]); return json(res, status, body); }

    if (p === '/api/song') {
      const target = url.searchParams.get('u');
      if (!isMediaUrl(target, testHost)) return json(res, 400, { error: 'Not a SoundCloud media URL' });
      let song;
      try { song = await joinedSong(target); } catch (e) {
        // Playing without effects beats not playing.
        console.warn(`Could not join a song: ${e.message}`);
        res.writeHead(302, { Location: '/api/hls?u=' + encodeURIComponent(target) });
        return res.end();
      }
      return sendRange(req, res, song, 'audio/mp4');
    }
    if (p === '/api/hls' || p === '/api/media') {
      const target = url.searchParams.get('u');
      if (!isMediaUrl(target, testHost)) return json(res, 400, { error: 'Not a SoundCloud media URL' });
      const r = await get(target, req.headers.range ? { Range: req.headers.range } : {});
      if (p === '/api/hls') {
        if (!r.ok) return json(res, 502, { error: `CDN returned HTTP ${r.status}` });
        res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
        return res.end(rewritePlaylist(await r.text(), target));
      }
      const headers = {};
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const v = r.headers.get(h);
        if (v) headers[h] = v;
      }
      res.writeHead(r.status, headers);
      if (!r.body || req.method === 'HEAD') return res.end();
      return Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
    }
    if (p.startsWith('/api/')) return json(res, 404, { error: 'Not found' });

    // Static files; unknown paths fall back to the app shell.
    let file = path.normalize(path.join(PUBLIC, decodeURIComponent(p)));
    if (!file.startsWith(PUBLIC)) return json(res, 403, { error: 'Forbidden' });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) return res.destroy();
      json(res, err.status ?? 502, { error: err.message || 'SoundCloud request failed' });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  createApp({ users: parseUsers(process.env.ALTARIA_USERS), dataDir: process.env.ALTARIA_DATA || undefined }).listen(port, () => console.log(`altaria on http://localhost:${port}`));
}
