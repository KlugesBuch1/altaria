// altaria web: SoundCloud search, a local library and one player.
import { cleanLibrary, mergeLibrary, HISTORY_LIMIT } from './library.js';
import { shuffleFrom, nextIndex, move } from './queue.js';
import { STYLES, RATE_MIN, RATE_MAX, resolveSound, stretch, toWav } from './sound.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');

// ---------- no zoom, like a native app ----------
// iOS Safari ignores user-scalable=no, so block pinch there too; desktop: Ctrl+wheel and Ctrl +/-/0.
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) e.preventDefault(); });

// ---------- storage ----------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem('altaria.' + key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('altaria.' + key, JSON.stringify(value)); }
    catch { toast('Could not save: browser storage is full or blocked'); }
  },
};

// ---------- SoundCloud via the server ----------
async function api(path) {
  const r = await fetch('/api/v2' + path);
  if (r.status === 401) { showLogin(); throw new Error('Log in first'); }
  if (!r.ok) throw new Error(r.status === 404 ? 'Not found on SoundCloud' : `SoundCloud returned HTTP ${r.status}`);
  return r.json();
}
const nextPath = (href) => { const u = new URL(href); u.searchParams.delete('client_id'); return u.pathname + u.search; };

function artworkAt(url, size = 't500x500') {
  if (!url) return null;
  return url.replace(/-(large|t\d+x\d+|mini|tiny|small|crop|badge)(\.[a-z]+)$/, `-${size}$2`);
}
const art = (t, size) => artworkAt(t.artwork_url, size) ?? artworkAt(t.user?.avatar_url, size);
const artist = (t) => t.user?.username ?? 'Unknown artist';
const playable = (t) => t.streamable !== false &&
  (t.media?.transcodings ?? []).some((x) => ['progressive', 'hls'].includes(x.format?.protocol));

// What the library keeps per track. Streams are resolved again on every play.
const slim = (t) => ({
  id: t.id, title: t.title ?? 'Untitled', duration: t.duration ?? 0, artwork_url: t.artwork_url ?? null,
  permalink_url: t.permalink_url ?? null, policy: t.policy ?? null, streamable: t.streamable,
  user: t.user ? { id: t.user.id, username: t.user.username, avatar_url: t.user.avatar_url ?? null } : null,
  media: { transcodings: (t.media?.transcodings ?? []).map((x) => ({ format: { protocol: x.format?.protocol } })) },
});

function fmt(ms) {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
const count = (n) => n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);

// Playlists from api-v2 carry only the first few tracks in full; the rest are id stubs.
async function hydrate(tracks) {
  const missing = tracks.filter((t) => !t.title).map((t) => t.id);
  const full = new Map();
  for (let i = 0; i < missing.length; i += 50) {
    for (const t of await api('/tracks?ids=' + missing.slice(i, i + 50).join(','))) full.set(t.id, t);
  }
  return tracks.map((t) => t.title ? t : full.get(t.id)).filter(Boolean);
}

// ---------- library ----------
const lib = {
  favorites: store.get('favorites', []), // [{track, local, imported}], newest local first
  playlists: store.get('playlists', []), // [{id, name, tracks}]
  history: store.get('history', []),     // [{track, at}], newest first
  searches: store.get('searches', []),   // recent queries, newest first
  save(key) { store.set(key, this[key]); sync.changed(); },
  replace(data) {
    Object.assign(this, cleanLibrary(data));
    for (const key of ['favorites', 'playlists', 'history', 'searches']) this.save(key);
  },
  toJSON() {
    return { format: 'altaria-library', version: 1, favorites: this.favorites, playlists: this.playlists, history: this.history, searches: this.searches };
  },
  isFav(id) { return this.favorites.some((f) => f.track.id === id && (f.local || f.imported)); },
  toggleFav(track) {
    const i = this.favorites.findIndex((f) => f.track.id === track.id);
    if (i >= 0) this.favorites.splice(i, 1);
    else this.favorites.unshift({ track: slim(track), local: true, imported: false });
    this.save('favorites');
    return i < 0;
  },
  recordPlay(track) {
    const last = this.history[0];
    if (last && last.track.id === track.id && Date.now() - last.at < 45000) return;
    this.history.unshift({ track: slim(track), at: Date.now() });
    this.history.length = Math.min(this.history.length, HISTORY_LIMIT);
    this.save('history');
  },
};

// ---------- server sync ----------
// The server copy wins on open; local edits are pushed shortly after they happen.
// If two devices edit at once the server answers 409 and the two are merged.
const sync = {
  on: false,
  quiet: false,
  rev: store.get('syncRev', 0),
  dirty: store.get('syncDirty', false),
  timer: null,
  changed() {
    if (!this.on || this.quiet) return;
    this.dirty = true;
    store.set('syncDirty', true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.push(), 800);
  },
  apply(library, rev) {
    this.quiet = true;
    lib.replace(library ?? {});
    this.quiet = false;
    this.rev = rev;
    store.set('syncRev', rev);
  },
  async pull() {
    const r = await fetch('/api/library').catch(() => null);
    if (!r?.ok) return;
    const { rev, library } = await r.json();
    if (this.dirty) {
      if (rev !== this.rev) this.apply(mergeLibrary(library ?? {}, lib.toJSON()), rev);
      return this.push();
    }
    if (rev !== this.rev) { this.apply(library, rev); route(); }
  },
  async push() {
    clearTimeout(this.timer);
    const r = await fetch('/api/library', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rev: this.rev, library: lib.toJSON() }),
    }).catch(() => null);
    if (r?.status === 409) return this.pull(); // still dirty, so pull merges then pushes again
    if (!r?.ok) return; // offline: stays dirty and goes out with the next change or pull
    this.rev = (await r.json()).rev;
    this.dirty = false;
    store.set('syncRev', this.rev);
    store.set('syncDirty', false);
  },
  start() {
    this.on = true;
    // First sync on this browser: keep what is already here by treating it as unsaved.
    if (!this.rev && (lib.favorites.length || lib.playlists.length || lib.history.length)) this.dirty = true;
    this.pull();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.pull(); });
    addEventListener('online', () => this.pull());
    setInterval(() => { if (document.visibilityState === 'visible') this.pull(); }, 60000);
  },
};

// ---------- login ----------
let session = { user: null, loginRequired: false };
function showLogin() {
  if (document.body.classList.contains('locked')) return;
  document.body.classList.add('locked');
  audio.pause();
  const name = h('input', { class: 'input', autocomplete: 'username', required: true, 'aria-label': 'Name', placeholder: 'Name' });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Password', placeholder: 'Password' });
  const status = h('p', { class: 'sub', role: 'status' });
  const go = h('button', { class: 'btn wide' }, 'Log in');
  main.replaceChildren(h('form', { class: 'login', onsubmit: async (e) => {
    e.preventDefault();
    go.disabled = true;
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: name.value, password: pass.value }) }).catch(() => null);
    if (r?.ok) {
      // A different account must not inherit another account's library.
      const prev = store.get('syncUser', null);
      if (prev && prev !== 'default' && prev !== (await r.json()).user) localStorage.clear();
      return location.reload();
    }
    status.textContent = r ? (await r.json().catch(() => ({}))).error ?? 'Could not log in' : 'No connection';
    go.disabled = false;
  } }, h('h1', {}, 'altaria'), name, pass, status, go));
  name.focus();
}

async function logout() {
  if (sync.dirty) await sync.push();
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  localStorage.clear();
  location.reload();
}

// ---------- DOM helpers ----------
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c);
  if (tag === 'h1') sliceTitle(el);
  return el;
}
const hash = (text) => [...String(text)].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619), 2166136261);
// Blackout draws big titles from data-text with slices out of place. The same title is always cut the same way.
function sliceTitle(el) {
  const n = hash(el.textContent) >>> 8;
  el.dataset.text = el.textContent;
  el.style.setProperty('--y1', `${(28 + n % 24) / 100}em`);
  el.style.setProperty('--y2', `${(66 + n % 13) / 100}em`);
  el.style.setProperty('--shift', `${(n & 32 ? 1 : -1) * (6 + n % 4) / 100}em`);
}
const img = (src, cls = 'art') => src ? h('img', { class: cls, src, alt: '', loading: 'lazy' }) : h('div', { class: cls + ' blank' });
const spinner = () => h('div', { class: 'loading' }, 'Loading…');
const errorBox = (e, retry) => h('div', { class: 'empty' }, h('p', {}, e.message || String(e)),
  retry && h('button', { class: 'btn', onclick: retry }, 'Try again'));

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

function favButton(track) {
  const b = h('button', { class: 'icon fav', 'aria-label': 'Favorite' });
  const paint = () => { const on = lib.isFav(track.id); setIcon(b, on ? 'heartFill' : 'heart'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
  b.addEventListener('click', (e) => { e.stopPropagation(); toast(lib.toggleFav(track) ? 'Added to favorites' : 'Removed from favorites'); paint(); paintPlayer(); });
  paint();
  return b;
}

function moreButton(track) {
  const b = h('button', { class: 'icon', 'aria-label': `More for ${track.title}`, onclick: () => trackMenu(track) });
  setIcon(b, 'more');
  return b;
}

function trackMenu(track) {
  const ok = playable(track);
  dialog((close) => {
    const item = (label, fn, disabled) => h('li', {}, h('button', { class: 'btn ghost wide', disabled, onclick: () => { close(); fn(); } }, label));
    return h('div', {},
      h('h2', {}, track.title),
      h('p', { class: 'sub' }, artist(track)),
      h('ul', { class: 'picker' },
        item('Play next', () => enqueue(track, true), !ok),
        item('Add to queue', () => enqueue(track, false), !ok),
        item('Add to playlist', () => addToPlaylist(track)),
        item(soundChanged() ? `Download (${sound.id === 'normal' ? 'Levelled' : sound.label})` : 'Download', () => download(track), !ok),
        item('Similar songs', () => { location.hash = `#/similar/${track.id}`; }),
        track.user?.id && item(`Go to ${artist(track)}`, () => { location.hash = `#/user/${track.user.id}`; }),
        track.permalink_url && h('li', {}, h('a', { class: 'btn ghost wide', href: track.permalink_url, target: '_blank', rel: 'noopener', onclick: close }, 'Open on SoundCloud'))),
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: close }, 'Close')));
  });
}

function trackRow(track, list, index, extra) {
  const ok = playable(track);
  return h('li', { class: 'row' + (ok ? '' : ' disabled') + (track.id === current()?.id ? ' playing' : ''), 'data-track': track.id },
    h('button', { class: 'row-main', disabled: !ok, onclick: () => play(list, index) },
      img(art(track, 't120x120')),
      h('div', { class: 'meta' },
        h('div', { class: 'title' }, track.title),
        h('div', { class: 'sub' }, artist(track), track.policy === 'SNIP' ? ' · preview' : '', ok ? '' : ' · not playable')),
      h('span', { class: 'time' }, fmt(track.duration))),
    favButton(track),
    moreButton(track),
    extra);
}
const trackList = (tracks, extra) => h('ol', { class: 'list' }, tracks.map((t, i) => trackRow(t, tracks, i, extra?.(t, i))));

function cardRow(image, title, sub, href) {
  return h('li', { class: 'row' }, h('a', { class: 'row-main', href }, img(image), h('div', { class: 'meta' }, h('div', { class: 'title' }, title), h('div', { class: 'sub' }, sub))));
}

// ---------- Blackout's broken covers ----------
// Layers of the same picture: slices pushed sideways, strips dragged into streaks, a torn line of tape.
// The seed decides every cut, so a cover always breaks the same way. data-from is the damage level (1-3)
// a layer shows up at; style.css does the rest. Pixels are never read, so cross-origin artwork is fine.
function tornLayers(seed, image, leakFrom = 3) {
  let n = hash(seed);
  const random = () => { // mulberry32
    n = (n + 0x6D2B79F5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => Math.round((a + random() * (b - a)) * 10) / 10;
  const side = () => (random() < 0.5 ? -1 : 1);
  const shuffled = (list) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const src = image ?? '/wall.png';
  const url = (u) => `url(${JSON.stringify(u)})`;
  const layer = (cls, from, style) => h('i', { class: cls, 'data-from': from, style });
  const band = (top, height, left = 0, right = 0) => `clip-path:inset(${top}% ${right}% ${Math.max(0, 100 - top - height)}% ${left}%);`;

  // Like band(), but the ends that stop inside the picture are broken off in blocks, one per `step` of height.
  const jagged = (top, height, left, right, step, reach) => {
    const l = [], r = [];
    for (let y = top; y < top + height; y += step) {
      const x1 = left && left + between(-reach, reach), x2 = 100 - (right && right + between(-reach, reach));
      const end = Math.min(y + step, top + height).toFixed(2);
      l.unshift(`${x1}% ${end}%`, `${x1}% ${y.toFixed(2)}%`);
      r.push(`${x2}% ${y.toFixed(2)}%`, `${x2}% ${end}%`);
    }
    return `clip-path:polygon(${[...r, ...l].join()});`;
  };

  // Eight bands down the part of the picture that is not faded out. Two next to each other stay whole so it can be recognised.
  const whole = 1 + Math.floor(random() * 3);
  const broken = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => i < whole || i > whole + 1);
  const free = shuffled(broken);
  const place = () => (free.pop() ?? between(0, 6)) * 10; // the worst damage goes anywhere, but in thin pieces
  const cut = (from, tallest = 12) => {
    const part = random() < 0.4 ? between(25, 60) : 0; // some cuts only reach part of the way across
    const [left, right] = random() < 0.5 ? [part, 0] : [0, part];
    return layer('cut', from, band(place() + between(0, 4), between(2, tallest), left, right) +
      `--dx:${side() * between(4, 13)}vw;` + (random() < 0.35 ? `background-image:${url(artworkAt(src, 'badge'))};image-rendering:pixelated;` : ''));
  };
  const streak = (from) => layer('streak', from, jagged(place() + between(0, 6), between(1.2, 3), ...(random() < 0.5 ? [between(10, 55), 0] : [0, between(10, 45)]), 0.4, 9) +
    `background-position:${between(15, 85)}% 0;`);
  // The last part of a song: most of the bands that may break are thrown aside whole.
  const wreck = () => shuffled(broken).slice(0, 5).map((i) => layer('cut', 3, band(i * 10 + between(0, 2), between(8, 11)) + `--dx:${side() * between(6, 14)}vw;`));
  // Ink running down: one thin row of the picture pulled downwards, each column to its own length.
  const run = (from) => {
    const top = between(56, 66), points = [`0 ${top}%`, `100% ${top}%`];
    for (let x = 100; x > 0;) {
      const next = Math.max(0, x - between(0.8, 7)), y = random() < 0.35 ? top : between(top + 4, 100);
      points.push(`${x}% ${y}%`, `${next}% ${y}%`);
      x = next;
    }
    return layer('run', from, `clip-path:polygon(${points.join()});background-position:0 ${between(35, 65)}%;`);
  };
  const colours = shuffled(['42 60 255', '216 27 196', '150 12 28']);
  // Pieces of the picture in one colour each, close together.
  let y = between(4, 38);
  const leak = (from, i) => {
    const height = between(4, 8), [near, far] = [random() < 0.6 ? 0 : between(5, 30), between(15, 65)];
    const el = layer('leak', from, jagged(y, height, ...(random() < 0.5 ? [near, far] : [far, near]), 1.3, 6) + `--tint:${colours[i]};--dx:${side() * between(3, 9)}vw;`);
    y += height + between(-1.5, 4);
    return el;
  };
  const pictures = `--src:${url(src)};--tiny:${url(artworkAt(src, 'badge'))}`;

  return [
    h('div', { class: 'cold', style: pictures }, h('i'), layer('ghost', 3), run(2), cut(1), cut(1), cut(2), cut(2), wreck(), streak(2), streak(2), cut(3, 6), cut(3, 4), streak(3)),
    h('div', { style: pictures }, leak(leakFrom, 0), leak(3, 1), leak(3, 2)),
    h('b', { style: `top:${between(9, 50)}%;background-position-x:${between(0, 780)}px` }),
  ];
}
const torn = (seed, image) => h('div', { class: 'torn', 'data-damage': 2, 'aria-hidden': 'true' }, tornLayers(seed, image, 2));

function header(title, sub, image, actions = [], seed = title) {
  requestAnimationFrame(fitTitles); // once the caller has put it on the page
  return h('header', { class: 'hero' }, isBlackout() ? torn(seed, image) : image !== undefined && img(image, 'hero-art'),
    h('div', {}, h('h1', {}, title), sub && h('p', { class: 'sub' }, sub), h('div', { class: 'actions' }, actions)));
}

// ---------- dialogs ----------
function dialog(build) {
  const d = $('#dialog');
  d.replaceChildren(build(() => d.close()));
  d.showModal();
}
function prompt(title, value = '') {
  return new Promise((resolve) => dialog((close) => {
    const input = h('input', { class: 'input', value, required: true, maxlength: 80, 'aria-label': title });
    const form = h('form', { onsubmit: (e) => { e.preventDefault(); close(); resolve(input.value.trim() || null); } },
      h('h2', {}, title), input,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { close(); resolve(null); } }, 'Cancel'),
        h('button', { class: 'btn' }, 'Save')));
    setTimeout(() => input.focus());
    return form;
  }));
}
async function newPlaylist() {
  const name = await prompt('New playlist');
  if (!name) return null;
  const pl = { id: crypto.randomUUID(), name, tracks: [] };
  lib.playlists.push(pl);
  lib.save('playlists');
  return pl;
}
function addToPlaylist(track) {
  const add = (pl) => {
    if (pl.tracks.some((t) => t.id === track.id)) return toast(`Already in ${pl.name}`);
    pl.tracks.push(slim(track));
    lib.save('playlists');
    toast(`Added to ${pl.name}`);
  };
  dialog((close) => h('div', {},
    h('h2', {}, 'Add to playlist'),
    h('ul', { class: 'picker' }, lib.playlists.map((pl) => h('li', {}, h('button', { class: 'btn ghost wide', onclick: () => { close(); add(pl); } }, pl.name)))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', onclick: close }, 'Cancel'),
      h('button', { class: 'btn', onclick: async () => { close(); const pl = await newPlaylist(); if (pl) add(pl); } }, 'New playlist'))));
}

// ---------- SoundCloud links ----------
const LINK = /(?:https?:\/\/)?(?:(?:www|m|on)\.)?soundcloud\.com\/[^\s]+/i;

// Opens a pasted or shared link: tracks play, playlists and profiles open.
async function openLink(text) {
  const link = text.match(LINK)?.[0];
  if (!link) return false;
  toast('Opening link…');
  try {
    const r = await fetch('/api/resolve?url=' + encodeURIComponent(link));
    if (r.status === 401) { showLogin(); return true; }
    const item = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 404 ? 'SoundCloud could not find that link' : item.error ?? `HTTP ${r.status}`);
    if (item.kind === 'track') {
      if (!playable(item)) throw new Error('This track cannot be played');
      play([item], 0);
      toast(`Playing “${item.title}”`);
    } else if (item.kind === 'playlist' || item.kind === 'system-playlist') location.hash = `#/playlist/${item.id}`;
    else if (item.kind === 'user') location.hash = `#/user/${item.id}`;
    else throw new Error('altaria cannot open that kind of link');
  } catch (e) {
    toast(e.message);
  }
  return true;
}

// ---------- views ----------
async function paged(path, render, container, parse = (x) => x) {
  const seen = new Set();
  const more = h('button', { class: 'btn ghost wide' }, 'Load more');
  let next = path;
  const load = async () => {
    more.disabled = true;
    try {
      const page = await api(next);
      const items = (page.collection ?? []).map(parse).filter((x) => x && !seen.has(x.id) && seen.add(x.id));
      render(items);
      next = page.next_href ? nextPath(page.next_href) : null;
      if (!seen.size) container.replaceWith(h('div', { class: 'empty' }, 'Nothing found.'));
    } catch (e) { toast(e.message); }
    more.disabled = false;
    more.hidden = !next;
  };
  more.addEventListener('click', load);
  await load();
  return more;
}

async function searchView(params, main) {
  const q = params.get('q') ?? '';
  const kind = params.get('kind') ?? 'tracks';
  const suggest = h('datalist', { id: 'suggest' });
  const input = h('input', { class: 'input', type: 'search', value: q, placeholder: 'Search, or paste a SoundCloud link', 'aria-label': 'Search', list: 'suggest', autocomplete: 'off', enterkeyhint: 'search' });
  const fill = (words) => suggest.replaceChildren(...[...new Set(words)].slice(0, 10).map((w) => h('option', { value: w })));
  let typing;
  input.addEventListener('input', (e) => {
    // Picking a suggestion searches right away. Phone autocorrect sends the same event, so check the list.
    if ((e.inputType === 'insertReplacementText' || e.inputType === undefined) && [...suggest.children].some((o) => o.value === input.value)) return form.requestSubmit();
    const v = input.value.trim();
    clearTimeout(typing);
    const recent = lib.searches.filter((x) => x.toLowerCase().startsWith(v.toLowerCase()));
    if (v.length < 2 || LINK.test(v)) return fill(recent);
    typing = setTimeout(async () => {
      const page = await api(`/search/queries?q=${encodeURIComponent(v)}&limit=8`).catch(() => null);
      if (input.value.trim() === v) fill([...recent, ...(page?.collection ?? []).map((x) => x.output).filter(Boolean)]);
    }, 200);
  });
  const form = h('form', { class: 'search', onsubmit: async (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v || await openLink(v)) return;
    lib.searches = [v, ...lib.searches.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 20);
    lib.save('searches');
    const before = location.hash;
    location.hash = `#/search?q=${encodeURIComponent(v)}&kind=${kind}`;
    // The same search again is no hashchange, so run it here.
    if (location.hash === before) route();
  } }, input, suggest);
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, ['tracks', 'playlists', 'users'].map((k) =>
    h('a', { href: `#/search?q=${encodeURIComponent(q)}&kind=${k}`, class: k === kind ? 'on' : '', role: 'tab', 'aria-selected': k === kind },
      { tracks: 'Tracks', playlists: 'Playlists', users: 'Artists' }[k])));
  main.replaceChildren(h('h1', {}, 'Search'), form);
  if (!q) {
    input.focus();
    if (!lib.searches.length) return main.append(h('div', { class: 'empty' }, 'Search SoundCloud, or paste a link. No account needed.'));
    return main.append(h('div', { class: 'recent' },
      h('div', { class: 'toolbar' }, h('h2', {}, 'Recent'), h('button', { class: 'btn ghost', onclick: () => { lib.searches = []; lib.save('searches'); route(); } }, 'Clear')),
      h('div', { class: 'tabs' }, lib.searches.map((x) => h('a', { href: `#/search?q=${encodeURIComponent(x)}&kind=${kind}` }, x)))));
  }
  main.append(tabs);
  const list = h('ol', { class: 'list' });
  main.append(list);
  const tracks = [];
  const more = await paged(`/search/${kind}?q=${encodeURIComponent(q)}&limit=30`, (items) => {
    if (kind === 'tracks') {
      const start = tracks.length;
      tracks.push(...items);
      items.forEach((t, i) => list.append(trackRow(t, tracks, start + i)));
    } else if (kind === 'playlists') {
      for (const p of items) list.append(cardRow(art(p, 't120x120'), p.title, `${artist(p)} · ${p.track_count ?? 0} tracks`, `#/playlist/${p.id}`));
    } else {
      for (const u of items) list.append(cardRow(artworkAt(u.avatar_url, 't120x120'), u.username, `${count(u.followers_count)} followers`, `#/user/${u.id}`));
    }
  }, list);
  main.append(more);
}

// Songs like the given track, or like what is playing (or was played last).
async function similarView(id, main) {
  main.replaceChildren(spinner());
  try {
    const track = id ? await api(`/tracks/${id}`) : current() ?? lib.history[0]?.track;
    if (!track) return main.replaceChildren(h('h1', {}, 'Similar'), h('div', { class: 'empty' }, 'Play a song first, then this shows songs like it.'));
    const tracks = (await api(`/tracks/${track.id}/related?limit=50`)).collection ?? [];
    main.replaceChildren(
      header('Similar', `Songs like “${track.title}” by ${artist(track)}`, art(track),
        [tracks.length > 0 && h('button', { class: 'btn play', onclick: () => play(tracks, 0) }, 'Play')], track.id),
      tracks.length ? trackList(tracks) : h('div', { class: 'empty' }, 'SoundCloud has no similar songs for this one.'));
  } catch (e) { main.replaceChildren(errorBox(e, route)); }
}

async function playlistView(id, main) {
  main.replaceChildren(spinner());
  try {
    const p = await api(`/playlists/${id}`);
    const tracks = await hydrate(p.tracks ?? []);
    main.replaceChildren(
      header(p.title, `${artist(p)} · ${tracks.length} tracks · ${fmt(tracks.reduce((a, t) => a + (t.duration || 0), 0))}`, art(p),
        [h('button', { class: 'btn play', onclick: () => play(tracks, 0) }, 'Play'),
         h('button', { class: 'btn ghost', onclick: async () => {
           const pl = await newPlaylist(); if (!pl) return;
           pl.tracks = tracks.map(slim); lib.save('playlists'); toast(`Saved as ${pl.name}`);
         } }, 'Save copy'),
         p.user && h('a', { class: 'btn ghost', href: `#/user/${p.user.id}` }, artist(p))], p.id),
      trackList(tracks));
  } catch (e) { main.replaceChildren(errorBox(e, route)); }
}

async function userView(id, params, main) {
  const tab = params.get('tab') ?? 'tracks';
  main.replaceChildren(spinner());
  try {
    const u = await api(`/users/${id}`);
    const list = h('ol', { class: 'list' });
    const tracks = [];
    const playAll = h('button', { class: 'btn play', onclick: () => play(tracks, 0) }, 'Play');
    const tabs = h('div', { class: 'tabs' }, [['tracks', 'Tracks'], ['playlists', 'Playlists'], ['albums', 'Albums'], ['reposts', 'Reposts']].map(([k, label]) =>
      h('a', { href: `#/user/${id}?tab=${k}`, class: k === tab ? 'on' : '' }, label)));
    main.replaceChildren(header(u.username, `${count(u.followers_count)} followers · ${u.track_count ?? 0} tracks`, artworkAt(u.avatar_url), [playAll], u.id), tabs, list);
    const addTracks = (items) => {
      const start = tracks.length;
      tracks.push(...items);
      items.forEach((t, i) => list.append(trackRow(t, tracks, start + i)));
    };
    const playlistRow = (p) => cardRow(art(p, 't120x120'), p.title, `${artist(p)} · ${p.track_count ?? 0} tracks`, `#/playlist/${p.id}`);
    let more;
    if (tab === 'tracks') more = await paged(`/users/${id}/tracks?limit=50`, addTracks, list);
    else if (tab === 'playlists' || tab === 'albums') {
      playAll.hidden = true;
      more = await paged(`/users/${id}/${tab === 'albums' ? 'albums' : 'playlists_without_albums'}?limit=50`, (items) => list.append(...items.map(playlistRow)), list);
    } else {
      // Reposts mix tracks and playlists; Play covers the reposted tracks.
      more = await paged(`/stream/users/${id}/reposts?limit=50`, (items) => {
        for (const item of items) {
          if (item.kind === 'playlist') list.append(playlistRow(item));
          else addTracks([item]);
        }
      }, list, (item) => item.track ?? item.playlist ?? null);
    }
    main.append(more);
  } catch (e) { main.replaceChildren(errorBox(e, route)); }
}

function libraryView(params, main) {
  const tab = params.get('tab') ?? 'favorites';
  const tabs = h('div', { class: 'tabs' }, [['favorites', 'Favorites'], ['playlists', 'Playlists'], ['history', 'History']].map(([k, label]) =>
    h('a', { href: `#/library?tab=${k}`, class: k === tab ? 'on' : '' }, label)));
  main.replaceChildren(h('div', { class: 'title-row' }, h('h1', {}, 'Library'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', onclick: exportLibrary }, 'Export'),
      h('button', { class: 'btn ghost', onclick: importLibraryFile }, 'Import file'),
      session.loginRequired && h('button', { class: 'btn ghost', onclick: logout }, `Log out ${session.user}`))), tabs);

  if (tab === 'favorites') {
    const tracks = lib.favorites.map((f) => f.track);
    main.append(h('div', { class: 'toolbar' },
      h('span', { class: 'sub' }, `${tracks.length} tracks`),
      tracks.length > 0 && h('button', { class: 'btn play', onclick: () => play(tracks, 0) }, 'Play'),
      h('button', { class: 'btn ghost', onclick: importDialog }, 'Import from SoundCloud')));
    if (!tracks.length) return main.append(h('div', { class: 'empty' }, 'Tap ♡ on any track, or import the public likes of a SoundCloud profile.'));
    const list = trackList(tracks);
    const none = h('div', { class: 'empty', hidden: true }, 'No favorites match.');
    const input = h('input', { class: 'input', type: 'search', placeholder: 'Search favorites', 'aria-label': 'Search favorites', autocomplete: 'off', enterkeyhint: 'search', oninput: () => {
      const words = input.value.toLowerCase().split(/\s+/);
      // Rows are only hidden, so a tapped match still plays on through all favorites.
      tracks.forEach((t, i) => { list.children[i].hidden = !words.every((w) => `${t.title} ${artist(t)}`.toLowerCase().includes(w)); });
      none.hidden = [...list.children].some((row) => !row.hidden);
    } });
    // Results are already there while typing, so Enter just closes the phone keyboard.
    main.append(h('form', { class: 'toolbar', onsubmit: (e) => { e.preventDefault(); input.blur(); } }, input), list, none);
  } else if (tab === 'playlists') {
    main.append(h('div', { class: 'toolbar' },
      h('button', { class: 'btn', onclick: async () => { const pl = await newPlaylist(); if (pl) location.hash = `#/local/${pl.id}`; } }, 'New playlist'),
      h('button', { class: 'btn ghost', onclick: importDialog }, 'Import from SoundCloud')));
    main.append(lib.playlists.length
      ? h('ol', { class: 'list' }, lib.playlists.map((pl) => cardRow(pl.tracks[0] && art(pl.tracks[0], 't120x120'), pl.name, `${pl.tracks.length} tracks`, `#/local/${pl.id}`)))
      : h('div', { class: 'empty' }, 'No playlists yet.'));
  } else {
    const tracks = lib.history.map((x) => x.track);
    main.append(h('div', { class: 'toolbar' },
      h('span', { class: 'sub' }, `${tracks.length} plays`),
      tracks.length > 0 && h('button', { class: 'btn ghost', onclick: () => { lib.history = []; lib.save('history'); route(); } }, 'Clear')));
    main.append(tracks.length
      ? trackList(tracks, (t, i) => h('span', { class: 'sub when' }, new Date(lib.history[i].at).toLocaleString()))
      : h('div', { class: 'empty' }, 'Nothing played yet.'));
  }
}

function localPlaylistView(id, main) {
  const pl = lib.playlists.find((p) => p.id === id);
  if (!pl) return main.replaceChildren(h('div', { class: 'empty' }, 'That playlist no longer exists.'));
  const remove = (t) => h('button', { class: 'icon', 'aria-label': 'Remove from playlist', onclick: () => {
    pl.tracks = pl.tracks.filter((x) => x.id !== t.id); lib.save('playlists'); route();
  } }, '✕');
  main.replaceChildren(
    header(pl.name, `${pl.tracks.length} tracks`, pl.tracks[0] ? art(pl.tracks[0]) : null, [
      pl.tracks.length > 0 && h('button', { class: 'btn play', onclick: () => play(pl.tracks, 0) }, 'Play'),
      h('button', { class: 'btn ghost', onclick: async () => { const n = await prompt('Rename playlist', pl.name); if (n) { pl.name = n; lib.save('playlists'); route(); } } }, 'Rename'),
      h('button', { class: 'btn ghost', onclick: () => {
        if (!confirm(`Delete “${pl.name}”? This cannot be undone.`)) return;
        lib.playlists = lib.playlists.filter((p) => p !== pl); lib.save('playlists'); location.hash = '#/library?tab=playlists';
      } }, 'Delete')], pl.id),
    pl.tracks.length ? trackList(pl.tracks, remove) : h('div', { class: 'empty' }, 'Add tracks with + from search or favorites.'));
}

// ---------- backup file ----------
function exportLibrary() {
  saveFile(new File([JSON.stringify({ ...lib.toJSON(), exportedAt: new Date().toISOString() })],
    `altaria-library-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' }));
}
function saveFile(file) {
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // big files take a while to be written
}

function importLibraryFile() {
  const input = h('input', { type: 'file', accept: 'application/json,.json' });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const before = lib.favorites.length + lib.playlists.length;
      lib.replace(mergeLibrary(lib.toJSON(), JSON.parse(await file.text())));
      toast(`Imported ${lib.favorites.length + lib.playlists.length - before} new favorites and playlists`);
      route();
    } catch (e) {
      toast(e instanceof SyntaxError ? 'That file is not valid JSON' : e.message);
    }
  });
  input.click();
}

// ---------- settings ----------
const THEMES = [
  ['blackout', 'Insanity', ['#000000', '#1C1C1C', '#A6A6A6', '#FFFFFF']],
  ['oxblood', 'Oxblood', ['#160A0A', '#5A1414', '#C88C80', '#EADFD3']],
  ['midnight', 'Midnight', ['#0B0F1A', '#2B3F7A', '#8FB3FF', '#E4E9F5']],
  ['forest', 'Forest', ['#0C140F', '#2F5B3F', '#9CCB8F', '#E3EBDD']],
  ['vapor', 'Vapor', ['#120C1A', '#5B2C8A', '#E08FD0', '#EEE3F5']],
  ['amoled', 'Black', ['#000000', '#FF5500', '#FF7A3D', '#F2F2F2']],
  ['paper', 'Paper (light)', ['#F6F1EA', '#7A1F1F', '#9E3B2F', '#1F1414']],
];
const isBlackout = () => document.documentElement.dataset.theme === 'blackout';
function applyTheme(name) {
  const theme = THEMES.find(([id]) => id === name) ?? THEMES[0];
  document.documentElement.dataset.theme = theme[0];
  document.querySelectorAll('[data-blackout]').forEach((el) => { el.hidden = !isBlackout(); });
  document.querySelector('meta[name=theme-color]').content = theme[2][0];
}
applyTheme(store.get('theme', 'blackout'));

function settingsView(params, main) {
  const current = store.get('theme', 'blackout');
  main.replaceChildren(h('div', { class: 'settings' },
    h('h1', {}, 'Settings'),
    h('section', {},
      h('h2', {}, 'Theme'),
      h('div', { class: 'themes' }, THEMES.map(([id, label, colors]) =>
        h('button', { class: 'theme', 'aria-pressed': id === current, style: `background:${colors[0]};color:${colors[3]}`,
          onclick: () => { store.set('theme', id); applyTheme(id); route(); } },
          label, h('span', { class: 'swatches' }, colors.map((c) => h('i', { style: `background:${c}` }))))))),
    soundSection(),
  ));
}

// Repaints the Settings sound controls when the style changes somewhere else.
let syncSettings = () => {};
function soundSection() {
  const rate = h('input', { type: 'range', min: RATE_MIN, max: RATE_MAX, step: 0.05, value: sound.rate, 'aria-label': 'Speed' });
  const rateOut = h('output', { class: 'sub' }, `${sound.rate.toFixed(2)}×`);
  const keep = h('input', { type: 'checkbox', checked: sound.keepPitch });
  const verb = h('input', { type: 'checkbox', checked: sound.reverb });
  const dist = h('input', { type: 'checkbox', checked: sound.distort });
  const lofi = h('input', { type: 'checkbox', checked: sound.lofi });
  const lvl = h('input', { type: 'checkbox', checked: level });
  const custom = () => setSound({ style: 'custom', rate: Number(rate.value), keepPitch: keep.checked, reverb: verb.checked, distort: dist.checked, lofi: lofi.checked });
  rate.addEventListener('input', custom);
  keep.addEventListener('change', custom);
  verb.addEventListener('change', custom);
  dist.addEventListener('change', custom);
  lofi.addEventListener('change', custom);
  lvl.addEventListener('change', () => setLevel(lvl.checked));
  const styles = h('div', { class: 'styles', role: 'radiogroup', 'aria-label': 'Sound style' });
  const paintStyles = () => styles.replaceChildren(...[...STYLES, { id: 'custom', label: 'Custom' }].map((st) =>
    h('button', { class: 'chip' + (st.id === sound.id ? ' on' : ''), role: 'radio', 'aria-checked': st.id === sound.id, onclick: () => {
      if (st.id === 'custom') { custom(); return; }
      setSound({ style: st.id });
    } }, st.rate && st.rate !== 1 ? `${st.label} · ${st.rate}×` : st.label)));
  syncSettings = () => {
    rate.value = sound.rate; keep.checked = sound.keepPitch; verb.checked = sound.reverb; dist.checked = sound.distort; lofi.checked = sound.lofi;
    rateOut.textContent = `${sound.rate.toFixed(2)}×`;
    paintStyles();
  };
  paintStyles();
  return h('section', {},
    h('h2', {}, 'Sound'),
    h('p', { class: 'sub' }, 'Applies to everything you play. Styles change the speed, and the pitch moves with it like a real nightcore or slowed edit.'),
    styles,
    h('div', { class: 'sound-custom' },
      h('label', { class: 'slider' }, h('span', {}, 'Speed'), rate, rateOut),
      h('label', { class: 'check' }, keep, 'Keep original pitch'),
      h('label', { class: 'check' }, verb, 'Reverb'),
      h('label', { class: 'check' }, dist, 'Distortion (bass boosted and blown out)'),
      h('label', { class: 'check' }, lofi, 'Low quality (muffled, like a bad rip)'),
      h('label', { class: 'check' }, lvl, 'Level volume (evens out loud and quiet tracks)')),
    h('p', { class: 'sub' }, 'Reverb, distortion, low quality and levelling route the audio through your server and may stop playback on a locked iPhone.'));
}

function soundMenu() {
  dialog((close) => h('div', {},
    h('h2', {}, 'Sound'),
    h('ul', { class: 'picker' }, STYLES.map((st) => h('li', {}, h('button', {
      class: 'btn ghost wide' + (st.id === sound.id ? ' on' : ''), 'aria-pressed': st.id === sound.id,
      onclick: () => { close(); setSound({ style: st.id }); toast(`Sound: ${st.label}`); },
    }, st.rate !== 1 ? `${st.label} · ${st.rate}×` : st.label)))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', onclick: () => { close(); location.hash = '#/settings'; } }, 'Custom…'),
      h('button', { class: 'btn ghost', onclick: close }, 'Close'))));
}

// ---------- likes import ----------
function profileUrl(text) {
  let v = text.trim();
  if (!v.includes('://') && /^(www\.|m\.|on\.)?soundcloud\.com\//i.test(v)) v = 'https://' + v;
  if (v.includes('soundcloud.com')) {
    try {
      const u = new URL(v);
      const seg = u.pathname.split('/').filter(Boolean);
      if (seg.length) return `https://${u.hostname.replace(/^www\./, '')}/${seg[0]}`;
    } catch { /* fall through to slug */ }
  }
  return 'https://soundcloud.com/' + encodeURIComponent(text.trim().replace(/^@/, ''));
}

async function resolveProfile(text) {
  try {
    const r = await api('/resolve?url=' + encodeURIComponent(profileUrl(text)));
    if (r.kind === 'user') return r;
    throw new Error('That link is not a SoundCloud profile.');
  } catch (e) {
    if (text.includes('soundcloud.com') || !/Not found/.test(e.message)) throw e;
  }
  const page = await api(`/search/users?q=${encodeURIComponent(text)}&limit=10`);
  const user = page.collection?.find((u) => u.username.toLowerCase() === text.trim().toLowerCase());
  if (!user) throw new Error('No profile matched that name.');
  return user;
}

async function readAll(path, cap, onPage) {
  const items = [];
  while (path && items.length < cap) {
    const page = await api(path);
    items.push(...(page.collection ?? []));
    onPage?.(items.length);
    path = page.next_href ? nextPath(page.next_href) : null;
  }
  return items.slice(0, cap);
}

// Imports from a public profile: likes into favorites, playlists into local playlists.
// Playlists are keyed by their SoundCloud id, so importing again updates instead of duplicating.
async function importProfile(text, { likes, playlists, likedPlaylists }, say) {
  say('Finding profile…');
  const user = await resolveProfile(text);
  const result = { user, liked: 0, added: 0, lists: 0 };

  let likeItems = [];
  if (likes || likedPlaylists) {
    likeItems = await readAll(`/users/${user.id}/likes?limit=200`, 2000, (n) => say(`Reading ${user.username}'s likes… ${n}`));
  }
  if (likes) {
    for (const t of likeItems.map((x) => x.track).filter(Boolean)) {
      result.liked++;
      const existing = lib.favorites.find((f) => f.track.id === t.id);
      if (existing) existing.imported = true;
      else { lib.favorites.push({ track: slim(t), local: false, imported: true }); result.added++; }
    }
    lib.save('favorites');
  }

  const sources = [];
  if (playlists) sources.push(...await readAll(`/users/${user.id}/playlists?limit=50`, 100, (n) => say(`Reading ${user.username}'s playlists… ${n}`)));
  if (likedPlaylists) sources.push(...likeItems.map((x) => x.playlist).filter(Boolean));
  const seen = new Set();
  for (const [i, summary] of sources.entries()) {
    if (seen.has(summary.id)) continue;
    seen.add(summary.id);
    say(`Importing playlists… ${i + 1} of ${sources.length}`);
    try {
      const full = await api(`/playlists/${summary.id}`);
      const tracks = (await hydrate(full.tracks ?? [])).map(slim);
      const id = `sc-${full.id}`;
      const existing = lib.playlists.find((p) => p.id === id);
      const name = full.user?.id === user.id ? full.title : `${full.title} · ${artist(full)}`;
      if (existing) Object.assign(existing, { name, tracks });
      else lib.playlists.push({ id, name, source: full.id, tracks });
      result.lists++;
    } catch { /* private or removed playlists are skipped */ }
  }
  if (sources.length) lib.save('playlists');
  return result;
}

function importDialog() {
  dialog((close) => {
    const input = h('input', { class: 'input', required: true, placeholder: 'soundcloud.com/name or username', 'aria-label': 'SoundCloud profile' });
    const box = (label, checked) => {
      const c = h('input', { type: 'checkbox', checked });
      return [c, h('label', { class: 'check' }, c, label)];
    };
    const [likes, likesRow] = box('Likes → favorites', true);
    const [playlists, playlistsRow] = box('Their playlists and albums', true);
    const [liked, likedRow] = box('Playlists they liked', true);
    const status = h('p', { class: 'sub', role: 'status' }, 'Only public likes and playlists can be read. Nothing is written to SoundCloud.');
    const go = h('button', { class: 'btn' }, 'Import');
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (!likes.checked && !playlists.checked && !liked.checked) { status.textContent = 'Pick something to import.'; return; }
      go.disabled = true;
      try {
        const r = await importProfile(input.value, { likes: likes.checked, playlists: playlists.checked, likedPlaylists: liked.checked }, (t) => { status.textContent = t; });
        close();
        const parts = [likes.checked && `${r.liked} likes (${r.added} new)`, (playlists.checked || liked.checked) && `${r.lists} playlists`].filter(Boolean);
        toast(`Imported ${parts.join(' and ')} from ${r.user.username}`);
        route();
      } catch (err) {
        status.textContent = err.message;
        go.disabled = false;
      }
    } }, h('h2', {}, 'Import from SoundCloud'), input, likesRow, playlistsRow, likedRow, status,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Cancel'), go));
  });
}

// ---------- router ----------
async function route() {
  const [path, query] = (location.hash.slice(2) || 'search').split('?');
  const params = new URLSearchParams(query);
  const [name, id] = path.split('/');
  const tab = { playlist: 'search', user: 'search', local: 'library' }[name] ?? name;
  document.querySelectorAll('.nav [data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  main.scrollTo?.(0, 0);
  window.scrollTo(0, 0);
  // Each render gets its own container, so a slow render that finishes after the
  // user moved on writes into a detached element instead of the current page.
  const view = h('div', { class: 'view' });
  main.replaceChildren(view);
  if (name === 'similar') return similarView(id, view);
  if (name === 'library') return libraryView(params, view);
  if (name === 'playlist') return playlistView(id, view);
  if (name === 'user') return userView(id, params, view);
  if (name === 'local') return localPlaylistView(id, view);
  if (name === 'settings') return settingsView(params, view);
  return searchView(params, view);
}
addEventListener('hashchange', route);
// Tapping the tab again after the song changed is no hashchange, so refresh it here.
$('.nav [data-tab=similar]').addEventListener('click', () => { if (location.hash === '#/similar') route(); });

// ---------- player ----------
const ICONS = {
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" stroke="none"/>',
  prev: '<path d="M6 5h2v14H6zM20 5v14L9 12z" fill="currentColor" stroke="none"/>',
  next: '<path d="M16 5h2v14h-2zM4 5v14l11-7z" fill="currentColor" stroke="none"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  repeat: '<path d="m17 1 4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>',
  repeatOne: '<path d="m17 1 4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/><path d="M11 10h1.5v5" stroke-width="1.6"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.6 1-1.1a5.5 5.5 0 0 0 0-7.7z"/>',
  heartFill: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.6 1-1.1a5.5 5.5 0 0 0 0-7.7z" fill="currentColor" stroke="none"/>',
  queue: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
  drag: '<path d="M4 9h16M4 15h16"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
function setIcon(el, name) {
  if (el.dataset.cur === name) return;
  el.innerHTML = svg(name);
  el.dataset.cur = name;
}
document.querySelectorAll('[data-icon]').forEach((el) => setIcon(el, el.dataset.icon));
const all = (sel) => document.querySelectorAll(sel);

const audio = new Audio();
audio.preload = 'auto';
let queue = [];
let index = 0;
let original = null; // the unshuffled order while shuffle is on
let shuffle = false;
let repeat = 'off';  // off | all | one
let hls = null;
let loadToken = 0;
let loadedId = null; // track whose stream is attached to the audio element
let resumeAt = 0;    // saved position to seek to once the restored track loads
const current = () => queue[index];

// The queue survives reloads and the OS killing the PWA in the background.
let savedAt = 0;
function saveQueue() {
  savedAt = Date.now();
  store.set('player', {
    queue: queue.map(slim), original: original?.map(slim) ?? null, index, shuffle, repeat,
    position: loadedId ? audio.currentTime : resumeAt,
  });
}

async function play(list, start) {
  resumeAt = 0;
  if (shuffle) { original = list.slice(); queue = shuffleFrom(list, start); index = 0; }
  else { original = null; queue = list.slice(); index = start; }
  await load();
}

function setShuffle(on) {
  shuffle = on;
  const playing = current();
  if (on && queue.length) { original = queue.slice(); queue = shuffleFrom(queue, index); index = 0; }
  else if (!on && original) { queue = original; index = Math.max(0, queue.findIndex((t) => t.id === playing?.id)); original = null; }
  saveQueue();
  paintPlayer();
}
function cycleRepeat() {
  repeat = { off: 'all', all: 'one', one: 'off' }[repeat];
  saveQueue();
  paintPlayer();
}

let hlsLib;
function loadHls() {
  hlsLib ??= new Promise((resolve, reject) => {
    const s = h('script', { src: 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js' });
    s.onload = () => resolve(window.Hls);
    s.onerror = () => reject(new Error('Could not load the HLS player'));
    document.head.append(s);
  });
  return hlsLib;
}

// Volume levelling, reverb, distortion and low quality run the audio through Web Audio. Browsers silence
// cross-origin audio there, so while any is on, direct CDN streams go through
// our /api/media relay. Safari also skips Web Audio for the HLS it plays itself, so
// there the server joins the stream into one file (/api/song).
// Speed and pitch need none of this: the <audio> element does them.
let level = store.get('level', false);
let sound = resolveSound(store.get('sound', null));
let graph = null;
// Once built, the graph stays attached to the <audio> element for good.
const needsGraph = () => !!graph || level || sound.reverb || sound.distort || sound.lofi;

// Fixed topology; effects are switched by gain values so nothing is rewired mid-song.
// source → pre ─┬─ compressor → makeup ─┬─ mix ─┬─ clean ─────────────────┬─ tone
//               └────── bypass ─────────┘       └─ bass → clip → crunch ──┘
// tone ─┬─ full ──────────────────┬─ post ─┬─ dry ──────────── out
//       └─ muffle → grit → lofi ──┘        └─ convolver → wet ─ out
function effects(ctx, source) {
  const node = (gain) => { const g = ctx.createGain(); g.gain.value = gain; return g; };
  const pre = node(1), bypass = node(1), makeup = node(0), post = node(1), dry = node(1), wet = node(0);
  const mix = node(1), clean = node(1), crunch = node(0), tone = node(1), full = node(1), lofi = node(0);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -24;
  comp.knee.value = 30;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.25;
  const bass = ctx.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 200;
  bass.gain.value = 9;
  const clip = ctx.createWaveShaper();
  clip.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(15 * (i / 1024 - 1)));
  clip.oversample = '4x'; // keeps the crunch from turning into digital fizz
  const muffle = ctx.createConvolver();
  muffle.normalize = false;
  muffle.buffer = brickwall(ctx, 3400);
  const grit = ctx.createWaveShaper(); // twice as loud, so only the loud parts break up
  grit.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(2 * (i / 1024 - 1)));
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx, REVERB_SECONDS);
  source.connect(pre);
  pre.connect(comp).connect(makeup).connect(mix);
  pre.connect(bypass).connect(mix);
  mix.connect(clean).connect(tone);
  mix.connect(bass).connect(clip).connect(crunch).connect(tone);
  tone.connect(full).connect(post);
  tone.connect(muffle).connect(grit).connect(lofi).connect(post);
  post.connect(dry).connect(ctx.destination);
  post.connect(verb).connect(wet).connect(ctx.destination);
  return { bypass, makeup, clean, crunch, full, lofi, dry, wet };
}
// How far each switch in the chain is open for the current sound.
const effectGains = () => ({
  bypass: level ? 0 : 1,
  makeup: level ? 1.4 : 0,
  clean: sound.distort ? 0 : 1,
  crunch: sound.distort ? 0.4 : 0, // clipping is loud, so pull it back
  full: sound.lofi ? 0 : 1,
  lofi: sound.lofi ? 0.8 : 0,
  wet: sound.reverb ? 0.45 : 0,
  dry: sound.reverb ? 0.8 : 1,
});
function buildGraph() {
  if (graph) return graph;
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // or the iPhone mute switch silences it
  const ctx = new AudioContext();
  graph = { ctx, nodes: effects(ctx, ctx.createMediaElementSource(audio)) };
  return graph;
}
// Cuts everything above `hz` dead, which is what makes a bad rip sound bad; a normal
// lowpass only sounds dull. A Blackman-windowed sinc.
function brickwall(ctx, hz) {
  const len = 1023, mid = (len - 1) / 2, fc = hz / ctx.sampleRate;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const x = i - mid, w = 0.42 + 0.5 * Math.cos(Math.PI * x / mid) + 0.08 * Math.cos(2 * Math.PI * x / mid);
    data[i] = (x ? Math.sin(2 * Math.PI * fc * x) / (Math.PI * x) : 2 * fc) * w;
  }
  return buf;
}
const REVERB_SECONDS = 2.8;
// A synthetic room: stereo noise with an exponential tail.
function impulse(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  }
  return buf;
}
function wireGraph() {
  if (!needsGraph()) return; // never needed: plain <audio> output
  const g = buildGraph();
  for (const [name, gain] of Object.entries(effectGains())) g.nodes[name].gain.setTargetAtTime(gain, g.ctx.currentTime, 0.05);
  if (g.ctx.state !== 'running') g.ctx.resume().catch(() => {});
}
function applyRate() {
  audio.defaultPlaybackRate = sound.rate; // survives the next src change
  audio.playbackRate = sound.rate;
  audio.preservesPitch = sound.keepPitch;
  audio.webkitPreservesPitch = sound.keepPitch; // older Safari
}
// iPhones only start Web Audio from inside a tap, and stop it again after a call.
document.addEventListener('click', wireGraph, true);

const nativeHls = (type) => type === 'hls' && !!audio.canPlayType('application/vnd.apple.mpegurl');
const songUrl = (src) => src.replace('/api/hls?', '/api/song?');
let direct = false; // the attached stream cannot go through Web Audio
// Effects just turned on while a direct stream plays: reattach it through the server.
function effectsChanged() {
  wireGraph();
  if (needsGraph() && direct && loadedId === current()?.id) {
    resumeAt = audio.currentTime;
    const wasPlaying = !audio.paused;
    load().then(() => { if (!wasPlaying) audio.pause(); });
  }
  paintPlayer();
}
function setLevel(on) {
  level = on;
  store.set('level', on);
  effectsChanged();
}
function setSound(saved) {
  sound = resolveSound(saved);
  store.set('sound', saved);
  applyRate();
  effectsChanged();
  syncSettings();
}
applyRate();

// Synchronous whenever it can be (no HLS library left to download), so the next
// song starts inside the 'ended' event, while the phone still lets the page run.
function attach({ type, src }) {
  hls?.destroy();
  hls = null;
  direct = !needsGraph() && (type === 'progressive' || nativeHls(type));
  if (type === 'progressive' && needsGraph()) src = '/api/media?u=' + encodeURIComponent(src);
  if (nativeHls(type) && needsGraph()) src = songUrl(src);
  wireGraph();
  applyRate();
  if (type === 'hls' && !nativeHls(type)) {
    const start = (Hls) => {
      hls = new Hls();
      hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) failed(new Error('Stream failed')); });
      hls.loadSource(src);
      hls.attachMedia(audio);
    };
    if (window.Hls) return start(window.Hls);
    return loadHls().then(start);
  }
  audio.src = src;
}

async function fetchStream(track) {
  const r = await fetch('/api/stream/' + track.id);
  const body = await r.json().catch(() => ({}));
  if (r.status === 401) { showLogin(); throw Object.assign(new Error('Log in first'), { quiet: true }); }
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body;
}

// ---------- download ----------
const soundChanged = () => level || sound.rate !== 1 || sound.reverb || sound.distort || sound.lofi;
const DOWNLOAD_MAX_MINUTES = 20; // shortcut: effects are rendered in memory, stream them to disk to allow longer songs
let downloading = false;
async function download(track) {
  if (downloading) return toast('Still preparing the last download');
  downloading = true;
  all('[data-act=download]').forEach((b) => { b.disabled = true; });
  toast(`Preparing “${track.title}”…`);
  try {
    const file = await songFile(track);
    // Installed on an iPhone or iPad, a download link opens a page with no way back. The share sheet can
    // save files, but only opens from a tap, and the first one is too long ago by now.
    if (navigator.standalone && navigator.canShare?.({ files: [file] })) {
      dialog((close) => h('div', {}, h('h2', {}, 'Download ready'), h('p', { class: 'sub' }, file.name),
        h('div', { class: 'actions' },
          h('button', { class: 'btn ghost', onclick: close }, 'Cancel'),
          h('button', { class: 'btn', onclick: () => navigator.share({ files: [file] }).then(close, (e) => { if (e.name !== 'AbortError') toast(e.message); }) }, 'Save'))));
    } else saveFile(file);
  } catch (e) {
    if (!e.quiet) toast(`Could not download “${track.title}”: ${e.message}`);
  }
  downloading = false;
  all('[data-act=download]').forEach((b) => { b.disabled = false; });
}

// The song as it sounds now: untouched, or rendered through the same effects as the player into a WAV.
async function songFile(track) {
  // Taken before anything loads, so changing the style meanwhile does not mix two of them.
  const { rate, keepPitch, reverb, id, label } = sound;
  const gains = effectGains();
  const changed = soundChanged();
  if (changed && track.duration / rate > DOWNLOAD_MAX_MINUTES * 60000) throw new Error(`with effects it can be ${DOWNLOAD_MAX_MINUTES} minutes at most`);

  const { type, src } = await fetchStream(track);
  const r = await fetch(type === 'hls' ? songUrl(src) : '/api/media?u=' + encodeURIComponent(src));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const mime = r.headers.get('content-type') ?? '';
  if (mime.includes('mpegurl')) throw new Error('its stream cannot be saved as a file'); // /api/song gave up joining it
  const named = (data, ending, mime) => new File([data], `${artist(track)} - ${track.title}${ending}`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_'), { type: mime });
  if (!changed) return named(await r.blob(), mime.includes('mpeg') ? '.mp3' : '.m4a', mime);

  const hz = 44100;
  let song = await new OfflineAudioContext(2, 1, hz).decodeAudioData(await r.arrayBuffer());
  const stretched = keepPitch && rate !== 1;
  if (stretched) {
    const channels = stretch(Array.from({ length: song.numberOfChannels }, (_, i) => song.getChannelData(i)), rate, hz);
    song = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: hz });
    channels.forEach((data, i) => song.copyToChannel(data, i));
  }
  const speed = stretched ? 1 : rate;
  const ctx = new OfflineAudioContext(2, Math.ceil((song.duration / speed + (reverb ? REVERB_SECONDS : 0)) * hz), hz);
  const source = new AudioBufferSourceNode(ctx, { buffer: song, playbackRate: speed });
  const nodes = effects(ctx, source);
  for (const [name, gain] of Object.entries(gains)) nodes[name].gain.value = gain;
  source.start();
  const out = await ctx.startRendering();
  return named(toWav([out.getChannelData(0), out.getChannelData(1)], hz), ` (${id === 'normal' ? 'Levelled' : label}).wav`, 'audio/wav');
}

// The next song's stream is resolved while this one plays. Phones suspend a PWA in
// the background once audio stops, so a fetch between songs may never finish.
let prefetched = null; // { id, body, at }
let prefetching = null;
function upcoming() {
  const n = nextIndex(index, queue.length, repeat, true);
  return n === null || n === index ? null : queue[n];
}
function prefetchNext() {
  const t = upcoming();
  if (!t && autoplay && repeat === 'off') { extendWithRelated()?.catch(() => {}); return; }
  if (!t || prefetched?.id === t.id || prefetching === t.id) return;
  prefetching = t.id;
  fetchStream(t)
    .then((body) => {
      prefetched = { id: t.id, body, at: Date.now() };
      if (body.type === 'hls' && !nativeHls(body.type)) loadHls().catch(() => {});
      // Joining takes the server a moment, so have it ready before this song ends.
      if (nativeHls(body.type) && needsGraph()) fetch(songUrl(body.src), { method: 'HEAD' }).catch(() => {});
    })
    .catch(() => {}) // load() retries normally and reports the error
    .finally(() => { prefetching = null; });
}
function takePrefetched(id) {
  const p = prefetched;
  prefetched = null;
  // Stream URLs are signed and expire; a stale one is fetched again.
  return p?.id === id && Date.now() - p.at < 10 * 60000 ? p.body : null;
}

async function load() {
  const track = current();
  if (!track) return;
  const token = ++loadToken;
  audio.pause();
  paintPlayer(true);
  try {
    // No await on the prefetched path: attach and play() run in the same task as 'ended'.
    const body = takePrefetched(track.id) ?? await fetchStream(track);
    if (token !== loadToken) return;
    const pending = attach(body);
    if (pending) await pending;
    if (token !== loadToken) return;
    loadedId = track.id;
    if (resumeAt) {
      const at = resumeAt;
      resumeAt = 0;
      audio.addEventListener('loadedmetadata', () => { audio.currentTime = at; }, { once: true });
    }
    saveQueue();
    const blocked = await audio.play().then(() => false, (e) => {
      if (e.name === 'NotAllowedError') return true;
      throw e;
    });
    // The browser refused to start without a tap. Say so instead of sitting there paused.
    if (blocked) toast('Tap play to continue');
    if (!blocked) lib.recordPlay(track);
  } catch (e) {
    if (token === loadToken && !e.quiet) failed(e);
  }
  paintPlayer();
}

function failed(e) {
  const track = current();
  toast(`Skipped “${track?.title}”: ${e.message}`);
  if (index + 1 < queue.length) { index++; load(); } else paintPlayer();
}

// Sleep timer: a time, or "end" to stop after the current track.
let sleep = null; // { at: ms timestamp } | { end: true }
function setSleep(minutes) {
  sleep = minutes === 'end' ? { end: true } : minutes ? { at: Date.now() + minutes * 60000 } : null;
  paintSleep();
  if (sleep) toast(sleep.end ? 'Stopping after this track' : `Stopping in ${minutes} minutes`);
}
function paintSleep() {
  const left = sleep?.at ? Math.max(1, Math.ceil((sleep.at - Date.now()) / 60000)) : 0;
  const label = !sleep ? 'Sleep' : sleep.end ? 'Sleep: end of track' : `Sleep: ${left} min`;
  all('[data-act=sleep]').forEach((b) => { b.textContent = label; b.classList.toggle('on', !!sleep); });
}
function sleepMenu() {
  dialog((close) => {
    const opt = (label, v) => h('li', {}, h('button', { class: 'btn ghost wide', onclick: () => { close(); setSleep(v); } }, label));
    return h('div', {}, h('h2', {}, 'Sleep timer'),
      h('ul', { class: 'picker' }, opt('15 minutes', 15), opt('30 minutes', 30), opt('45 minutes', 45), opt('1 hour', 60), opt('End of this track', 'end'), sleep && opt('Turn off', 0)),
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: close }, 'Close')));
  });
}
// Checked from timeupdate, which keeps firing while audio plays in the background.
function checkSleep() {
  if (!sleep?.at) return;
  if (Date.now() >= sleep.at) { sleep = null; audio.pause(); toast('Sleep timer: paused'); }
  paintSleep();
}

// auto: the track ended by itself, so "repeat one" replays it.
function advance(auto) {
  if (auto && sleep?.end) { sleep = null; paintSleep(); return paintPlayer(); }
  const n = nextIndex(index, queue.length, repeat, auto);
  if (n === null) return auto ? queueEnded() : undefined;
  if (n === index) { audio.currentTime = 0; audio.play().catch(() => {}); return; }
  index = n;
  load();
}
// When the queue runs out, keep going with tracks SoundCloud lists as related.
let autoplay = store.get('autoplay', true);
// Called near the end of the last track, so the next one can be prefetched in time.
let extending = null;
function extendWithRelated() {
  const last = current();
  if (!autoplay || !last || extending) return extending;
  extending = api(`/tracks/${last.id}/related?limit=20`).then((page) => {
    const have = new Set(queue.map((t) => t.id));
    const more = (page.collection ?? []).filter((t) => playable(t) && !have.has(t.id));
    if (!more.length || current() !== last) return false;
    queue.push(...more);
    original?.push(...more);
    saveQueue();
    paintPlayer();
    return true;
  }).finally(() => { extending = null; });
  return extending;
}
async function queueEnded() {
  if (!autoplay || !current()) return paintPlayer();
  try {
    if (await extendWithRelated()) { index++; load(); } else paintPlayer();
  } catch (e) {
    toast(`Autoplay stopped: ${e.message}`);
    paintPlayer();
  }
}
const next = () => advance(false);
const previous = () => {
  if (audio.currentTime > 3 || index === 0) audio.currentTime = 0;
  else { index--; load(); }
};
const toggle = () => {
  if (!current()) return;
  if (loadedId !== current().id) return load();
  audio.paused ? audio.play().catch(() => {}) : audio.pause();
};

audio.addEventListener('ended', () => advance(true));
audio.addEventListener('error', () => { if (!hls && audio.src) failed(new Error('Stream failed')); });
['play', 'pause', 'playing', 'waiting'].forEach((ev) => audio.addEventListener(ev, () => paintPlayer()));

const duration = () => isFinite(audio.duration) && audio.duration ? audio.duration * 1000 : current()?.duration ?? 0;
let seeking = false;
function paintTime(ms) {
  all('[data-bind=time]').forEach((el) => { el.textContent = `${fmt(ms)} / ${fmt(duration())}`; });
  all('[data-bind=elapsed]').forEach((el) => { el.textContent = fmt(ms); });
  all('[data-bind=duration]').forEach((el) => { el.textContent = fmt(duration()); });
}
const paintFill = (seek) => seek.style.setProperty('--fill', seek.value / 1000);
all('.seek').forEach((seek) => {
  seek.addEventListener('input', () => { seeking = true; paintFill(seek); paintTime(seek.value / 1000 * duration()); });
  seek.addEventListener('change', () => {
    seeking = false;
    if (loadedId && isFinite(audio.duration)) audio.currentTime = seek.value / 1000 * audio.duration;
    else if (current()) { resumeAt = seek.value / 1000 * duration() / 1000; saveQueue(); }
  });
});
function paintPosition(ms) {
  if (seeking) return;
  const v = duration() ? Math.round(ms / duration() * 1000) : 0;
  all('.seek').forEach((seek) => { seek.value = v; paintFill(seek); });
  // Blackout: the cover falls apart as the song goes on.
  const damage = v < 400 ? '1' : v < 800 ? '2' : '3';
  if ($('#np').dataset.damage !== damage) $('#np').dataset.damage = damage;
  paintTime(ms);
}

audio.addEventListener('timeupdate', () => {
  if (Date.now() - savedAt > 5000) saveQueue();
  if (isFinite(audio.duration) && audio.duration - audio.currentTime < 30) prefetchNext();
  checkSleep();
  paintPosition(audio.currentTime * 1000);
  if ('mediaSession' in navigator && isFinite(audio.duration)) {
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate }); } catch { /* not supported */ }
  }
});

$('.np-styles').append(...STYLES.map((st) =>
  h('button', { class: 'chip', role: 'radio', 'data-style': st.id, onclick: () => setSound({ style: st.id }) }, st.label)),
h('button', { class: 'chip', role: 'radio', 'data-style': 'custom', onclick: () => { // starts from what is playing; its sliders are in Settings
  setSound({ ...sound, style: 'custom' });
  hideNowPlaying();
  location.hash = '#/settings';
} }, 'Custom'));

// Blackout only: shrinks a big title from `from` px until it takes at most `lines` lines, down to `to` px.
// Returns whether it fits. If not, it takes the lines it needs, so nothing is ever cut off.
function shrink(el, lines, from, to) {
  for (let size = from; ; size -= 2) {
    el.style.fontSize = `${size}px`;
    if (size < 28) el.style.setProperty('--wide', 1); // very long: give up the stretch before the size
    if (el.scrollWidth <= el.clientWidth && el.clientHeight < size * 1.1 * (lines + 0.5)) return true;
    if (size - 2 < to) return false;
  }
}
function fitTitles() {
  for (const el of all('.np-meta .title, .hero h1')) {
    el.style.cssText = '';
    sliceTitle(el);
    if (!isBlackout() || !el.offsetParent) continue;
    const max = parseFloat(getComputedStyle(el).fontSize);
    el.style.overflowWrap = 'normal'; // no broken words while a smaller size would do
    if (el.tagName === 'H1') shrink(el, 3, max, 20);
    else if (!shrink(el, 1, max, max / 2)) shrink(el, 2, max * 0.75, 20);
    el.style.overflowWrap = '';
    el.style.setProperty('--lines', Math.round(el.clientHeight / (parseFloat(el.style.fontSize) * 1.1))); // the overlap with the cover grows with them
  }
}
addEventListener('resize', fitTitles);
document.fonts?.addEventListener('loadingdone', fitTitles);

// Blackout: every 40 to 90 seconds of listening, one slice of the cover jumps aside for 150 ms.
function twitch() {
  setTimeout(() => {
    const cuts = [...all('#np .cut')].filter((el) => el.checkVisibility?.() ?? el.offsetParent);
    if (isBlackout() && cuts.length && !audio.paused && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const to = { transform: `translateX(${Math.random() < 0.5 ? -7 : 7}vw)` };
      cuts[Math.floor(Math.random() * cuts.length)].animate([to, to], 150);
    }
    twitch();
  }, 40000 + Math.random() * 50000);
}
twitch();

let tornId = null; // track the now playing cover is broken for
function paintPlayer(loading) {
  const track = current();
  $('#player').hidden = !track;
  document.body.classList.toggle('has-player', !!track);
  if (!track) return;
  all('[data-bind=art]').forEach((el) => {
    const cover = art(track, el.dataset.size ?? 't120x120');
    if (!cover) el.removeAttribute('src'); // an empty box, not a broken-image icon
    else if (el.src !== cover) el.src = cover;
  });
  all('[data-bind=title]').forEach((el) => { el.textContent = track.title; });
  all('[data-bind=artist]').forEach((el) => {
    el.textContent = loading ? 'Loading…' : artist(track);
    if (el.tagName === 'A') el.href = track.user?.id ? `#/user/${track.user.id}` : '#';
  });
  fitTitles();
  all('[data-track]').forEach((el) => el.classList.toggle('playing', el.dataset.track === String(track.id)));
  $('#np').dataset.sound = sound.id;
  all('.np-styles .chip').forEach((b) => { const on = b.dataset.style === sound.id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  const cover = art(track);
  if (tornId !== track.id) {
    tornId = track.id;
    $('#np .torn').replaceChildren(...tornLayers(track.id, cover));
    $('#np').dataset.damage = '1';
  }
  $('#np').style.setProperty('--cover', cover ? `url(${JSON.stringify(cover)})` : 'none');
  all('[data-act=play]').forEach((b) => { setIcon(b, audio.paused ? 'play' : 'pause'); b.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause'); });
  all('[data-act=prev]').forEach((b) => { b.disabled = index === 0 && audio.currentTime <= 3; });
  all('[data-act=next]').forEach((b) => { b.disabled = index + 1 >= queue.length && repeat !== 'all'; });
  const fav = lib.isFav(track.id);
  all('[data-act=fav]').forEach((b) => { setIcon(b, fav ? 'heartFill' : 'heart'); b.classList.toggle('on', fav); b.setAttribute('aria-pressed', fav); });
  all('[data-act=sound]').forEach((b) => { b.textContent = `Sound: ${sound.label}`; b.classList.toggle('on', sound.id !== 'normal'); });
  all('[data-act=level]').forEach((b) => { b.classList.toggle('on', level); b.setAttribute('aria-pressed', level); });
  all('[data-act=autoplay]').forEach((b) => { b.classList.toggle('on', autoplay); b.setAttribute('aria-pressed', autoplay); b.textContent = autoplay ? 'Autoplay on' : 'Autoplay off'; });
  all('[data-act=shuffle]').forEach((b) => { b.classList.toggle('on', shuffle); b.setAttribute('aria-pressed', shuffle); });
  all('[data-act=repeat]').forEach((b) => {
    setIcon(b, repeat === 'one' ? 'repeatOne' : 'repeat');
    b.classList.toggle('on', repeat !== 'off');
    b.setAttribute('aria-label', { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[repeat]);
  });
  document.title = `${track.title} · altaria`;
  paintQueue();
  if ('mediaSession' in navigator) {
    const big = art(track);
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: artist(track), artwork: big ? [{ src: big, sizes: '500x500', type: 'image/jpeg' }] : [] });
    navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  }
}

function enqueue(track, nextUp) {
  if (!queue.length) return play([track], 0);
  queue.splice(nextUp ? index + 1 : queue.length, 0, track);
  if (original) {
    const at = original.findIndex((t) => t.id === current().id);
    original.splice(nextUp ? at + 1 : original.length, 0, track);
  }
  saveQueue();
  paintPlayer();
  toast(nextUp ? `Playing “${track.title}” next` : `Added “${track.title}” to the queue`);
}

function moveInQueue(from, to) {
  if (to < 0 || to >= queue.length || to === from) return;
  ({ list: queue, playing: index } = move(queue, from, to, index));
  saveQueue();
  paintPlayer();
  $('#queue-list').children[to]?.querySelector('.drag')?.focus();
}

function removeFromQueue(i) {
  const [gone] = queue.splice(i, 1);
  if (i < index) index--;
  if (original) original = original.filter((t) => t.id !== gone.id);
  saveQueue();
  paintPlayer();
}

// Pointer drag works for mouse and touch; arrow keys on the handle do the same.
function dragHandle(i) {
  const handle = h('button', { class: 'icon drag', 'aria-label': 'Move (arrow keys)', title: 'Drag to reorder' });
  setIcon(handle, 'drag');
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); moveInQueue(i, i + (e.key === 'ArrowUp' ? -1 : 1)); }
  });
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const items = [...$('#queue-list').children];
    const li = items[i];
    const startY = e.clientY;
    let to = i;
    handle.setPointerCapture(e.pointerId);
    li.classList.add('dragging');
    const onMove = (ev) => {
      li.style.transform = `translateY(${ev.clientY - startY}px)`;
      to = items.filter((el, j) => { if (j === i) return false; const r = el.getBoundingClientRect(); return r.top + r.height / 2 < ev.clientY; }).length;
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      li.classList.remove('dragging');
      li.style.transform = '';
      if (to !== i) moveInQueue(i, to);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp, { once: true });
    handle.addEventListener('pointercancel', onUp, { once: true });
  });
  return handle;
}

function paintQueue() {
  if ($('#queue').hidden) return;
  // shortcut: no auto-scroll while dragging, so very long queues need the arrow keys or two drags.
  $('#queue-list').replaceChildren(...queue.map((t, i) => h('li', { class: 'row' + (i === index ? ' on' : '') },
    dragHandle(i),
    h('button', { class: 'row-main', onclick: () => { index = i; load(); } },
      img(art(t, 't120x120')), h('div', { class: 'meta' }, h('div', { class: 'title' }, t.title), h('div', { class: 'sub' }, artist(t)))),
    i !== index && h('button', { class: 'icon', 'aria-label': `Remove ${t.title} from the queue`, onclick: () => removeFromQueue(i) }, '✕'))));
  $('#queue-list .on')?.scrollIntoView({ block: 'nearest' });
}
const toggleQueue = () => { $('#queue').hidden = !$('#queue').hidden; paintQueue(); };

// Full-screen view. It takes a history entry so the phone's back gesture closes it.
function openNowPlaying() {
  if (!current() || !$('#np').hidden) return;
  $('#np').hidden = false;
  document.body.classList.add('np-shown');
  fitTitles();
  $('.np-styles .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  history.pushState({ np: true }, '');
  $('#np [data-act=collapse]').focus();
}
function hideNowPlaying() {
  $('#np').hidden = true;
  document.body.classList.remove('np-shown');
}
addEventListener('popstate', hideNowPlaying);
addEventListener('hashchange', hideNowPlaying);
const closeNowPlaying = () => { if (history.state?.np) history.back(); else hideNowPlaying(); };

const ACTIONS = {
  expand: openNowPlaying,
  collapse: closeNowPlaying,
  menu: () => { if (current()) trackMenu(current()); },
  play: toggle,
  next,
  prev: previous,
  shuffle: () => setShuffle(!shuffle),
  autoplay: () => { autoplay = !autoplay; store.set('autoplay', autoplay); paintPlayer(); },
  sleep: sleepMenu,
  level: () => setLevel(!level),
  sound: soundMenu,
  repeat: cycleRepeat,
  queue: toggleQueue,
  download: () => { if (current()) download(current()); },
  fav: () => { const t = current(); if (t) { lib.toggleFav(t); paintPlayer(); route(); } },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && ACTIONS[b.dataset.act]) ACTIONS[b.dataset.act]();
});
$('#queue-close').addEventListener('click', () => { $('#queue').hidden = true; });

if ('mediaSession' in navigator) {
  // iOS drops handlers set before the page is "Now Playing" and shows ±seconds buttons instead, so set them on every start.
  audio.addEventListener('playing', () => {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', toggle);
    ms.setActionHandler('pause', toggle);
    ms.setActionHandler('nexttrack', next);
    ms.setActionHandler('previoustrack', previous);
    try { ms.setActionHandler('seekto', (d) => { audio.currentTime = d.seekTime; }); } catch { /* not supported */ }
  });
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog') || e.metaKey || e.ctrlKey) return;
  if (e.code === 'Space') { e.preventDefault(); toggle(); }
  if (e.key === 'Escape' && !$('#np').hidden) closeNowPlaying();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

addEventListener('pagehide', saveQueue);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && current()) saveQueue(); });
const savedPlayer = store.get('player', null);
if (savedPlayer?.queue?.length) {
  queue = savedPlayer.queue;
  original = savedPlayer.original ?? null;
  shuffle = !!savedPlayer.shuffle && !!original;
  repeat = ['all', 'one'].includes(savedPlayer.repeat) ? savedPlayer.repeat : 'off';
  index = Math.min(savedPlayer.index ?? 0, queue.length - 1);
  resumeAt = savedPlayer.position || 0;
  paintPlayer();
  paintPosition(resumeAt * 1000);
}

// Offline: no answer at all, so keep going with the local library.
const r = await fetch('/api/session').catch(() => null);
session = r ? { ...session, ...(await r.json().catch(() => ({}))) } : session;
if (r?.status === 401) showLogin();
else {
  // Opened from the share sheet (manifest share_target): /share?url=…&text=…
  if (location.pathname === '/share') {
    const q = new URLSearchParams(location.search);
    history.replaceState(null, '', '/#/search');
    openLink(['url', 'text', 'title'].map((k) => q.get(k) ?? '').join(' '));
  }
  if (r?.ok) {
    // New account for this browser: its server copy is not what we hold, so start from rev 0.
    if (store.get('syncUser', null) !== session.user) { sync.rev = 0; store.set('syncRev', 0); store.set('syncUser', session.user); }
    sync.start();
  }
  route();
}
