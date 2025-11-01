# Jukebox Web — Ready for Railway (FREE)

This project is prepared to deploy on Railway with a free URL:
`https://jukeboxweb.up.railway.app/` (replace with the actual Railway URL created for your project).

## What this repo contains
- `server/` — Node.js + Express backend that handles Spotify OAuth (Authorization Code Flow), refresh tokens, search and `add-to-queue`.
- `public/` — Simple frontend (search + add) in English.
- `.env.example` — example environment variables.

## Quick deploy steps (Railway)
1. Create a new project on https://railway.app and deploy this repository (upload the ZIP or connect GitHub).
2. In Railway project variables, add:
   - `SPOTIFY_CLIENT_ID` = <your client id>
   - `SPOTIFY_CLIENT_SECRET` = <your client secret>
   - `SPOTIFY_REDIRECT_URI` = https://jukeboxweb.up.railway.app/callback
   - `PORT` = 3000
   - `ADMIN_KEY` = <optional admin password>

3. Deploy. Railway will give you a project URL (replace `jukeboxweb.up.railway.app` with your real URL).

## Authorize your Spotify host (one-time)
1. Visit: `https://<your-railway-url>/login`
2. Log in with the Spotify account that will be the **host** (must be Premium) and accept scopes.
3. After callback completes, the server temporarily stores the `refresh_token`.

## Make authorization permanent (IMPORTANT)
Railway's filesystem is ephemeral. To keep authorization permanent:
1. Visit (in browser) `https://<your-railway-url>/admin/tokens`
   - HTTP Basic Auth is required: use password = `ADMIN_KEY` (username can be empty).
2. Copy the `refresh_token` value shown.
3. In Railway project variables, create:
   - `SPOTIFY_REFRESH_TOKEN` = <the refresh token you copied>
4. Redeploy / restart the service.

Now the server will use the `SPOTIFY_REFRESH_TOKEN` from environment variables and will keep renewing access tokens automatically.

## Generate a permanent QR
- Use the Railway project URL (e.g. `https://jukeboxweb.up.railway.app/`) and create a QR via any generator.

## Run locally (optional)
```bash
cd server
npm install
npm run dev
# then open http://localhost:3000/login to authorize locally
```

## Important notes
- The host account **must be Spotify Premium**.
- The host must have an active device selected (playing on the speaker).
- The Spotify API does not guarantee strict ordering under heavy concurrency; the server includes a simple internal queue to reduce disorder.
- Keep `SPOTIFY_CLIENT_SECRET` and `SPOTIFY_REFRESH_TOKEN` private (Railway environment variables are fine).

If you want, I can now:
- create the ZIP and give you a download link (I already did),
- or deploy it to Railway *for you* step-by-step while you watch.