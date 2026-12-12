'use strict';
/**
 * StoryForge — online neural TTS via the Google Translate TTS endpoint
 * (free, no key, natural-sounding voices — big upgrade over SAPI robots).
 * Falls back to offline SAPI automatically when the network is unavailable.
 */
const https = require('https');
const fs = require('fs');
const path = require('path');
const { TMP_DIR } = require('./constants');
const log = require('./logger');

// voice accents we can request (tl param)
const VOICES = [
  { id: 'en', name: 'English (US)', gender: 'Neutral', provider: 'google' },
  { id: 'en-GB', name: 'English (UK)', gender: 'Neutral', provider: 'google' },
  { id: 'en-AU', name: 'English (AU)', gender: 'Neutral', provider: 'google' }
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

/** Google TTS caps ~200 chars per request — split and concatenate MP3 chunks. */
function splitForTTS(text, max = 190) {
  const words = String(text).split(/\s+/);
  const parts = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max) { if (cur) parts.push(cur.trim()); cur = w; }
    else cur = cur ? cur + ' ' + w : w;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.length ? parts : [''];
}

function fetchChunk(text, tl, slow) {
  return new Promise((resolve, reject) => {
    const q = encodeURIComponent(text);
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${q}&tl=${tl}&client=tw-ob${slow ? '&ttsspeed=0.5' : ''}`;
    https.get(url, { headers: { 'User-Agent': UA, 'Referer': 'https://translate.google.com/' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('gtts status ' + res.statusCode)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

/** Neural-sounding synthesis → MP3 file. */
async function synthesize(text, opts = {}) {
  const outFile = opts.outFile;
  if (!outFile) throw new Error('gtts: outFile required');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tl = opts.voice || 'en';
  const parts = splitForTTS(text);
  const buffers = [];
  for (const part of parts) {
    const b = await fetchChunk(part, tl, opts.slow);
    buffers.push(b);
  }
  const audio = Buffer.concat(buffers);
  if (audio.length < 500) throw new Error('gtts: no audio returned');
  fs.writeFileSync(outFile, audio);
  return { file: outFile, bytes: audio.length, provider: 'google', voice: tl, text };
}

/** Duration of an MP3 (estimate from bitrate/size; 32kbps typical for gtts). */
function mp3DurationEstimate(file) {
  const size = fs.statSync(file).size;
  return size / (32 * 1000 / 8); // 32 kbps
}

module.exports = { synthesize, VOICES, mp3DurationEstimate, listVoices: async () => VOICES };
