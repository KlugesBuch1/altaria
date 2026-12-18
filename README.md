# altaria

Ad-free SoundCloud listening as an installable web app (PWA). No account.

- Search tracks, playlists and artists; browse the charts by genre.
- Open playlists and artist pages, queue tracks, seek, skip.
- Favorites, playlists and listening history, synced through your server.
- Import the public likes of any SoundCloud profile into favorites.
- Lock-screen and media-key controls (Media Session), installable as an app.

## Run

Needs Node 20 or newer, no dependencies.

```sh
npm start          # http://localhost:3000, PORT=8080 npm start to change
npm test
```

## Self-hosting

One Node process, no database, no build step. With Docker:

```sh
docker build -t altaria .
docker run -d --name altaria --restart unless-stopped -p 3000:3000 \
  -v altaria-data:/app/data -e ALTARIA_USERS=you:a-long-password altaria
```

Or without Docker: `PORT=3000 npm start` under systemd or pm2.

Phones only install the PWA over HTTPS (or on `localhost`). The simplest ways:

- **Tailscale:** `tailscale serve 3000` gives a private HTTPS address on your
  own devices, with no open ports.
- **Caddy with a domain:** `altaria.example.com { reverse_proxy localhost:3000 }`
  gets the certificate for you.

### Login

Set `ALTARIA_USERS` to turn on login, one `name:password` pair per person:

```sh
ALTARIA_USERS="alice:correct-horse,bob:battery-staple" npm start
```

Every `/api` route then needs a session, so nobody else can stream through
your server. Sessions last a year in an HttpOnly cookie signed with a key in
`data/secret`. Without `ALTARIA_USERS` there is no login and everyone shares
one library; only do that on a private network. The stream relay only forwards
to SoundCloud's own hosts either way.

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

## Data

Each user's library is one JSON file, `data/library-<name>.json` (set
`ALTARIA_DATA` to move the folder). Browsers keep a copy, so the app works
offline and pushes changes once it is back. When two devices change the
library at the same time, both versions are merged; a track deleted on one
device can come back in that case.

Library → Export downloads the library as JSON, and Import file merges one
back in without removing anything.
