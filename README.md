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

## Self-hosting

One Node process, no database, no build step. With Docker:

```sh
docker build -t altaria .
docker run -d --name altaria --restart unless-stopped -p 3000:3000 altaria
```

Or without Docker: `PORT=3000 npm start` under systemd or pm2.

Phones only install the PWA over HTTPS (or on `localhost`). The simplest ways:

- **Tailscale:** `tailscale serve 3000` gives a private HTTPS address on your
  own devices, with no open ports.
- **Caddy with a domain:** `altaria.example.com { reverse_proxy localhost:3000 }`
  gets the certificate for you.

There is no login. Anyone who can reach the URL can stream through your server,
so keep it private (LAN, Tailscale) or add basic auth in the reverse proxy.
The stream relay only forwards to SoundCloud's own hosts.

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

The library lives in `localStorage` in each browser. There is no sync and no
backup file yet; clearing site data clears the library.
