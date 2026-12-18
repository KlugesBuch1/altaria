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

## [Unreleased]

### Listen

- Import the public likes of a SoundCloud profile by link or permalink.
- Favorite tracks from search, playlists, the player and the library. Imported
  and local favorites merge into one list keyed by track id.
- Create local playlists, add or remove tracks and play a whole set.
- Listening history, recorded when a stream starts, newest first.
- Library tab with Favorites, Playlists and History.

### Eat

- A daily calorie and macro diary with a configurable goal, meal groups and a
  day-by-day view.
- Seven-day bars and recent days, with over-goal days marked.
- An optional AI estimate from a meal description or photo. It uses a Google
  Gemini key stored on the device; the estimate is reviewed before saving.

### Backup

- One JSON backup now carries training data, the food diary, favorites,
  playlists and listening history. Version 2 backups still import and leave the
  food diary alone; version 1 restores training data only. The AI key is never
  included.

## [1.0.0] - 2026-11-15

First public release.

### Listen

- Search tracks, playlists and artists, with pagination and deduplication.
- Browse the public SoundCloud charts.
- Play a track, a playlist or an artist, with queue, previous/next and seek.
- Background playback with lock-screen artwork and transport controls.
- Pause for calls and headphone unplug, then resume.
- No SoundCloud account, ads, feed, downloads or offline catalogue.

### Train

- 200+ seeded movements with muscle group, equipment and original cues.
- Custom movements and unlimited routines with targets, rest and supersets.
- Workout logging for working, warm-up, drop and failure sets, including
  bodyweight, time, distance, RPE and per-set notes.
- Previous performance while logging, mid-workout movement changes and a
  superset flow.
- A rest timer with per-exercise defaults, +15/-15/skip, an in-app countdown and
  a separate notification channel that never interrupts music.
- Plate, warm-up and 1RM calculators.
- History, progress records, body measurements and progress photos, all local.
- kg/lb display, keep-screen-awake, notification permission and JSON/CSV
  backup. No account, paywall, trial, ad or network requirement for training.

### Release

- Android release APK built with Flutter 3.50 / Dart 3.14.
- Unsigned iOS IPA built in CI, sideloaded and run on a physical iPhone. The
  Apple-signed export remains untested.
