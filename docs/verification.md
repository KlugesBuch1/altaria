# Verification

Verified on 2026-11-14 on an Android 15 emulator (`sdk_gphone64_x86_64`, API 35)
with release APK **2.0.0+2** (`55.0 MB`). That source is released as
**1.0.0+1**; only the version metadata in `pubspec.yaml` changed after this log
was captured, and the release workflow rebuilds the APK from the same tree. The
package is `dev.klugesbuch.altaria`. The Android checks below are from that run;
the iOS sideload check was added on 2026-11-15. Commands used are listed with
the evidence.

## Build and automated checks

```text
$ flutter analyze
No issues found!

$ flutter test
+52: All tests passed!

$ flutter build apk --release
Built build/app/outputs/flutter-apk/app-release.apk (55.0 MB)

$ adb install build/app/outputs/flutter-apk/app-release.apk
Success
```

The tests cover the existing music parsing, queue, format and tile behavior;
kg/lb conversion, Epley 1RM, plate math, warm-up percentages, volume and PR
detection; repository seeding, persistence and JSON import; set logging,
routine editing and the two-mode switch.

## Fresh install in airplane mode: training only

Network was disabled before installing the fresh release package:

```text
$ adb shell cmd connectivity airplane-mode enable
$ adb shell svc wifi disable
$ adb shell svc data disable
$ adb shell ping -c 1 -W 2 8.8.8.8
connect: Network is unreachable
```

The app opened directly into its shell. Train was reachable without waiting for
SoundCloud discovery. The flow performed on the release APK was:

1. Created a custom movement, **Lantern carry** (Core, Other).
2. Created a routine, **Offline A**, with that movement as `3 × 8` and a
   10-second rest.
3. Started the routine and logged three completed sets at `40 kg × 8`.
4. Let the rest timer finish and observed the rest alert.
5. Finished the session. The summary reported 3 sets, `960 kg` volume and a
   new record card for Lantern carry.
6. Opened History and saw the finished session; Progress showed the PR card
   with heaviest, estimated 1RM and set volume.

![Three sets logged offline, with the rest timer running](train-session.png)

![History after the offline session](train-history.png)

The training screens and data did not require the network.

## Persistence after force-stop/relaunch

After the offline session, the process was force-stopped and started again:

```text
$ adb shell am force-stop dev.klugesbuch.altaria
$ adb shell monkey -p dev.klugesbuch.altaria -c android.intent.category.LAUNCHER 1
```

Train was restored as the remembered mode, and **Offline A** was still in the
Workout tab. The release SQLite database, read directly from the emulator after
a later force-stop, contained:

```text
routines|1
workouts|2
sets|4
custom_exercises|1
body_metrics|1
photos|1

Offline A|finished|3|960.0
Offline A|finished|1|320.0
```

```text
$ adb shell sqlite3 /data/data/dev.klugesbuch.altaria/databases/altaria_training.db \
    "pragma user_version;"
1
```

The settings row still contained `lastMode":"train"`, the kg preferences, the
bar/plate setup, and the notification and wake-lock choices.

## Backup, reset, import

The release app exported its data through Settings → JSON backup, which opened
the system share sheet. The generated backup was:

```text
format=altaria-backup version=1 routines=1 workouts=2 exercises=161
metrics=1 photos=1 unit=kg mode=train
```

The file was 376,384 bytes because it includes the progress photo as base64.
CSV export also produced a file and opened the share sheet.

Local training data was then reset through the app (confirmed dialog) and the
same JSON was imported through the system file picker. Afterwards:

- History showed both workouts again.
- Routines showed Offline A.
- Progress showed the Lantern carry records, the 80.5 kg body measurement and
  the progress photo.
- The database counts matched the backup.

![Progress after the backup was imported](train-progress.png)

The music process stayed alive through the training reset/import; its media
session was still `PLAYING` afterwards.

## Music continues through training and rest alerts

A track was started in Listen, then Train was opened. The media session and
audio track were still live:

```text
state=PlaybackState {state=PLAYING(3), position=30217, buffered position=90000,
  speed=1.0, ...}
metadata: size=10, description=October beat tape @amataaaaa @zink, AMATA,
  SoundCloud

new player piid:495 ... attr:AudioAttributes: usage=USAGE_MEDIA
  content=CONTENT_TYPE_MUSIC ... sampleRate=44100
```

Inside the workout, a set was completed, and the app was backgrounded while
the 10-second rest ran. The rest notification fired with music still playing.
The notification system showed two separate altaria channels:

```text
NotificationRecord(pkg=dev.klugesbuch.altaria id=7301 ... channel=dev.klugesbuch.altaria.rest)
  android.title=String (Rest over)
  android.text=String (Start the next set. Music keeps playing.)
  mAudioAttributes=AudioAttributes: usage=USAGE_NOTIFICATION ...

NotificationChannel{mId='dev.klugesbuch.altaria.playback', mName=Playback,
  mImportance=2, mAudioAttributes=usage=USAGE_NOTIFICATION ...}
NotificationChannel{mId='dev.klugesbuch.altaria.rest', mName=Rest timer,
  mImportance=4, mAudioAttributes=usage=USAGE_NOTIFICATION ...}
```

![Rest alert while music is playing and the media session remains active](rest-notification.png)

No second audio session was created. The rest channel does not use media audio
attributes and no code calls `pause`, `stop`, or `AudioService.init` from the
training feature. The only media notification remains the existing playback
notification.

The lock screen still exposes the same artwork, metadata and transport controls:

![Lock screen with the playing track](lockscreen-training.png)

## Denied notification permission

The release permission was revoked before launch, and the in-app prompt was
answered "Don’t allow":

```text
android.permission.POST_NOTIFICATIONS: granted=false
```

A new routine workout was started and one set was completed. The in-app rest
panel counted down from 10 seconds (`0:08` in the capture), while
`dumpsys notification` contained no `Rest over` record. Starting another set
after granting the permission produced the system alert again.

The timer is independent of the permission. Only the system notification is
lost.

## Listen regression

The music flow from the previous release remains:

- search tracks, sets and artists, with pagination and deduplication;
- charts, set and artist pages;
- queue, previous/next, seek, elapsed and total time;
- background playback with lock-screen artwork and controls;
- pause on calls and headphone unplug, then resume;
- unplayable encrypted-only tracks are marked `NOT STREAMABLE`.

No gym setup appears in Listen. The only new visible element is the top-level
Listen/Train switch and the remembered mode behavior.

![altaria in Train mode](train-home.png)

## Calculators

The plate calculator was exercised with a 20 kg bar and the default inventory:
100 kg produced 25 + 15 per side, an achieved load of 100 kg and a zero gap.
The same pure functions are covered in `test/training/calculators_test.dart`,
including shortfall reporting and warm-up percentages.

![Plate calculator](train-calculator.png)

Warm-up sets, the 1RM table, movements, history calendar and per-exercise
charts opened and rendered from local data. No tool or screen has a purchase
gate.

## iOS sideload

The `ios` workflow completed on `macos-15` and uploaded the
`altaria-ios-unsigned` artifact. That unsigned IPA was sideloaded onto a
physical iPhone, where it installed and ran. This covers the unsigned iOS build,
packaging and install path. The Apple-signed export job is skipped without the
signing secrets and has not been exercised.

## Music library and version 2 backup (2026-11-24)

This run used a debug APK built from the same tree on the Android 15 emulator.
`flutter analyze` reported no issues and `flutter test` ended with
`+70: All tests passed!`.

1. Opened **Library**, chose **Import from SoundCloud**, entered the permalink
   `mrsuicidesheep` and imported **1,647** public likes. The dialog reported the
   count and the list showed filled hearts.
2. Searched for `loveless` and favorited the first result from the tile heart.
   **Library > Favorites** then showed **1,648 SAVED**, with the local favorite
   first and the imported ones after it. This is the merge rule in practice.
3. Created the playlist **Gym**, added that track, pressed **Play all**, and the
   mini player started playing while the playlist screen showed the track. The
   history tab then showed **1 RECENT** with the play time.
4. Switched to Train while the track played. Workout, Routines, History and
   Progress were reachable, the mini player stayed above the tabs, and the media
   session kept playing.
5. Chose **Back up all data** from Settings. The share sheet received
   `altaria-backup-2026-11-24.json` (3.79 MB). Pulling the temporary file with
   `run-as` showed `format=altaria-backup`, `version=2`, a training payload with
   201 exercises and three workouts, and a library payload with 1,648 tracks,
   1,648 favorites, one playlist with one track and one history row.
6. Deleted the Gym playlist, cleared history, then used **Restore backup** and
   picked that file through the system document picker. The playlist and the
   history row came back, and Favorites still showed 1,648. Relaunching the app
   kept the library and the training rows in place.

The library screen and playlist screen are shown in `library.png` and
`playlist.png`.

## What was not run

- The Apple-signed IPA export was not run; it is skipped while the signing
  secrets are absent. The unsigned IPA was sideloaded and run on a physical
  iPhone, so the unsigned build and install path are covered.
- The iOS check did not repeat the full Android matrix above (offline fresh
  install, backup/import, denied permissions, lock-screen controls); Android
  remains the detailed feature log.
- A physical headset unplug was not tested; the becoming-noisy receiver remains
  registered from the original implementation.
- This build avoids exact-alarm permission. If Android kills the training
  process, the fallback rest notification is an inexact scheduled alert. While
  the process is alive, the app posts the rest alert when its own countdown ends.
- The music-library change was verified only on Android. The iOS build and
  sideload were not repeated for it.
- Private-likes import was not exercised; the client maps 401/403 to a readable
  error. A failed stream was not played on device to confirm the history hook
  stays silent, though the callback runs only after `_openStream` resolves.
- Version 1 backup passthrough is covered by unit tests; on device the picker
  restored a version 2 file.

## Deliberate cuts

Apple Watch, Wear OS, HealthKit, Health Connect, widgets, Live Activities and
cloud sync are not implemented. Offline/downloaded music and user-token login
remain out. Full JSON and CSV export through the system share sheet replace
cloud backup.
