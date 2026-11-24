# 0003: Local music library with public-likes import

Status: accepted, 2026-11-16

## Context

altaria could search, browse and play SoundCloud without an account, but it had
no memory of what the listener saved or played. The request adds four things:

- import the favorites of a SoundCloud profile;
- local playlists;
- favoriting inside the app, merged with imported favorites;
- export and import of training data and history.

SoundCloud's public `api-v2` returns a user's likes without a token when the
profile allows it. The app still has no login, no server and no sync.

## Decision

### A second local database

`altaria_library.db` holds `tracks`, `favorites`, `playlists`,
`playlist_tracks` and `history`. It sits behind `LibraryRepository`, with a
versioned schema and `schema_migrations`, exactly like training. Keeping it
separate means a training restore or reset cannot damage the music library, and
the training backup format does not need a migration for unrelated tables.

`LibraryStore` exposes the lists to widgets through `LibraryScope`. The app opens
the database in `main.dart` before `runApp`.

### One favorites list, two origins

A favorite row is keyed by the SoundCloud track id. `local` and `imported` flags
say where it came from. Importing a profile's likes updates an existing row
rather than inserting a duplicate, so imported and local favorites are one list.
Removing a favorite removes the row.

Each track is stored as a JSON snapshot including its transcodings. The signed
CDN URL is resolved again on every play, so a saved track survives a restart and
a stale signature. A snapshot needs a network connection to play; there is no
download or offline catalogue.

### Public likes only

`SoundCloudClient.resolveProfile` accepts a profile URL, a scheme-less link or a
permalink, and falls back to an exact username match. `userLikes` reads
`/users/{id}/likes`, keeps only entries that carry a track, and follows
`next_href` up to 2,000 tracks. Private likes reject the request and surface as a
readable error; no token is stored.

### History from the player

The audio handler remains the only player. It reports a started track through
`onTrackStarted` only after a stream resolves, and the app records that in the
library. This covers every screen and avoids recording failed loads.
Consecutive plays of the same track inside 45 seconds collapse into one row; the
table keeps the newest 500.

### One backup file, two payloads

`AppBackup` wraps the existing `altaria-backup` version 1 training object and the
`altaria-library` version 1 library object in an `altaria-backup` version 2 file.
`split` validates both payloads before either database is touched. Version 1
files pass through as training only, so old backups keep working.

## Consequences

- The library works offline once imported; playback still needs the network.
- The merge rule is intentionally simple: one row per SoundCloud track, newest
  local favorite first. There is no conflict resolution or deletion tombstones.
- A v2 restore uses two transactions, one per database. Both payloads are
  validated first, but a disk failure between them can leave training restored
  and the library old. The app reports the error; there is no distributed
  transaction.
- Profile import is read-only and public. It cannot see private likes and never
  writes to SoundCloud.
- The Listen tab now has three destinations (Search, Browse, Library), so the
  shell's stack index for Train starts at 3.
- Library data is part of the one JSON backup. There is still no cloud sync.
