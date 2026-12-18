# altaria

Ad-free SoundCloud listening as an installable web app (PWA). No account.

- Search tracks, playlists and artists; browse the charts by genre.
- Open playlists and artist pages, queue tracks, seek, skip.
- Favorites, local playlists and listening history, stored in your browser.
- Import the public likes of any SoundCloud profile into favorites.
- Lock-screen and media-key controls (Media Session), installable as an app.

## Run

Needs Node 20 or newer, no dependencies.

```sh
npm start          # http://localhost:3000, PORT=8080 npm start to change
npm test
```

## Why there is a server

SoundCloud's `api-v2` does not allow calls from other websites, and the client
id has to be read from soundcloud.com's own scripts. `server.js` does both and serves
the app:

- `/api/v2/*` forwards a GET to api-v2 with the client id added. A 401
  rediscovers the id once and retries.
- `/api/stream/:id` picks the best stream (full before preview, progressive,
  then AAC HLS) and resolves it just before playback.
- `/api/hls` and `/api/media` relay HLS playlists and segments, only from
  SoundCloud's own CDN hosts.

To use it on a phone, host it somewhere with HTTPS (any Node host works); a
service worker and install prompt need HTTPS outside `localhost`.

## Data

The library lives in `localStorage` in each browser. There is no sync and no
backup file yet; clearing site data clears the library.
