# altaria

Ad-free SoundCloud listening, strength training and a calorie diary, in one app.

**v1.0.0** · [Android APK][apk] · [iOS IPA][ipa] · [release notes][notes] ·
free, MIT licensed, no account

[apk]: https://github.com/KlugesBuch1/altaria/releases/latest/download/altaria-1.0.0.apk
[ipa]: https://github.com/KlugesBuch1/altaria/releases/latest/download/altaria-1.0.0-unsigned.ipa
[notes]: CHANGELOG.md

Search and play SoundCloud without an account, switch to a local training log
built for one hand and no connection, or keep a calorie diary with an optional
AI estimate. The last mode is remembered, the mini player stays above the tabs,
and music keeps playing through a workout.

The Android APK installs directly. iOS ships as an unsigned IPA for sideloading,
and that build has been installed and run on a physical iPhone.

<p align="center">
  <img src="docs/loveless.png" width="760" alt="The Loveless album by My Bloody Valentine">
</p>
<p align="center">
  <sub>My Bloody Valentine's <em>Loveless</em>, straight from SoundCloud. No account needed.</sub>
</p>

## Screenshots

| Listen | Now playing |
| --- | --- |
| <img src="docs/listen.png" width="330" alt="Search results for Loveless by My Bloody Valentine, with the mini player playing"> | <img src="docs/player.png" width="330" alt="Now playing from Loveless by My Bloody Valentine"> |
| **Listen.** Search for *Loveless* by My Bloody Valentine and keep it playing above the tabs. | **Now playing from *Loveless*.** Artwork, scrubber, transport and the queue in one screen. |

| Library | Local playlist |
| --- | --- |
| <img src="docs/library.png" width="330" alt="The Library tab with 1,648 merged favorites and the import action"> | <img src="docs/playlist.png" width="330" alt="A local playlist named Gym with one track"> |
| **Library.** Imported likes and local favorites in one list. | **Playlist.** A local set built from those favorites. |

| Train | Session |
| --- | --- |
| <img src="docs/train-home.png" width="330" alt="The Train workout tab with the mini player above the tabs"> | <img src="docs/train-session.png" width="330" alt="A workout with three completed sets and the rest timer running"> |
| **Train.** Start empty or from a routine. The mini player stays above the bottom tabs. | **Session.** Three sets logged and the rest timer running; music keeps playing. |

| Eat | Trends |
| --- | --- |
| <img src="docs/eat-diary.png" width="330" alt="The Eat diary with a 650 kcal chicken rice bowl and 1,550 kcal left"> | <img src="docs/eat-trends.png" width="330" alt="Seven-day calorie bars and recent days in the Eat trends tab"> |
| **Eat.** A daily calorie and macro diary with a goal and an optional AI estimate. | **Trends.** A week against the goal, plus recent days. |

## Listen

- Search tracks, playlists and artists, with pagination and deduplication.
- Browse the trending charts.
- Import the public likes of any SoundCloud profile into one local favorites
  list. Tracks you favorite in the app merge into the same list.
- Create local playlists, add tracks from favorites and play them back.
- See listening history, newest first.
- Queue tracks, move next and previous, seek, and see elapsed and total time.
- Keep playing in the background with lock-screen artwork and controls.
- Pause for calls and headphone unplug, then resume.
- No SoundCloud account, ads, feed, downloads or offline catalogue.

## Train

- 200 seeded movements with muscle group, equipment and original cues.
- Search and filter the library; add, edit and delete custom movements.
- Unlimited routines with ordered exercises, target sets and reps, target
  weight, per-exercise rest, notes and superset groups. Duplicate or delete a
  routine from the list.
- Start an empty workout, a routine or a repeat of a past session.
- Log working, warm-up, drop and failure sets with weight and reps, bodyweight
  reps, time, distance, RPE, per-set notes and completion.
- See previous performance while logging. Add, remove and reorder movements
  mid-workout.
- Pair or group movements as supersets. After a set, altaria offers the next
  movement in the group.
- A rest timer with per-exercise defaults, +15, -15, skip, an in-app countdown
  and a separate notification channel. It never touches the music player.
- Plate calculator with configurable bar and plate inventory, warm-up set
  calculator and 1RM / percentage table.
- History with list and calendar views, workout detail, repeat, edit and delete.
- Progress with heaviest set, reps-at-weight, estimated 1RM, set-volume records,
  per-exercise charts, body weight, tape measurements and optional photos.
- kg/lb display, default rest, plate setup, keep-screen-awake, notification
  permission and free local backups.

<p align="center">
  <img src="docs/train-progress.png" width="330" alt="Progress with records, body data and progress photos">
  <br>
  <sub>Progress: records, body data and photos, stored on the device.</sub>
</p>

Training is free and works fully offline. There is no account, paywall, IAP,
trial, ad or network requirement in the gym. The first launch does not wait for
SoundCloud discovery to open Train.

## Eat

- A daily diary with a calorie goal, what is left and protein, carbs and fat.
- Meals grouped as breakfast, lunch, dinner and snack. Edit or delete a row and
  step back through earlier days.
- Seven-day bars and a recent-days list, with over-goal days in rose.
- An optional AI estimate: describe a meal or pick a photo, review the numbers,
  then save. It uses your own Google Gemini API key, stored on the device and
  left out of backups.
- Manual logging works offline. Nothing goes to Google unless you tap estimate.

The calorie diary is local and free. The AI estimate costs whatever your Gemini
key costs; altaria does not ship a shared key or an account.

## Build

The current release is **1.0.0+1**. Flutter 3.50 (Dart 3.14), Android SDK 36
and JDK 17 were used here. The version lives in `pubspec.yaml`; the release
notes are in [CHANGELOG.md](CHANGELOG.md).

### Android

```sh
flutter pub get
flutter build apk --release
# build/app/outputs/flutter-apk/app-release.apk
```

Without a keystore the release APK falls back to the debug key so it still
installs. To sign it yourself, create `android/key.properties`:

```properties
storeFile=/path/to/upload.jks
storePassword=...
keyAlias=...
keyPassword=...
```

`key.properties`, `*.jks` and `*.keystore` are ignored.

### iOS

The `ios/` scaffold and the GitHub Actions workflow are committed. The unsigned
build runs on `macos-15` (arm64):

```sh
flutter build ios --release --no-codesign
```

The workflow packs `Payload/Runner.app` into `altaria-unsigned.ipa` and uploads
it as the `altaria-ios-unsigned` artifact. AltStore, SideStore and Sideloadly
sign an unsigned IPA with the Apple ID at install time. That unsigned IPA has
been sideloaded and run on a physical iPhone.

If these repository secrets exist, a second job also exports a signed IPA as
`altaria-ios-signed`:

| Secret | Meaning |
| --- | --- |
| `IOS_CERTIFICATE_P12` | base64 of the `.p12` certificate |
| `IOS_CERTIFICATE_PASSWORD` | password for the `.p12` |
| `IOS_PROVISIONING_PROFILE` | base64 of the `.mobileprovision` |
| `IOS_TEAM_ID` | Apple team id |
| `IOS_SIGNING_IDENTITY` | optional, defaults to `Apple Development` |
| `IOS_EXPORT_METHOD` | optional, defaults to `development` |

The Apple-signed export is the only iOS path that has not been run. It is
skipped while the secrets above are absent, and there is no local Mac, so every
iOS build comes from the macOS runner. The unsigned IPA is the tested iOS
download.

### Release artifacts

`android.yml` uploads the APK as `altaria-android-apk`. `ios.yml` uploads the
unsigned IPA as `altaria-ios-unsigned`, plus `altaria-ios-signed` when the Apple
secrets above are present. Both workflows run on `main`, on pull requests and on
manual dispatch.

## Architecture

### Three modes, one shell

`HomeShell` owns the Listen/Train/Eat switch, the bottom navigation and the
shared mini player. Search and Browse keep their existing routes and player. The
Train tab uses Workout, Routines, History and Progress. The Eat tab uses Diary,
Trends and Settings. The selected mode is stored in the same local settings
record as the training preferences. Pushing the full player works from any mode.

The music code in `lib/data/` and `lib/playback/` is unchanged in ownership:
`AltariaAudioHandler` is still the only player and the only `AudioService`.
Training code has no audio player and does not initialize an audio session.
Current-track changes and queue state still flow through the one media session.

### Local-first training

Training data lives in SQLite (`sqflite`) behind `TrainingRepository`. The
schema has numbered migrations and a `schema_migrations` table. Version 1
contains exercises, routines and their targets, workouts, workout sets, body
metrics, progress photos and settings. The repository is the only writer.

The 200-movement catalogue is seeded with `INSERT OR IGNORE` inside one batch,
keyed by a case-insensitive unique name. Seeding runs on every open and is
idempotent; custom movements survive it. Built-in movements cannot be edited.
Deleting a custom movement archives it so history keeps working while the
library hides it.

Pure calculators and record detection are in `lib/training/calculators.dart`:
kg/lb conversion, Epley 1RM, plate combinations, warm-up percentages, volume and
PRs. The UI reads them through `TrainingStore`, which also persists the last mode
and refreshes History and Progress after writes.

### Local food diary

Food entries live in `altaria_eat.db` behind `EatRepository` and `EatStore`. The
schema keeps the meal name, time, meal group, calories and macros; day totals are
computed from the entries, not stored twice. The goal and AI model are in the eat
settings row. The AI key is a separate row and `exportJson` leaves it out, so a
shared backup cannot leak it.

`EatDiaryScreen` owns the selected day and writes through `EatStore`.
`FoodAiClient` is the only network call in Eat: it posts the description and
optional photo to the Gemini `generateContent` endpoint with a JSON response
schema, then `AiEstimateSheet` shows the numbers for review. A failed or blocked
estimate never writes an entry.

### Local music library

Favorites, playlists and listening history live in a second SQLite database,
`altaria_library.db`, behind `LibraryRepository` and `LibraryStore`. The library
schema is separate from the training schema, so training import and reset never
touch music.

A favorite is keyed by the SoundCloud track id. `local` and `imported` flags
record where it came from; importing a profile's likes updates existing rows
instead of duplicating them, which is the merge. Tracks are stored as a JSON
snapshot with their transcodings, so a saved favorite still resolves a fresh
stream after a restart.

Profile import reads the public likes of the given link or permalink through
`SoundCloudClient.resolveProfile` and `userLikes`; it pages up to 2,000 tracks
and skips likes that point at playlists. Private likes need an account and stay
out.

`AltariaAudioHandler.onTrackStarted` fires only after a stream resolves, and
`main.dart` forwards it to `LibraryStore.recordPlay`. History keeps the newest
500 plays and collapses the same track within 45 seconds.

### Rest notification versus audio focus

The rest timer is app-owned. It schedules a notification on a separate Android
channel, `dev.klugesbuch.altaria.rest`, never the media channel, and uses
`USAGE_NOTIFICATION`, not `USAGE_MEDIA`. It does not request audio focus, duck,
pause or reinitialize music. In the background, the running timer posts the
alert when it reaches zero; a scheduled inexact notification is the fallback if
the process is killed. Exact-alarm permission is deliberately not requested.

If notification permission is denied, the in-app countdown, soundless visual
feedback and skip/add controls still run. The app only loses the system alert.
The channel has sound and vibration enabled; iOS uses the standard notification
permission path in `Info.plist`/`AppDelegate`.

### Backup

The full JSON backup is `altaria-backup` version 3: a `training` payload with
settings, every exercise (including custom and archived), routines, workouts and
sets, body metrics and progress photos (base64); a `library` payload with
favorites, playlists and listening history; and an `eat` payload with the food
entries and goal. It is written to a temporary file and sent through the system
share sheet. CSV export contains finished-workout set rows. Restoring replaces
training data in one transaction, library data in another and food data in a
third, then re-seeds any missing catalogue names. Version 2 backups still import
and leave the food diary alone; version 1 restores training data only. The AI key
is never in the file. There is no cloud sync.

## Deliberate cuts

- No Apple Watch or Wear OS app.
- No HealthKit or Health Connect integration.
- No home-screen widgets or Live Activities.
- No barcode scanner or packaged food database. Meals are manual or estimated
  from a description or photo.
- No cloud sync or account. Full JSON/CSV export and restore replace it.
- No offline or downloaded music. SoundCloud playback still needs a network.
- No user-token login. Existing music scope is unchanged.
- No subscriptions, purchases, ads or locked features.

## Verified

- `flutter analyze`: no issues.
- `flutter test`: 89 tests, all passing. They cover the old music behavior,
  calculators, repository persistence/import, set logging, routine editing, the
  mode switch and its narrow-header layout, music-model round-trips, the library
  repository (favorite merge, playlist order, history dedupe, export/restore),
  the heart button, the food repository/store, the Gemini request and response
  parsing, and the version 3 backup split.
- The Gemini request and parsing run against a fake HTTP client. The live request
  path also reached Gemini on the emulator with an invalid key and showed its
  "API key not valid" message. A successful live estimate has not been run
  because no valid key is stored here.
- Eat on the Android emulator: switched to Eat, added a 650 kcal meal, saw the
  daily total and 30% bar, force-stopped and relaunched into Eat with the meal
  intact. The trends tab and the no-key dialog were checked too.
- The Android debug build completes. The new screens were exercised on the
  emulator; the release APK was not rebuilt for this change.
- Release APK **1.0.0+1** installed on an Android 15 emulator.
- Airplane-mode fresh install: created a custom movement and routine, logged
  three sets, saw the rest alert, finished, and found History and a PR. After
  force-stop/relaunch the SQLite rows were still there.
- Music + training: media session stayed `PLAYING` with a 44.1 kHz media track
  while the separate rest channel fired.
- JSON backup exported, local data reset, import restored the same routines,
  workouts, settings, body metric and photo. CSV export opened the share sheet.
- Music library on the emulator: imported 1,647 public likes from a SoundCloud
  profile, favorited a search result, and saw 1,648 merged favorites with the
  local one first. Created a playlist, played it, and saw the history row.
- Version 2 backup: a 3.79 MB file held 1,648 tracks, the playlist, one history
  row and the 201 exercises. Deleted the playlist and cleared history, restored
  the file through the system picker, and both came back.
- The unsigned iOS IPA built by the `ios` workflow was sideloaded and run on a
  physical iPhone.
- The Apple-signed iOS export has not been run; it requires the secrets above.

The functional checks, commands and system excerpts are in
[docs/verification.md](docs/verification.md). That log was captured on the same
source that ships as 1.0.0+1; before the release version was set, the test APK
reported 2.0.0+2. The training architecture and deliberate cuts are recorded in
[ADR 0002](docs/adr/0002-local-first-training.md). The original music decisions
remain in [ADR 0001](docs/adr/0001-dart-api-client.md).

## Layout

```text
lib/data/       SoundCloud client and music models
lib/playback/   queue and the single audio handler
lib/library/    favorites, local playlists, history, library UI and backup data
lib/eat/        food diary, calorie totals and the Gemini estimator
lib/backup/     one-file backup that wraps training, library and eat payloads
lib/ui/         Listen screens, shell and shared player
lib/training/   models, calculators, database, repository, store and Train UI
tool/smoke.dart hits the real API: dart run tool/smoke.dart
```

Training screens are under `lib/training/ui/` and are mounted by
`lib/ui/home_shell.dart`.

## License

MIT. See [LICENSE](LICENSE).
