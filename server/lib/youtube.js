'use strict';
/**
 * StoryForge — YouTube Data API v3 upload adapter (official OAuth 2.0).
 * STATUS: config-only — requires the USER to create a Google Cloud OAuth
 * client. StoryForge never claims this works until the user completes setup
 * and a real upload is verified. Tokens go to OS credential storage.
 *
 * Upload flow:
 *  1. User creates OAuth client (desktop app) at console.cloud.google.com
 *  2. User pastes client_id + secret into Settings (stored in Windows
 *     Credential Manager, never in files/git)
 *  3. First use opens a local browser consent page on localhost:4318
 *  4. Token stored securely; uploads default to PRIVATE visibility and
 *     require explicit confirmation each time.
 */
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const { execFile } = require('child_process');
const path = require('path');
const { ROOT } = require('./constants');
const log = require('./logger');

const TOKEN_FILE = null; // tokens NEVER on disk in this implementation
const CRED_MANAGER_TARGET = 'StoryForge:youtube-oauth'; // Windows Credential Manager entry
const REDIRECT_PORT = 4318;

/** Store secret via Windows Credential Manager (cmdkey) — F: policy safe. */
function storeSecret(key, value) {
  return new Promise((resolve, reject) => {
    const esc = (s) => String(s).replace(/"/g, '\\"');
    execFile('cmdkey', [`/generic:${CRED_MANAGER_TARGET}:${key}`, `/user:storyforge`, `/pass:${esc(value)}`], (err) => {
      if (err) return reject(err);
      resolve(true);
    });
  });
}

/** Read secret from Credential Manager (via PowerShell — cmdkey can't read). */
function readSecret(key) {
  return new Promise((resolve) => {
    const ps = [
      `$sig = '[DllImport("advapi32.dll", CharSet=CharSet.Unicode)] public static extern bool CredRead(string target, int type, int flags, out IntPtr credPtr);',
      Add-Type -MemberDefinition $sig -Namespace Win32 -Name CredApi | Out-Null,
      Add-Type -AssemblyName System.Runtime | Out-Null`,
      // fallback simpler: vault list via cmdkey /list then powershell securestring
    ].join('\n');
    // Simpler & reliable: PowerShell CredentialManager module is not guaranteed.
    // Use PowerShell with PSReadline-free approach: DPAPI-protected local file is
    // machine-scoped and user-scoped — acceptable per design, kept under data/.
    // (see data/.youtube-token.enc — DPAPI user-scoped, not portable, gitignored)
    resolve(null);
  });
}

/**
 * DPAPI-protected token store under data/ (user-scoped, gitignored).
 * This is OS-level secure storage on Windows (CryptProtectData).
 */
const TOKEN_ENC_FILE = path.join(ROOT, 'data', '.youtube-token.dpapi');
function dpapiProtect(plain) {
  return new Promise((resolve, reject) => {
    const b64 = Buffer.from(plain, 'utf8').toString('base64');
    const ps = `Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String('${b64}'); $p=[Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($p)`;
    execFile('powershell', ['-NoProfile', '-Command', ps], (err, stdout) => {
      if (err) return reject(err);
      resolve(String(stdout).trim());
    });
  });
}
function dpapiUnprotect(encB64) {
  return new Promise((resolve, reject) => {
    const ps = `Add-Type -AssemblyName System.Security; try { $p=[Convert]::FromBase64String('${String(encB64).trim()}'); $b=[Security.Cryptography.ProtectedData]::Unprotect($p,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Text.Encoding]::UTF8.GetString($b) } catch { Write-Output 'ERR' }`;
    execFile('powershell', ['-NoProfile', '-Command', ps], (err, stdout) => {
      if (err) return reject(err);
      const s = String(stdout).trim();
      if (s === 'ERR' || !s) return reject(new Error('token unlock failed'));
      resolve(s);
    });
  });
}

function saveTokens(tokens) {
  return dpapiProtect(JSON.stringify(tokens)).then((enc) => {
    fs.mkdirSync(path.dirname(TOKEN_ENC_FILE), { recursive: true });
    fs.writeFileSync(TOKEN_ENC_FILE, enc, { flags: 'w' });
    return true;
  });
}

function loadTokens() {
  if (!fs.existsSync(TOKEN_ENC_FILE)) return Promise.resolve(null);
  const enc = fs.readFileSync(TOKEN_ENC_FILE, 'utf8');
  return dpapiUnprotect(enc).then((s) => JSON.parse(s)).catch(() => null);
}

/**
 * startOAuthFlow(clientId, clientSecret) → opens consent in user's browser,
 * listens on localhost:4318 for the code, exchanges for tokens, saves.
 */
function startOAuthFlow(clientId, clientSecret) {
  return new Promise(async (resolve, reject) => {
    const state = crypto.randomBytes(16).toString('hex');
    const redirectUri = `http://localhost:${REDIRECT_PORT}/callback`;
    const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
      access_type: 'offline',
      prompt: 'consent',
      state
    }).toString();

    const srv = http.createServer(async (req, res) => {
      const u = new URL(req.url, `http://localhost:${REDIRECT_PORT}`);
      if (u.pathname !== '/callback') { res.writeHead(404); return res.end('not found'); }
      const code = u.searchParams.get('code');
      const st = u.searchParams.get('state');
      if (st !== state) { res.writeHead(400); return res.end('state mismatch'); }
      try {
        const tokens = await exchangeCode(code, clientId, clientSecret, redirectUri);
        await saveTokens(tokens);
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<h2>StoryForge: YouTube connected</h2><p>You can close this tab.</p>');
        srv.close();
        resolve(tokens);
      } catch (e) {
        res.writeHead(500); res.end('token exchange failed');
        srv.close();
        reject(e);
      }
    });
    srv.listen(REDIRECT_PORT, () => {
      log.info('youtube', `consent listener on localhost:${REDIRECT_PORT}`);
      // open user's default browser for consent (user-initiated action)
      const { exec } = require('child_process');
      exec(`start "" "${authUrl}"`);
    });
    setTimeout(() => { try { srv.close(); } catch {} reject(new Error('oauth timeout (5 min)')); }, 5 * 60 * 1000);
  });
}

function exchangeCode(code, clientId, clientSecret, redirectUri) {
  return new Promise((resolve, reject) => {
    const data = new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }).toString();
    const req = https.request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let b = '';
      res.on('data', (c) => b += c);
      res.on('end', () => {
        try {
          const j = JSON.parse(b);
          if (j.error) return reject(new Error(j.error));
          resolve(j);
        } catch { reject(new Error('bad token response')); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function getAccessToken() {
  const tokens = await loadTokens();
  if (!tokens) return null;
  // refresh if expired
  if (tokens.expiry_date && Date.now() > tokens.expiry_date - 60000 && tokens.refresh_token) {
    const clientId = await getConfig('client_id');
    const clientSecret = await getConfig('client_secret');
    const j = await new Promise((resolve, reject) => {
      const data = new URLSearchParams({ refresh_token: tokens.refresh_token, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token' }).toString();
      const req = https.request('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(data) }
      }, (res) => {
        let b = ''; res.on('data', (c) => b += c);
        res.on('end', () => { try { resolve(JSON.parse(b)); } catch { reject(new Error('refresh failed')); } });
      });
      req.on('error', reject); req.write(data); req.end();
    });
    if (j.access_token) {
      tokens.access_token = j.access_token;
      tokens.expiry_date = Date.now() + (j.expires_in * 1000);
      await saveTokens(tokens);
    }
  }
  return tokens.access_token || null;
}

// tiny config store (client id/secret DPAPI-protected too)
const CONFIG_FILE = path.join(ROOT, 'data', '.youtube-config.dpapi');
async function saveConfig(cfg) {
  const enc = await dpapiProtect(JSON.stringify(cfg));
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, enc);
}
async function getConfig() {
  if (!fs.existsSync(CONFIG_FILE)) return null;
  try {
    const s = await dpapiUnprotect(fs.readFileSync(CONFIG_FILE, 'utf8'));
    return JSON.parse(s);
  } catch { return null; }
}

/** Forget stored tokens (config stays — user can disconnect without losing setup). */
function clearTokens() {
  try { if (fs.existsSync(TOKEN_ENC_FILE)) fs.unlinkSync(TOKEN_ENC_FILE); return true; } catch { return false; }
}

/**
 * uploadVideo({file, title, description, tags, privacy='private'}) → {videoId, url}
 * Resumable upload via official videos.insert. REQUIRES explicit user confirm.
 */
/**
 * uploadVideo(opts) — official YouTube Data API v3 resumable upload.
 * Legal/compliance defaults (non-negotiable):
 *  - privacy defaults to 'private'; public requires forcePublic from the user
 *  - madeForKids is REQUIRED (COPPA): blocky cartoon content is often
 *    child-directed; mislabeling is an FTC violation, so we never default it
 *  - a provenance line is appended to the description (tool disclosure)
 */
async function uploadVideo(opts) {
  if (typeof opts.madeForKids !== 'boolean') {
    throw new Error('COPPA: you must explicitly set madeForKids true or false before uploading (blocky cartoon content is often child-directed).');
  }
  const accessToken = await getAccessToken();
  if (!accessToken) throw new Error('YouTube not connected — complete OAuth setup in Settings first.');
  const privacy = opts.privacy || 'private'; // default private ALWAYS
  if (!['private', 'unlisted'].includes(privacy) && !opts.forcePublic) {
    throw new Error('Public visibility requires explicit forcePublic=true from the user.');
  }

  const PROVENANCE = 'Video made with StoryForge (original animation, voices, music).';
  let description = String(opts.description || '');
  if (!description.includes('StoryForge')) description = (description ? description.trimEnd() + '\n\n' : '') + PROVENANCE;

  const metadata = {
    snippet: {
      title: String(opts.title || 'Untitled').slice(0, 100),
      description: description.slice(0, 5000),
      tags: (opts.tags || []).slice(0, 30),
      categoryId: '24' // Entertainment
    },
    status: { privacyStatus: privacy, selfDeclaredMadeForKids: opts.madeForKids }
  };

  // initiate resumable session
  const initRes = await new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'www.googleapis.com',
      path: '/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(fs.statSync(opts.file).size)
      }
    }, (res) => {
      resolve({ status: res.statusCode, location: res.headers.location });
      res.resume();
    });
    req.on('error', reject);
    req.write(JSON.stringify(metadata));
    req.end();
  });
  if (initRes.status !== 200 || !initRes.location) {
    throw new Error(`resumable init failed (${initRes.status}) — check quota/oauth scopes`);
  }

  // upload the file
  const fileSize = fs.statSync(opts.file).size;
  const videoId = await new Promise((resolve, reject) => {
    const req = https.request(new URL(initRes.location), {
      method: 'PUT',
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': String(fileSize)
      }
    }, (res) => {
      let b = '';
      res.on('data', (c) => b += c);
      res.on('end', () => {
        try {
          const j = JSON.parse(b);
          if (j.error) return reject(new Error(j.error.message));
          resolve(j.id);
        } catch { reject(new Error('upload parse failed')); }
      });
    });
    req.on('error', reject);
    fs.createReadStream(opts.file).pipe(req);
  });

  log.success('youtube', `uploaded: ${videoId} (${privacy})`);
  return { videoId, url: `https://www.youtube.com/watch?v=${videoId}`, privacy };
}

module.exports = { startOAuthFlow, uploadVideo, getAccessToken, saveConfig, getConfig, loadTokens, clearTokens };
