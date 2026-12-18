import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLibrary, mergeLibrary } from './public/library.js';

const t = (id) => ({ id, title: `t${id}` });

test('merge keeps everything and only adds', () => {
  const base = {
    favorites: [{ track: t(1), local: true }],
    playlists: [{ id: 'a', name: 'Gym', tracks: [t(1)] }],
    history: [{ track: t(1), at: 10 }],
  };
  const incoming = {
    format: 'altaria-library',
    favorites: [{ track: t(1), imported: true }, { track: t(2), local: true }],
    playlists: [{ id: 'a', name: 'Gym', tracks: [t(1), t(3)] }, { id: 'b', name: 'Run', tracks: [] }],
    history: [{ track: t(1), at: 10 }, { track: t(2), at: 20 }],
  };
  const m = mergeLibrary(base, incoming);
  assert.deepEqual(m.favorites.map((f) => [f.track.id, f.local, f.imported]), [[1, true, true], [2, true, false]]);
  assert.deepEqual(m.playlists.map((p) => [p.id, p.tracks.map((x) => x.id)]), [['a', [1, 3]], ['b', []]]);
  assert.deepEqual(m.history.map((x) => x.at), [20, 10]);
});

test('clean rejects foreign files and drops broken rows', () => {
  assert.throws(() => cleanLibrary(null));
  assert.throws(() => cleanLibrary({ format: 'altaria-backup' }));
  const c = cleanLibrary({ favorites: [{ track: { id: 'x' } }, { track: t(5) }], playlists: [{ name: 'no id' }], history: 'nope' });
  assert.equal(c.favorites.length, 1);
  assert.equal(c.playlists.length, 0);
  assert.deepEqual(c.history, []);
});
