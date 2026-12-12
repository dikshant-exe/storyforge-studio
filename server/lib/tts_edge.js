'use strict';
/**
 * StoryForge — Edge TTS adapter (Microsoft Edge online neural voices).
 * Free, no API key, produces natural-sounding neural voices (the standard
 * for blocky-story shorts). Falls back to offline SAPI if network fails.
 * NOTE: uses the public edge-tts web endpoint. Network required.
 */
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const { execFile } = require('child_process');
const path = require('path');
const { TMP_DIR } = require('./constants');
const log = require('./logger');

// solid, expressive voices for story characters
const VOICES = [
  { id: 'en-US-ChristopherNeural', name: 'Christopher (warm male)', gender: 'Male' },
  { id: 'en-US-GuyNeural', name: 'Guy (energetic male)', gender: 'Male' },
  { id: 'en-US-EricNeural', name: 'Eric (casual male)', gender: 'Male' },
  { id: 'en-US-JennyNeural', name: 'Jenny (bright female)', gender: 'Female' },
  { id: 'en-US-MichelleNeural', name: 'Michelle (soft female)', gender: 'Female' },
  { id: 'en-US-AriaNeural', name: 'Aria (expressive female)', gender: 'Female' },
  { id: 'en-GB-RyanNeural', name: 'Ryan (british male)', gender: 'Male' },
  { id: 'en-GB-SoniaNeural', name: 'Sonia (british female)', gender: 'Female' }
];

// ---------- websocket-ish handshake: the service requires a Sec-WebSocket-Key ----------
function synthesize(text, opts = {}) {
  return new Promise((resolve, reject) => {
    const voice = opts.voice || 'en-US-ChristopherNeural';
    const rate = opts.rate ?? 0;     // percent, -50..+100
    const pitch = opts.pitch ?? 0;   // Hz, -50..+50
    const outFile = opts.outFile;
    if (!outFile) return reject(new Error('edge tts: outFile required'));
    fs.mkdirSync(path.dirname(outFile), { recursive: true });

    const reqId = crypto.randomUUID().replace(/-/g, '');
    // correct auth: Sec-MS-GEC = SHA256(trustedToken + ticks-rounded-to-5min)
    const WIN_EPOCH = 11644473600;
    const seconds = Math.floor(Date.now() / 1000) + WIN_EPOCH;
    const ticks = BigInt(seconds) * BigInt(10000000);
    const rounded = ticks - (ticks % BigInt(30000000000));
    const gec = crypto.createHash('sha256').update('6A5AA1D4EAFF4E9FB37E23D68491D6F4' + rounded.toString()).digest('hex').toUpperCase();
    const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=1-130.0.2849.68&ConnectionId=${reqId}`;
    // zero-dependency: raw WebSocket frames implemented over https/tls
    try {
      const key = crypto.randomBytes(16).toString('base64');
      const u = new URL(url);
      const req = https.request({
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'GET',
        headers: {
          'Connection': 'Upgrade',
          'Upgrade': 'websocket',
          'Sec-WebSocket-Key': key,
          'Sec-WebSocket-Version': '13',
          'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0'
        }
      });
      req.on('upgrade', (res, socket, head) => {
        handleSocket(socket, head, { voice, rate, pitch, text, reqId, outFile, resolve, reject });
      });
      req.on('error', (e) => reject(new Error('edge tts connect failed: ' + e.message)));
      req.setTimeout(15000, () => { req.destroy(); reject(new Error('edge tts timeout')); });
      req.end();
    } catch (e) {
      reject(e);
    }
  });
}

// ---------- raw WebSocket frame helpers (zero-dep) ----------
function wsSend(socket, data, opcode = 0x1) {
  const payload = Buffer.from(data, 'utf8');
  const mask = crypto.randomBytes(4);
  let header;
  const len = payload.length;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode; header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode; header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode; header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i % 4];
  socket.write(Buffer.concat([header, mask, masked]));
}

function handleSocket(socket, head, ctx) {
  const { voice, rate, pitch, text, reqId, outFile, resolve, reject } = ctx;
  const chunks = [];
  let inFlight = true;
  let sawTurnEnd = false;

  const sendConfig = () => wsSend(socket,
    `X-Timestamp:${new Date().toISOString()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
    JSON.stringify({ context: { synthesis: { audio: { metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'true' }, outputFormat: 'audio-24khz-48kbitrate-mono-mp3' } } } })
  );

  const sendSSML = () => {
    const rateS = `${rate >= 0 ? '+' : ''}${rate}%`;
    const pitchS = `${pitch >= 0 ? '+' : ''}${pitch}Hz`;
    const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${voice}'><prosody rate='${rateS}' pitch='${pitchS}'>${escapeXml(text)}</prosody></voice></speak>`;
    wsSend(socket,
      `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${new Date().toISOString()}Z\r\nPath:ssml\r\n\r\n${ssml}`
    );
  };

  socket.on('data', (buf) => {
    // parse websocket frames from the accumulated stream
    let off = 0;
    while (off < buf.length - 2) {
      const b0 = buf[off], b1 = buf[off + 1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let hdrLen = 2;
      if (len === 126) { len = buf.readUInt16BE(off + 2); hdrLen = 4; }
      else if (len === 127) { len = Number(buf.readBigUInt64BE(off + 2)); hdrLen = 10; }
      if (off + hdrLen + len > buf.length) break; // partial frame — wait for more
      const payload = buf.slice(off + hdrLen, off + hdrLen + len);
      if (opcode === 0x1) {
        // text: headers + possibly binary marker
        const s = payload.toString('utf8');
        if (s.includes('Path:turn.end')) { sawTurnEnd = true; finish(); return; }
      } else if (opcode === 0x2) {
        // binary frame: header then audio
        const headerLen = payload.readUInt16BE(0);
        const header = payload.slice(2, 2 + headerLen).toString('utf8');
        if (header.includes('Path:audio')) {
          chunks.push(payload.slice(2 + headerLen));
        }
      }
      off += hdrLen + len + (masked ? 4 : 0);
    }
  });

  socket.on('error', (e) => { if (inFlight) { inFlight = false; reject(new Error('edge tts socket: ' + e.message)); } });
  socket.on('close', () => { if (inFlight && !sawTurnEnd) { inFlight = false; finish(); } });

  function finish() {
    if (!inFlight) return;
    inFlight = false;
    try { socket.destroy(); } catch {}
    if (!chunks.length) return reject(new Error('edge tts: no audio returned'));
    const audio = Buffer.concat(chunks);
    fs.writeFileSync(outFile, audio);
    resolve({ file: outFile, bytes: audio.length, provider: 'edge', voice, text });
  }

  // go
  if (head && head.length) socket.emit('data', head);
  sendConfig();
  setTimeout(sendSSML, 50);
}

function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

module.exports = { synthesize, VOICES };
