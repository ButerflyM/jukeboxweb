// server/server.js
// Jukebox Web server prepared for Railway deployment
const express = require('express');
const fetch = require('node-fetch');
const qs = require('querystring');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const cors = require('cors');
const helmet = require('helmet');
const basicAuth = require('basic-auth');

require('dotenv').config();

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI; // e.g. https://jukeboxweb.up.railway.app/callback
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || null;

if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI) {
  console.error('Missing environment variables. Check .env or Railway variables.');
  process.exit(1);
}

const app = express();
app.use(helmet());
app.use(express.json());
app.use(cors());
app.use(express.static(__dirname + '/../public'));

// Rate limit for public endpoints
const publicLimiter = rateLimit({
  windowMs: 15 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
});

// tokens persistence (tokens.json is fallback; prefer SPOTIFY_REFRESH_TOKEN env)
const TOKENS_FILE = __dirname + '/tokens.json';
function loadTokens() {
  try {
    const raw = fs.readFileSync(TOKENS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
}
function saveTokens(obj) {
  try { fs.writeFileSync(TOKENS_FILE, JSON.stringify(obj, null, 2)); } catch(e){/* ignore */ }
}

let tokens = loadTokens();
// If refresh token is provided via env (Railway), prefer it
if (process.env.SPOTIFY_REFRESH_TOKEN) {
  tokens.refresh_token = process.env.SPOTIFY_REFRESH_TOKEN;
}

let cachedAccessToken = null;
let accessTokenExpiry = 0;

// 1) /login -> redirect to Spotify auth
app.get('/login', (req, res) => {
  const scope = 'user-modify-playback-state user-read-playback-state';
  const url = 'https://accounts.spotify.com/authorize?' + qs.stringify({
    response_type: 'code',
    client_id: CLIENT_ID,
    scope,
    redirect_uri: REDIRECT_URI,
    show_dialog: true
  });
  res.redirect(url);
});

// 2) /callback -> exchange code for tokens and save refresh_token temporarily
app.get('/callback', async (req, res) => {
  const code = req.query.code || null;
  if (!code) return res.status(400).send('Missing code');
  try {
    const tokenResp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + Buffer.from(CLIENT_ID + ':' + CLIENT_SECRET).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: qs.stringify({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI })
    });
    const tok = await tokenResp.json();
    if (tok.error) return res.status(400).json(tok);

    tokens.refresh_token = tok.refresh_token;
    tokens.access_token = tok.access_token;
    tokens.scope = tok.scope;
    tokens.expires_in = tok.expires_in;
    tokens.issued_at = Math.floor(Date.now() / 1000);
    saveTokens(tokens);

    // cache
    cachedAccessToken = tok.access_token;
    accessTokenExpiry = Math.floor(Date.now() / 1000) + tok.expires_in;

    res.send(`<h2>Authorization completed ✅</h2>
      <p>The server received and stored the refresh token temporarily. <strong>Next step:</strong> copy the refresh token to Railway as SPOTIFY_REFRESH_TOKEN and then redeploy.</p>
      <pre style="background:#eee;padding:8px;border-radius:6px;">Refresh token saved on server (temporary).</pre>
      <p>If you set ADMIN_KEY as an env var, you can visit <code>/admin/tokens</code> to copy the refresh token.</p>
      <p>Close this window when done.</p>`);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error exchanging token');
  }
});

// Helper: get access token (refresh if needed)
async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && now < accessTokenExpiry - 30) return cachedAccessToken;
  if (!tokens.refresh_token) throw new Error('No refresh token stored. Authorize via /login');

  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from(CLIENT_ID + ':' + CLIENT_SECRET).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: qs.stringify({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token })
  });
  const data = await resp.json();
  if (data.error) throw new Error(JSON.stringify(data));
  cachedAccessToken = data.access_token;
  accessTokenExpiry = Math.floor(Date.now() / 1000) + (data.expires_in || 3600);
  tokens.access_token = data.access_token;
  tokens.expires_in = data.expires_in;
  tokens.issued_at = Math.floor(Date.now() / 1000);
  saveTokens(tokens);
  return cachedAccessToken;
}

// Simple internal queue to serialize requests to Spotify
let processing = false;
let requestQueue = [];
async function enqueueRequest(fn) {
  return new Promise((resolve, reject) => {
    requestQueue.push({ fn, resolve, reject });
    processQueue();
  });
}
async function processQueue() {
  if (processing) return;
  if (requestQueue.length === 0) return;
  processing = true;
  const item = requestQueue.shift();
  try {
    const result = await item.fn();
    item.resolve(result);
  } catch (e) {
    item.reject(e);
  } finally {
    processing = false;
    setTimeout(processQueue, 120);
  }
}

// 3) /search -> proxy to Spotify Search API
app.get('/search', publicLimiter, async (req, res) => {
  const q = req.query.q || '';
  if (!q) return res.status(400).json({ error: 'q required' });
  try {
    const token = await getAccessToken();
    const r = await fetch('https://api.spotify.com/v1/search?' + qs.stringify({ q, type: 'track', limit: 12 }), {
      headers: { Authorization: 'Bearer ' + token }
    });
    const j = await r.json();
    res.json(j);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'search failed', detail: String(e) });
  }
});

// 4) /add-to-queue -> add a track URI to host's queue
app.post('/add-to-queue', publicLimiter, async (req, res) => {
  const { uri, device_id } = req.body || {};
  if (!uri) return res.status(400).json({ error: 'uri required' });

  try {
    const result = await enqueueRequest(async () => {
      const token = await getAccessToken();
      const params = { uri };
      if (device_id) params.device_id = device_id;
      const url = 'https://api.spotify.com/v1/me/player/queue?' + qs.stringify(params);
      const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      if (r.status === 204 || r.status === 200) return { ok: true };
      const text = await r.text();
      throw new Error(`Spotify API error ${r.status}: ${text}`);
    });
    res.json(result);
  } catch (e) {
    console.error('add-to-queue error', e);
    res.status(500).json({ error: 'add-to-queue failed', detail: String(e) });
  }
});

// Admin endpoint to read tokens (protected by ADMIN_KEY)
app.get('/admin/tokens', (req, res) => {
  if (!ADMIN_KEY) return res.status(403).send('Admin disabled');
  const user = basicAuth(req);
  if (!user || user.pass !== ADMIN_KEY) return res.status(401).send('Unauthorized');
  res.json({ tokens });
});

app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));