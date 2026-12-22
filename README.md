# altaria

Ad-free SoundCloud listening as a self-hostable, installable web app (PWA). No SoundCloud account needed.

- Search tracks, playlists and artists, with suggestions and recent searches.
- Paste any SoundCloud link (including `on.soundcloud.com` short links), or share one to the installed app, and it opens or plays.
- Artist pages with tracks, playlists, albums and reposts.
- A queue with play next, add to queue, drag to reorder, shuffle and repeat. It survives reloads, and autoplays related tracks when it runs out.
- A full-screen now playing view, a sleep timer and optional volume levelling.
- Sound styles: nightcore, sped up, slowed, slowed + reverb, daycore, distorted, low quality, or a custom speed with or without keeping the pitch.
- Seven themes: a raw black-and-white default, five dark ones and a light one.
- Download a song the way it sounds: untouched, or as a WAV with the current sound style applied (up to 20 minutes long).
- A Similar tab with songs like the one playing, also in every track's menu.
- Favorites, playlists, history and recent searches, synced through your server with an optional login. Export and import as JSON.
- Import a SoundCloud profile's public likes, playlists, albums and liked playlists.

## Run

Needs Node 20 or newer, no dependencies.

```sh
npm start          # http://localhost:3000, PORT=8080 npm start to change
npm test
```

## Self-hosting

Replace `you:a-long-password` with your own login (see [Login](#login)).

I also suggest using my tool [Hafen](https://github.com/KlugesBuch1/hafen) for every self-hosted service.

### [Hafen](https://github.com/KlugesBuch1/hafen)

Windows only. Set up Hafen and what it needs first, see [its README](https://github.com/KlugesBuch1/hafen#readme). Then get altaria and save your login, in PowerShell:

```powershell
git clone https://github.com/KlugesBuch1/altaria.git; cd altaria
Set-Content .env "ALTARIA_USERS='you:a-long-password'"
```

In Hafen:

1. Click "Add app", choose the `altaria` folder with "Browse" and enter `altaria` as the name.
2. Click "Auto" to fill in free ports. To use altaria without Tailscale on your phone, the HTTPS port has to be 443, 8443 or 10000. Then click "Add".
3. Click "Start". The first start takes a moment, because it builds the image.
4. Turn on "HTTPS" and open that address on your phone to install altaria. The phone needs Tailscale for this, unless you also turn on "Public". That opens altaria to the whole internet, so use a strong password. Funnel has to be allowed in your tailnet.

To update automatically, click "Update". To change logins later, edit `ALTARIA_USERS` under "Credentials". Your library stays in the `altaria-data` volume, even if you remove altaria from Hafen. If altaria already runs with `docker run`, remove that container first with `docker rm -f altaria`; your library stays.

### Docker (Linux)

```sh
git clone https://github.com/KlugesBuch1/altaria.git && cd altaria
docker build -t altaria .
docker run -d --name altaria --restart unless-stopped -p 3000:3000 \
  -v altaria-data:/app/data -e ALTARIA_USERS=you:a-long-password altaria
```

It runs on <http://localhost:3000> and starts again after a reboot. To update: `git pull`, then run the `docker build` and `docker run` lines again after `docker rm -f altaria`. Your library stays in the `altaria-data` volume.

### Docker (Windows)

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Git (`winget install Docker.DockerDesktop Git.Git`), start Docker Desktop, then in PowerShell:

```powershell
git clone https://github.com/KlugesBuch1/altaria.git; cd altaria
docker build -t altaria .
docker run -d --name altaria --restart unless-stopped -p 3000:3000 `
  -v altaria-data:/app/data -e ALTARIA_USERS=you:a-long-password altaria
```

It runs on <http://localhost:3000>. To have it start after a reboot, turn on "Start Docker Desktop when you sign in" in Docker Desktop's settings. Updating works the same as on Linux.

### Docker Compose

Instead of the `docker build` and `docker run` lines above, on either system, put your login in a file named `.env` next to `compose.yaml`:

```sh
ALTARIA_USERS='you:a-long-password'
```

Then run `docker compose up -d --build`. To update: `git pull` and run it again. It uses the same `altaria-data` volume, so when switching from `docker run`, remove the old container first with `docker rm -f altaria`; your library stays.

### HTTPS

Phones only install the PWA over HTTPS (or on `localhost`). The simplest ways, on either system:

- **Tailscale:** `tailscale serve 3000` gives a private HTTPS address on your own devices, with no open ports.
- **Caddy with a domain:** `altaria.example.com { reverse_proxy localhost:3000 }` gets the certificate for you.

### Login

Set `ALTARIA_USERS` to turn on login, one `name:password` pair per person:

```sh
ALTARIA_USERS="alice:correct-horse,bob:battery-staple" npm start
```

Every `/api` route then needs a session, so nobody else can stream through your server. Sessions last a year in an HttpOnly cookie signed with a key in `data/secret`. Without `ALTARIA_USERS` there is no login and everyone shares one library; only do that on a private network. The stream relay only forwards to SoundCloud's own hosts either way.

## Why there is a server

SoundCloud's `api-v2` does not allow calls from other websites, and the client id has to be read from soundcloud.com's own scripts. `server.js` does both and serves the app:

- `/api/v2/*` forwards a GET to api-v2 with the client id added. A 401 rediscovers the id once and retries.
- `/api/stream/:id` picks the best stream (full before preview, progressive, then AAC HLS) and resolves it just before playback.
- `/api/hls` and `/api/media` relay HLS playlists and segments, only from SoundCloud's own CDN hosts. With volume levelling on, direct streams go through `/api/media` too, because browsers silence cross-origin audio in Web Audio.
- `/api/song` joins an HLS stream into one `.m4a` when reverb, distortion, low quality or levelling is on, because Safari (and every iPhone browser) skips Web Audio for HLS. Downloads use it too. Songs over an hour play without effects there.
- `/api/resolve` turns a SoundCloud link into a track, playlist or profile, following `on.soundcloud.com` short links. Only SoundCloud hosts are accepted.
- `/api/library`, `/api/login` and `/api/session` store each user's library.

Share to altaria works where the browser supports Web Share Target (Chrome and Edge on Android, once installed). iOS Safari does not, so paste the link instead.

Volume levelling is off by default: iOS can stop Web Audio when the screen locks, which would stop playback.

## Data

Each user's library is one JSON file, `data/library-<name>.json` (set `ALTARIA_DATA` to move the folder). Browsers keep a copy, so the app works offline and pushes changes once it is back. When two devices change the library at the same time, both versions are merged; a track deleted on one device can come back in that case.

Library → Export downloads the library as JSON, and Import file merges one back in without removing anything.
