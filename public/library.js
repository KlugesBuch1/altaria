// The library document: favorites, playlists and history. Shared by the app,
// the export file and (later) server sync, so it stays plain JSON.
export const HISTORY_LIMIT = 500;

const isTrack = (t) => t && typeof t === 'object' && Number.isInteger(t.id) && typeof t.title === 'string';

// Drops anything malformed so a hand-edited or foreign file can't break the app.
export function cleanLibrary(data) {
  if (!data || typeof data !== 'object') throw new Error('Not an altaria library file');
  if (data.format !== undefined && data.format !== 'altaria-library') throw new Error('Not an altaria library file');
  const arr = (v) => Array.isArray(v) ? v : [];
  return {
    favorites: arr(data.favorites).filter((f) => f && isTrack(f.track))
      .map((f) => ({ track: f.track, local: !!f.local, imported: !!f.imported })),
    playlists: arr(data.playlists).filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      .map((p) => ({ ...p, tracks: arr(p.tracks).filter(isTrack) })),
    history: arr(data.history).filter((x) => x && isTrack(x.track) && Number.isFinite(x.at)),
    searches: arr(data.searches).filter((s) => typeof s === 'string').slice(0, 20),
  };
}

// Union of two libraries. Nothing in `base` is lost; `incoming` only adds.
export function mergeLibrary(base, incoming) {
  const a = cleanLibrary(base);
  const b = cleanLibrary(incoming);

  const favorites = [...a.favorites];
  for (const f of b.favorites) {
    const hit = favorites.find((x) => x.track.id === f.track.id);
    if (hit) { hit.local ||= f.local; hit.imported ||= f.imported; } else favorites.push(f);
  }

  const playlists = [...a.playlists];
  for (const p of b.playlists) {
    const hit = playlists.find((x) => x.id === p.id);
    if (!hit) { playlists.push(p); continue; }
    for (const t of p.tracks) if (!hit.tracks.some((x) => x.id === t.id)) hit.tracks.push(t);
  }

  const seen = new Set();
  const history = [...a.history, ...b.history]
    .sort((x, y) => y.at - x.at)
    .filter((x) => { const k = `${x.track.id}@${x.at}`; return !seen.has(k) && seen.add(k); })
    .slice(0, HISTORY_LIMIT);

  const searches = [...new Set([...a.searches, ...b.searches])].slice(0, 20);
  return { favorites, playlists, history, searches };
}
