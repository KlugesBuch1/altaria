# Changelog

All notable changes to altaria are documented here. The project uses
[semantic versioning](https://semver.org/).

## [2.0.0] - 2026-12-18

altaria is now a web app (PWA) and only a SoundCloud player.

### Removed

- The Flutter Android and iOS app, the training log and the food diary.

### Added

- Installable PWA: search, charts, playlists, artists, queue, favorites, local
  playlists, history and public-likes import. The library is kept in the
  browser.
- A small Node server that proxies SoundCloud's api-v2 and HLS streams.
