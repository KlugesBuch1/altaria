// altaria web: serves the PWA and proxies SoundCloud's public api-v2.
// The browser cannot call api-v2 or discover a client id itself (CORS), so this does it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TIMEOUT = 20000;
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

export function createApp({
  api = 'https://api-v2.soundcloud.com',
  player = 'https://soundcloud.com/',
  assetPrefix = 'https://a-v2.sndcdn.com/assets/',
  extraMediaHost, // tests only
} = {}) {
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

  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'GET only' });

    if (p.startsWith('/api/v2/')) {
      const r = await scGet(api + p.slice('/api/v2'.length) + url.search);
      res.writeHead(r.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(await r.text());
    }
    const stream = p.match(/^\/api\/stream\/(\d+)$/);
    if (stream) { const { status, body } = await resolveStream(stream[1]); return json(res, status, body); }

    if (p === '/api/hls' || p === '/api/media') {
      const target = url.searchParams.get('u');
      if (!isMediaUrl(target, extraMediaHost)) return json(res, 400, { error: 'Not a SoundCloud media URL' });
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
      json(res, 502, { error: err.message || 'SoundCloud request failed' });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`altaria on http://localhost:${port}`));
}
