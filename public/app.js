// altaria web: SoundCloud search, charts, a local library and one player.
import { cleanLibrary, mergeLibrary, HISTORY_LIMIT } from './library.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');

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
  return el;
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
  const paint = () => { const on = lib.isFav(track.id); b.textContent = on ? '♥' : '♡'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
  b.addEventListener('click', (e) => { e.stopPropagation(); toast(lib.toggleFav(track) ? 'Added to favorites' : 'Removed from favorites'); paint(); paintPlayer(); });
  paint();
  return b;
}

function trackRow(track, list, index, extra) {
  const ok = playable(track);
  return h('li', { class: 'row' + (ok ? '' : ' disabled') },
    h('button', { class: 'row-main', disabled: !ok, onclick: () => play(list, index) },
      img(art(track, 't120x120')),
      h('div', { class: 'meta' },
        h('div', { class: 'title' }, track.title),
        h('div', { class: 'sub' }, artist(track), track.policy === 'SNIP' ? ' · preview' : '', ok ? '' : ' · not playable')),
      h('span', { class: 'time' }, fmt(track.duration))),
    favButton(track),
    h('button', { class: 'icon', 'aria-label': 'Add to playlist', onclick: () => addToPlaylist(track) }, '+'),
    extra);
}
const trackList = (tracks, extra) => h('ol', { class: 'list' }, tracks.map((t, i) => trackRow(t, tracks, i, extra?.(t, i))));

function cardRow(image, title, sub, href) {
  return h('li', { class: 'row' }, h('a', { class: 'row-main', href }, img(image), h('div', { class: 'meta' }, h('div', { class: 'title' }, title), h('div', { class: 'sub' }, sub))));
}

function header(title, sub, image, actions = []) {
  return h('header', { class: 'hero' }, image !== undefined && img(image, 'hero-art'),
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

// ---------- views ----------
const GENRES = ['all-music', 'electronic', 'house', 'techno', 'deephouse', 'drumbass', 'dubstep', 'ambient',
  'hiphoprap', 'rbsoul', 'pop', 'rock', 'alternativerock', 'indie', 'metal', 'jazzblues', 'classical', 'folksingersongwriter'];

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

async function searchView(params) {
  const q = params.get('q') ?? '';
  const kind = params.get('kind') ?? 'tracks';
  const input = h('input', { class: 'input', type: 'search', value: q, placeholder: 'Tracks, artists, playlists', 'aria-label': 'Search' });
  const form = h('form', { class: 'search', onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) location.hash = `#/search?q=${encodeURIComponent(v)}&kind=${kind}`; } }, input);
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, ['tracks', 'playlists', 'users'].map((k) =>
    h('a', { href: `#/search?q=${encodeURIComponent(q)}&kind=${k}`, class: k === kind ? 'on' : '', role: 'tab', 'aria-selected': k === kind },
      { tracks: 'Tracks', playlists: 'Playlists', users: 'Artists' }[k])));
  main.replaceChildren(h('h1', {}, 'Search'), form);
  if (!q) { input.focus(); return main.append(h('div', { class: 'empty' }, 'Search SoundCloud. No account needed.')); }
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

async function browseView(params) {
  const kind = params.get('kind') ?? 'trending';
  const genre = params.get('genre') ?? 'all-music';
  const go = (k, g) => { location.hash = `#/browse?kind=${k}&genre=${g}`; };
  const select = h('select', { class: 'input', 'aria-label': 'Genre', onchange: (e) => go(kind, e.target.value) },
    GENRES.map((g) => h('option', { value: g, selected: g === genre }, g === 'all-music' ? 'All music' : g)));
  main.replaceChildren(h('h1', {}, 'Browse'),
    h('div', { class: 'toolbar' },
      h('div', { class: 'tabs' }, ['trending', 'top'].map((k) => h('a', { href: `#/browse?kind=${k}&genre=${genre}`, class: k === kind ? 'on' : '' }, k === 'top' ? 'Top 50' : 'New & hot'))),
      select),
    spinner());
  try {
    const page = await api(`/charts?kind=${kind}&genre=soundcloud:genres:${genre}&limit=50`);
    const tracks = (page.collection ?? []).map((e) => e.track).filter(Boolean);
    main.lastChild.replaceWith(tracks.length ? trackList(tracks) : h('div', { class: 'empty' }, 'No chart for this genre.'));
  } catch (e) { main.lastChild.replaceWith(errorBox(e, route)); }
}

async function playlistView(id) {
  main.replaceChildren(spinner());
  try {
    const p = await api(`/playlists/${id}`);
    const tracks = await hydrate(p.tracks ?? []);
    main.replaceChildren(
      header(p.title, `${artist(p)} · ${tracks.length} tracks · ${fmt(tracks.reduce((a, t) => a + (t.duration || 0), 0))}`, art(p),
        [h('button', { class: 'btn', onclick: () => play(tracks, 0) }, 'Play'),
         h('button', { class: 'btn ghost', onclick: async () => {
           const pl = await newPlaylist(); if (!pl) return;
           pl.tracks = tracks.map(slim); lib.save('playlists'); toast(`Saved as ${pl.name}`);
         } }, 'Save copy'),
         p.user && h('a', { class: 'btn ghost', href: `#/user/${p.user.id}` }, artist(p))]),
      trackList(tracks));
  } catch (e) { main.replaceChildren(errorBox(e, route)); }
}

async function userView(id) {
  main.replaceChildren(spinner());
  try {
    const u = await api(`/users/${id}`);
    const list = h('ol', { class: 'list' });
    const tracks = [];
    const playAll = h('button', { class: 'btn', onclick: () => play(tracks, 0) }, 'Play');
    main.replaceChildren(header(u.username, `${count(u.followers_count)} followers · ${u.track_count ?? 0} tracks`, artworkAt(u.avatar_url), [playAll]), list);
    main.append(await paged(`/users/${id}/tracks?limit=50`, (items) => {
      const start = tracks.length;
      tracks.push(...items);
      items.forEach((t, i) => list.append(trackRow(t, tracks, start + i)));
    }, list));
  } catch (e) { main.replaceChildren(errorBox(e, route)); }
}

function libraryView(params) {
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
      tracks.length > 0 && h('button', { class: 'btn', onclick: () => play(tracks, 0) }, 'Play'),
      h('button', { class: 'btn ghost', onclick: importDialog }, 'Import likes')));
    main.append(tracks.length ? trackList(tracks) : h('div', { class: 'empty' }, 'Tap ♡ on any track, or import the public likes of a SoundCloud profile.'));
  } else if (tab === 'playlists') {
    main.append(h('div', { class: 'toolbar' }, h('button', { class: 'btn', onclick: async () => { const pl = await newPlaylist(); if (pl) location.hash = `#/local/${pl.id}`; } }, 'New playlist')));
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

function localPlaylistView(id) {
  const pl = lib.playlists.find((p) => p.id === id);
  if (!pl) return main.replaceChildren(h('div', { class: 'empty' }, 'That playlist no longer exists.'));
  const remove = (t) => h('button', { class: 'icon', 'aria-label': 'Remove from playlist', onclick: () => {
    pl.tracks = pl.tracks.filter((x) => x.id !== t.id); lib.save('playlists'); route();
  } }, '✕');
  main.replaceChildren(
    header(pl.name, `${pl.tracks.length} tracks`, pl.tracks[0] ? art(pl.tracks[0]) : null, [
      pl.tracks.length > 0 && h('button', { class: 'btn', onclick: () => play(pl.tracks, 0) }, 'Play'),
      h('button', { class: 'btn ghost', onclick: async () => { const n = await prompt('Rename playlist', pl.name); if (n) { pl.name = n; lib.save('playlists'); route(); } } }, 'Rename'),
      h('button', { class: 'btn ghost', onclick: () => {
        if (!confirm(`Delete “${pl.name}”? This cannot be undone.`)) return;
        lib.playlists = lib.playlists.filter((p) => p !== pl); lib.save('playlists'); location.hash = '#/library?tab=playlists';
      } }, 'Delete')]),
    pl.tracks.length ? trackList(pl.tracks, remove) : h('div', { class: 'empty' }, 'Add tracks with + from search, browse or favorites.'));
}

// ---------- backup file ----------
function exportLibrary() {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ ...lib.toJSON(), exportedAt: new Date().toISOString() })], { type: 'application/json' }));
  h('a', { href: url, download: `altaria-library-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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

function importDialog() {
  dialog((close) => {
    const input = h('input', { class: 'input', required: true, placeholder: 'soundcloud.com/name or username', 'aria-label': 'SoundCloud profile' });
    const status = h('p', { class: 'sub', role: 'status' }, 'Only public likes can be read. Nothing is written to SoundCloud.');
    const go = h('button', { class: 'btn' }, 'Import');
    const form = h('form', { onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      try {
        status.textContent = 'Finding profile…';
        const user = await resolveProfile(input.value);
        const liked = [];
        let path = `/users/${user.id}/likes?limit=200`;
        while (path && liked.length < 2000) {
          const page = await api(path);
          for (const item of page.collection ?? []) if (item.track) liked.push(item.track);
          status.textContent = `Reading ${user.username}'s likes… ${liked.length}`;
          path = page.next_href ? nextPath(page.next_href) : null;
        }
        let added = 0;
        for (const t of liked) {
          const existing = lib.favorites.find((f) => f.track.id === t.id);
          if (existing) existing.imported = true;
          else { lib.favorites.push({ track: slim(t), local: false, imported: true }); added++; }
        }
        lib.save('favorites');
        close();
        toast(`Imported ${liked.length} likes from ${user.username} (${added} new)`);
        route();
      } catch (err) {
        status.textContent = err.message;
        go.disabled = false;
      }
    } }, h('h2', {}, 'Import likes'), input, status,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Cancel'), go));
    setTimeout(() => input.focus());
    return form;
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
  if (name === 'browse') return browseView(params);
  if (name === 'library') return libraryView(params);
  if (name === 'playlist') return playlistView(id);
  if (name === 'user') return userView(id);
  if (name === 'local') return localPlaylistView(id);
  return searchView(params);
}
addEventListener('hashchange', route);

// ---------- player ----------
const audio = new Audio();
audio.preload = 'auto';
let queue = [];
let index = 0;
let hls = null;
let loadToken = 0;
let loadedId = null; // track whose stream is attached to the audio element
let resumeAt = 0;    // saved position to seek to once the restored track loads
const current = () => queue[index];

// The queue survives reloads and the OS killing the PWA in the background.
let savedAt = 0;
function saveQueue() {
  savedAt = Date.now();
  store.set('player', { queue: queue.map(slim), index, position: loadedId ? audio.currentTime : resumeAt });
}

async function play(list, start) {
  queue = list.slice();
  index = start;
  resumeAt = 0;
  await load();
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

async function attach({ type, src }) {
  hls?.destroy();
  hls = null;
  if (type === 'hls' && !audio.canPlayType('application/vnd.apple.mpegurl')) {
    const Hls = await loadHls();
    hls = new Hls();
    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) failed(new Error('Stream failed')); });
    hls.loadSource(src);
    hls.attachMedia(audio);
  } else {
    audio.src = src;
  }
}

async function load() {
  const track = current();
  if (!track) return;
  const token = ++loadToken;
  audio.pause();
  paintPlayer(true);
  try {
    const r = await fetch('/api/stream/' + track.id);
    const body = await r.json().catch(() => ({}));
    if (r.status === 401) { showLogin(); return; }
    if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
    if (token !== loadToken) return;
    await attach(body);
    if (token !== loadToken) return;
    loadedId = track.id;
    if (resumeAt) {
      const at = resumeAt;
      resumeAt = 0;
      audio.addEventListener('loadedmetadata', () => { audio.currentTime = at; }, { once: true });
    }
    saveQueue();
    await audio.play().catch((e) => { if (e.name !== 'NotAllowedError') throw e; });
    lib.recordPlay(track);
  } catch (e) {
    if (token === loadToken) failed(e);
  }
  paintPlayer();
}

function failed(e) {
  const track = current();
  toast(`Skipped “${track?.title}”: ${e.message}`);
  if (index + 1 < queue.length) { index++; load(); } else paintPlayer();
}

const next = () => { if (index + 1 < queue.length) { index++; load(); } };
const previous = () => {
  if (audio.currentTime > 3 || index === 0) audio.currentTime = 0;
  else { index--; load(); }
};
const toggle = () => {
  if (!current()) return;
  if (loadedId !== current().id) return load();
  audio.paused ? audio.play().catch(() => {}) : audio.pause();
};

audio.addEventListener('ended', next);
audio.addEventListener('error', () => { if (!hls && audio.src) failed(new Error('Stream failed')); });
['play', 'pause', 'playing', 'waiting'].forEach((ev) => audio.addEventListener(ev, () => paintPlayer()));

const seek = $('#seek');
let seeking = false;
seek.addEventListener('input', () => { seeking = true; $('#p-time').textContent = `${fmt(seek.value / 1000 * duration())} / ${fmt(duration())}`; });
seek.addEventListener('change', () => {
  seeking = false;
  if (loadedId && isFinite(audio.duration)) audio.currentTime = seek.value / 1000 * audio.duration;
  else if (current()) { resumeAt = seek.value / 1000 * duration() / 1000; saveQueue(); }
});
const duration = () => isFinite(audio.duration) && audio.duration ? audio.duration * 1000 : current()?.duration ?? 0;

audio.addEventListener('timeupdate', () => {
  if (Date.now() - savedAt > 5000) saveQueue();
  if (!seeking) {
    seek.value = duration() ? Math.round(audio.currentTime * 1000 / duration() * 1000) : 0;
    $('#p-time').textContent = `${fmt(audio.currentTime * 1000)} / ${fmt(duration())}`;
  }
  if ('mediaSession' in navigator && isFinite(audio.duration)) {
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 }); } catch { /* not supported */ }
  }
});

function paintPlayer(loading) {
  const track = current();
  $('#player').hidden = !track;
  document.body.classList.toggle('has-player', !!track);
  if (!track) return;
  const cover = art(track, 't120x120');
  $('#p-art').style.visibility = cover ? '' : 'hidden';
  if (cover) $('#p-art').src = cover;
  $('#p-title').textContent = track.title;
  $('#p-artist').textContent = loading ? 'Loading…' : artist(track);
  $('#p-play').textContent = audio.paused ? '▶' : '❚❚';
  $('#p-play').setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
  $('#p-prev').disabled = index === 0 && audio.currentTime <= 3;
  $('#p-next').disabled = index + 1 >= queue.length;
  const fav = lib.isFav(track.id);
  $('#p-fav').textContent = fav ? '♥' : '♡';
  $('#p-fav').classList.toggle('on', fav);
  document.title = `${track.title} · altaria`;
  paintQueue();
  if ('mediaSession' in navigator) {
    const big = art(track);
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: artist(track), artwork: big ? [{ src: big, sizes: '500x500', type: 'image/jpeg' }] : [] });
    navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  }
}

function paintQueue() {
  if ($('#queue').hidden) return;
  $('#queue-list').replaceChildren(...queue.map((t, i) => h('li', { class: i === index ? 'on' : '' },
    h('button', { class: 'row-main', onclick: () => { index = i; load(); } },
      img(art(t, 't120x120')), h('div', { class: 'meta' }, h('div', { class: 'title' }, t.title), h('div', { class: 'sub' }, artist(t)))))));
  $('#queue-list .on')?.scrollIntoView({ block: 'nearest' });
}

$('#p-play').addEventListener('click', toggle);
$('#p-next').addEventListener('click', next);
$('#p-prev').addEventListener('click', previous);
$('#p-fav').addEventListener('click', () => { const t = current(); if (t) { lib.toggleFav(t); paintPlayer(); route(); } });
$('#p-queue').addEventListener('click', () => { $('#queue').hidden = !$('#queue').hidden; paintQueue(); });
$('#queue-close').addEventListener('click', () => { $('#queue').hidden = true; });

if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', toggle);
  ms.setActionHandler('pause', toggle);
  ms.setActionHandler('nexttrack', next);
  ms.setActionHandler('previoustrack', previous);
  try { ms.setActionHandler('seekto', (d) => { audio.currentTime = d.seekTime; }); } catch { /* not supported */ }
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog') || e.metaKey || e.ctrlKey) return;
  if (e.code === 'Space') { e.preventDefault(); toggle(); }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

addEventListener('pagehide', saveQueue);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && current()) saveQueue(); });
const savedPlayer = store.get('player', null);
if (savedPlayer?.queue?.length) {
  queue = savedPlayer.queue;
  index = Math.min(savedPlayer.index ?? 0, queue.length - 1);
  resumeAt = savedPlayer.position || 0;
  paintPlayer();
  $('#p-time').textContent = `${fmt(resumeAt * 1000)} / ${fmt(current().duration)}`;
  seek.value = current().duration ? Math.round(resumeAt * 1e6 / current().duration) : 0;
}

// Offline: no answer at all, so keep going with the local library.
const r = await fetch('/api/session').catch(() => null);
session = r ? { ...session, ...(await r.json().catch(() => ({}))) } : session;
if (r?.status === 401) showLogin();
else {
  if (r?.ok) {
    // New account for this browser: its server copy is not what we hold, so start from rev 0.
    if (store.get('syncUser', null) !== session.user) { sync.rev = 0; store.set('syncRev', 0); store.set('syncUser', session.user); }
    sync.start();
  }
  route();
}
