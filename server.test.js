import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp, rewritePlaylist, playbackOrder, isMediaUrl, parseUsers, isSoundCloudLink } from './server.js';
import { toM4a } from './m4a.js';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'altaria-'));

const listen = (server) => new Promise((ok) => server.listen(0, () => ok(`http://localhost:${server.address().port}`)));

// The smallest fragmented MP4 with the boxes SoundCloud's streams have.
const fmp4 = (() => {
  const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32BE(x, i * 4)); return b; };
  const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]); };
  const pad = (n) => Buffer.alloc(n);
  const init = Buffer.concat([box('ftyp', pad(8)), box('moov',
    box('mvhd', u32(0, 0, 0, 1000, 0), pad(80)),
    box('trak', box('tkhd', pad(84)), box('mdia', box('mdhd', u32(0, 0, 0, 44100, 0, 0)), box('hdlr', pad(24)),
      box('minf', box('smhd', pad(8)), box('dinf', pad(8)), box('stbl', box('stsd', pad(8)))))),
    box('mvex', box('trex', u32(0, 1, 1, 1024, 0, 0))))]);
  const segment = (samples) => {
    const moof = (offset) => box('moof', box('mfhd', pad(8)), box('traf', box('tfhd', u32(0x20000, 1)),
      box('trun', u32(0x201, samples.length, offset, ...samples.map((s) => s.length)))));
    return Buffer.concat([box('styp', pad(8)), moof(moof(0).length + 8), box('mdat', Buffer.from(samples.join('')))]);
  };
  return { init, segment };
})();

// A fake soundcloud.com + api-v2 + CDN in one server.
async function mockSoundCloud() {
  const state = { validId: 'a'.repeat(32), discoveries: 0 };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    if (u.pathname === '/') return send(200, `<script src="${base}/assets/app-1.js"></script>`, 'text/html');
    if (u.pathname === '/assets/app-1.js') { state.discoveries++; return send(200, `x={client_id:"${state.validId}"}`, 'text/javascript'); }
    if (u.pathname === '/short') { res.writeHead(302, { Location: `${base}/mbv/loomer?si=abc` }); return res.end(); }
    if (u.pathname === '/cdn/list.m3u8') return send(200, '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\nseg1.m4s\n', 'application/vnd.apple.mpegurl');
    if (u.pathname === '/cdn/song.m3u8') return send(200, '#EXTM3U\n#EXT-X-MAP:URI="real.mp4"\n#EXTINF:1,\nreal1.m4s\n', 'application/vnd.apple.mpegurl');
    if (u.pathname === '/cdn/long.m3u8') return send(200, '#EXTM3U\n#EXT-X-MAP:URI="real.mp4"\n#EXTINF:4000,\nreal1.m4s\n', 'application/vnd.apple.mpegurl');
    if (u.pathname === '/cdn/real.mp4') { res.writeHead(200); return res.end(fmp4.init); }
    if (u.pathname === '/cdn/real1.m4s') { res.writeHead(200); return res.end(fmp4.segment(['abc', 'de'])); }
    if (u.pathname === '/cdn/seg1.m4s') return send(206, 'AUDIO', 'audio/mp4');
    if (u.searchParams.get('client_id') !== state.validId) return send(401, { error: 'bad id' });
    if (u.pathname === '/search/tracks') return send(200, { collection: [{ id: 1, title: u.searchParams.get('q') }] });
    if (u.pathname === '/tracks/1') return send(200, { id: 1, media: { transcodings: [
      { url: `${base}/t/hls`, preset: 'aac_160k', format: { protocol: 'hls' } },
      { url: `${base}/t/gone`, format: { protocol: 'progressive' } },
    ] } });
    if (u.pathname === '/resolve') return send(200, { kind: 'track', id: 2, resolved: u.searchParams.get('url') });
    if (u.pathname === '/tracks/2') return send(200, { id: 2, media: { transcodings: [] } });
    if (u.pathname === '/t/gone') return send(404, {});
    if (u.pathname === '/t/hls') return send(200, { url: `${base}/cdn/list.m3u8` });
    send(404, {});
  });
  const base = await listen(server);
  return { server, base, state };
}

test('api passthrough discovers a client id and retries once after a 401', async (t) => {
  const sc = await mockSoundCloud();
  const app = createApp({ api: sc.base, player: sc.base + '/', assetPrefix: sc.base + '/assets/', testHost: new URL(sc.base).host, dataDir: tmpDir() });
  const base = await listen(app);
  t.after(() => { app.close(); sc.server.close(); });

  let r = await fetch(`${base}/api/v2/search/tracks?q=loveless`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).collection[0].title, 'loveless');
  assert.equal(sc.state.discoveries, 1);

  sc.state.validId = 'b'.repeat(32); // SoundCloud rotated the id
  r = await fetch(`${base}/api/v2/search/tracks?q=again`);
  assert.equal(r.status, 200);
  assert.equal(sc.state.discoveries, 2);

  // Stream: progressive 404s, falls through to HLS, which is proxied and rewritten.
  r = await fetch(`${base}/api/stream/1`);
  const stream = await r.json();
  assert.equal(stream.type, 'hls');
  const list = await (await fetch(base + stream.src)).text();
  assert.match(list, /URI="\/api\/media\?u=/);
  const seg = list.split('\n').find((l) => l.startsWith('/api/media') && l.includes('seg1'));
  r = await fetch(base + seg);
  assert.equal(r.status, 206);
  assert.equal(await r.text(), 'AUDIO');

  // The same stream as one file, with ranges, for browsers that skip Web Audio on HLS.
  const song = (name, opts) => fetch(`${base}/api/song?u=${encodeURIComponent(`${sc.base}/cdn/${name}`)}`, opts);
  r = await song('song.m3u8');
  assert.equal(r.status, 200);
  const file = Buffer.from(await r.arrayBuffer());
  assert.equal(file.subarray(-5).toString(), 'abcde');
  r = await song('song.m3u8', { headers: { Range: 'bytes=0-1' } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), `bytes 0-1/${file.length}`);
  assert.equal((await r.arrayBuffer()).byteLength, 2);
  r = await song('song.m3u8', { headers: { Range: 'bytes=-2' } });
  assert.equal(await r.text(), 'de');
  r = await song('song.m3u8', { headers: { Range: `bytes=${file.length}-` } });
  assert.equal(r.status, 416);
  for (const name of ['long.m3u8', 'list.m3u8']) { // too long, or cannot be joined: plain HLS instead
    r = await song(name, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.match(r.headers.get('location'), /^\/api\/hls\?u=/);
  }
  r = await fetch(`${base}/api/song?u=${encodeURIComponent('https://evil.example/x')}`);
  assert.equal(r.status, 400);

  // Links: tracking params dropped. (The real short-link host is on.soundcloud.com.)
  r = await fetch(`${base}/api/resolve?url=${encodeURIComponent(sc.base + '/mbv/loomer?si=x#t=1')}`);
  assert.equal((await r.json()).resolved, sc.base + '/mbv/loomer');
  r = await fetch(`${base}/api/resolve?url=${encodeURIComponent('https://evil.example/x')}`);
  assert.equal(r.status, 400);

  r = await fetch(`${base}/api/stream/2`);
  assert.equal(r.status, 422);

  r = await fetch(`${base}/api/media?u=${encodeURIComponent('https://evil.example/x')}`);
  assert.equal(r.status, 400);

  r = await fetch(`${base}/../server.js`);
  assert.match(await r.text(), /<!doctype html>/i); // traversal never leaves public/
});

test('toM4a points every chunk at its own audio', () => {
  const out = toM4a(fmp4.init, [fmp4.segment(['abc', 'de']), fmp4.segment(['f'])]);
  const at = (type) => out.indexOf(type) + 4;
  const ints = (type, skip, n) => Array.from({ length: n }, (_, i) => out.readUInt32BE(at(type) + skip + i * 4));
  assert.deepEqual(ints('stsz', 8, 4), [3, 3, 2, 1]);
  assert.deepEqual(ints('stts', 4, 3), [1, 3, 1024]);
  assert.deepEqual(ints('mdhd', 12, 2), [44100, 3072]);
  const [n, a, b] = ints('stco', 4, 3);
  assert.equal(n, 2);
  assert.equal(out.toString('latin1', a, a + 5), 'abcde');
  assert.equal(out.toString('latin1', b, b + 1), 'f');
  assert.throws(() => toM4a(fmp4.init, [fmp4.segment(['abc']).subarray(0, -1)]));
});

test('helpers', () => {
  assert.ok(isSoundCloudLink('https://on.soundcloud.com/abc'));
  assert.ok(isSoundCloudLink('https://m.soundcloud.com/x/y'));
  assert.ok(!isSoundCloudLink('https://soundcloud.com.evil.io/x'));
  assert.ok(!isSoundCloudLink('http://soundcloud.com/x'));
  assert.ok(!isSoundCloudLink('https://api-v2.soundcloud.com/me'));
  assert.equal(rewritePlaylist('#EXTM3U\na.ts', 'https://x.sndcdn.com/p/l.m3u8'),
    '#EXTM3U\n/api/media?u=' + encodeURIComponent('https://x.sndcdn.com/p/a.ts'));
  assert.ok(isMediaUrl('https://cf-hls-media.sndcdn.com/a'));
  assert.ok(isMediaUrl('https://playback.media-streaming.soundcloud.cloud/a'));
  assert.ok(!isMediaUrl('https://sndcdn.com.evil.io/a'));
  assert.ok(!isMediaUrl('http://cf-hls-media.sndcdn.com/a'));
  const order = playbackOrder({ media: { transcodings: [
    { url: 'p', snipped: true, format: { protocol: 'progressive' } },
    { url: 'h', preset: 'aac_96k', format: { protocol: 'hls' } },
    { url: 'e', format: { protocol: 'ctr-encrypted-hls' } },
  ] } });
  assert.deepEqual(order.map((t) => t.url), ['h']);
});

test('login guards the api and keeps one library per user', async (t) => {
  const app = createApp({ users: parseUsers('alice:pw1,bob:pw2'), dataDir: tmpDir() });
  const base = await listen(app);
  t.after(() => app.close());
  const req = (p, opts = {}, cookie) => fetch(base + p, { ...opts, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) } });
  const login = async (user, password) => {
    const r = await req('/api/login', { method: 'POST', body: JSON.stringify({ user, password }) });
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };

  assert.equal((await req('/api/v2/search/tracks?q=x')).status, 401);
  assert.equal((await req('/api/stream/1')).status, 401);
  assert.equal((await req('/')).status, 200); // the shell itself is public
  assert.equal((await login('alice', 'nope')).status, 401);
  assert.equal((await req('/api/session', {}, 'altaria=alice.99999999999999.forged')).status, 401);

  const alice = (await login('Alice', 'pw1')).cookie;
  const bob = (await login('bob', 'pw2')).cookie;
  assert.equal((await (await req('/api/session', {}, alice)).json()).user, 'alice');

  const lib = { favorites: [{ track: { id: 1, title: 'a' }, local: true }] };
  let r = await req('/api/library', { method: 'PUT', body: JSON.stringify({ rev: 0, library: lib }) }, alice);
  assert.equal((await r.json()).rev, 1);
  r = await req('/api/library', { method: 'PUT', body: JSON.stringify({ rev: 0, library: lib }) }, alice);
  assert.equal(r.status, 409); // stale rev
  assert.equal((await (await req('/api/library', {}, alice)).json()).library.favorites.length, 1);
  assert.equal((await (await req('/api/library', {}, bob)).json()).rev, 0); // bob sees his own
});

test('parseUsers rejects names that are not safe file names', () => {
  assert.deepEqual([...parseUsers(' a:b:c , B_2:x ')], [['a', 'b:c'], ['b_2', 'x']]);
  assert.throws(() => parseUsers('../x:pw'));
  assert.throws(() => parseUsers('nopassword:'));
  assert.equal(parseUsers(undefined).size, 0);
});
