# Blog Music API

Single public Node backend for the floating player. It replaces the local two-process flow:

```text
NeteaseCloudMusicApi + float-player/netease-proxy
```

with one deployable HTTP service:

```text
music-api
```

## Endpoints

```text
GET /api/netease/status
GET /api/netease/record?url=https%3A%2F%2Fmusic.163.com%2Falbum%3Fid%3D1563409
GET /api/netease/preview?id=16967718
GET /api/netease/login/qr
GET /api/netease/login/check?key=...
GET /api/netease/logout
GET /api/netease/playlist?id=3778678&limit=30&level=exhigh
GET /api/netease/song?url=https%3A%2F%2Fmusic.163.com%2Fsong%3Fid%3D...
```

The Perception editor uses `record` to resolve shared album or song links and
retrieve track metadata and one 720px cover. It publishes the cover through the
blog media library. The `preview` stream accepts only IDs from the public
Perception collection, checks anonymous availability and forwards byte ranges
without exposing upstream addresses or sending login cookies. The list of
published IDs is refreshed on demand every two minutes.

The playlist endpoint is public for visitors. QR login, QR polling, and logout
require `Authorization: Bearer <PLAYER_ADMIN_TOKEN>`.
The song endpoint accepts NetEase single-track links from `music.163.com`,
`www.music.163.com`, and `y.music.163.com`: `/song?id=…`, `/#/song?id=…`,
`/m/song?id=…`, `/song/…`, and song embeds (`/outchain/player?type=2&id=…`).
It also accepts `163cn.tv` and `www.163cn.tv` share links. It returns public
song metadata without an account and does not resolve an audio URL, so card
rendering does not depend on playback availability. It remains available if
the account adapter fails to initialize.
The response embeds the server-fetched cover in `track.cover` (an image data URL).
If a preview image cannot be fetched, the field is empty and the song
details are still available.

## Local Run

```powershell
cd C:\Users\27418\Documents\blog\music-api
npm install
npm start
```

Then set the admin player proxy URL to:

```text
http://127.0.0.1:4188
```

## Deploy

Recommended service shape:

```text
Build command: npm ci && npm run check
Start command: npm start
Root directory: music-api
```

Required runtime:

```text
Node.js >= 22
```

Useful environment variables:

```text
PORT=4188
HOST=0.0.0.0
CORS_ORIGIN=https://l3via.cc.cd,https://www.l3via.cc.cd,https://levia808.github.io,https://blog-go3.pages.dev
PLAYER_ADMIN_TOKEN=replace-with-a-long-random-secret
XEAPI_PUBLIC_KEY_JSON=secret-json-generated-by-the-api
NETEASE_COOKIE=optional prefilled MUSIC_U cookie
NETEASE_COOKIE_FILE=/data/.netease-session.json
```

If your platform does not provide persistent disk, QR login still works until the service restarts. For durable login across restarts, use a persistent disk path for `NETEASE_COOKIE_FILE` or set `NETEASE_COOKIE` as an environment variable.

After deployment, set the admin player proxy URL to your public HTTPS service URL, for example:

```text
https://your-music-api.onrender.com
```

## Film search for the static admin

Set only JOURNAL_TMDB_TOKEN on the existing Node service for this mode. Keep
JOURNAL_ENABLED unset. The install step installs the pinned journal dependencies.
Keep the full checkout accessible to Node for the shared catalog validator and
public Supabase project settings. The Pages adapter handles only selected
/api/journal/import* and /api/journal/poster* requests from the allowed blog
origins after an active superadmin check. It cannot publish, change credentials
or run paid models. Each tab uses a temporary private directory, cleared after
20 minutes of inactivity or lost on a free instance restart. Confirmed films and
reviewed WebP files are saved by the existing GitHub editor with a version check.
Removing the TMDB environment variable and restarting disables the adapter
without disabling manual editing or the music routes.
