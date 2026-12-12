'use strict';
/**
 * StoryForge — unified TTS voice provider:
 *   1. Google neural voice (online, free, no key) — primary
 *   2. Windows SAPI (offline) — automatic fallback
 * Produces WAV files (converts MP3→WAV via FFmpeg) so the mixer can read them.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const google = require('./tts_google');
const sapi = require('./tts_sapi');
const { FFMPEG_PATH, TMP_DIR } = require('./constants');
const log = require('./logger');

async function listVoices() {
  const g = google.VOICES.map(v => ({ ...v, note: 'neural (online, free)' }));
  const s = await sapi.listVoices();
  return [...g, ...s.map(v => ({ ...v, note: 'offline fallback' }))];
}

/** mp3 → wav (22050 mono 16-bit) via ffmpeg */
function mp3ToWav(mp3File, wavFile) {
  return new Promise((resolve, reject) => {
    execFile(FFMPEG_PATH, ['-y', '-i', mp3File, '-ar', '22050', '-ac', '1', '-sample_fmt', 's16', wavFile], { timeout: 60000 }, (err) => {
      if (err) return reject(err);
      resolve(wavFile);
    });
  });
}

/**
 * synthesize(text, { voice, outFile }) → { file (wav), durationSec, provider }
 * Google neural first; SAPI fallback if offline.
 */
async function synthesize(text, opts = {}) {
  const outFile = opts.outFile; // .wav target
  if (!outFile) throw new Error('tts: outFile required');
  const mp3File = outFile.replace(/\.wav$/, '.mp3');

  try {
    await google.synthesize(text, { voice: opts.googleVoice || 'en', slow: opts.slow, outFile: mp3File });
    if (!fs.existsSync(mp3File) || fs.statSync(mp3File).size < 500) {
      throw new Error('google tts produced no file');
    }
    await mp3ToWav(mp3File, outFile);
    const dur = wavDurationQuick(outFile);
    log.info('tts', `google neural voice → ${path.basename(outFile)} (${dur.toFixed(1)}s)`);
    return { file: outFile, durationSec: dur, provider: 'google', voice: opts.googleVoice || 'en', text };
  } catch (e) {
    log.warn('tts', `google tts unavailable (${e.message}) — falling back to SAPI`);
    const r = await sapi.synthesize(text, { voice: opts.sapiVoice || 'Microsoft David Desktop', rate: opts.rate || 0, outFile });
    return { ...r, provider: 'sapi' };
  }
}

function wavDurationQuick(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const hdr = Buffer.alloc(64);
    fs.readSync(fd, hdr, 0, 64, 0);
    let off = 12, byteRate = 22050, dataSize = 0;
    while (off < hdr.length - 8) {
      const id = hdr.toString('ascii', off, off + 4);
      const size = hdr.readUInt32LE(off + 4);
      if (id === 'fmt ') byteRate = hdr.readUInt32LE(off + 16) || 22050;
      else if (id === 'data') { dataSize = size; break; }
      off += 8 + size;
    }
    if (!dataSize) dataSize = fs.statSync(file).size - off - 8;
    return Math.max(0.2, dataSize / (byteRate || 22050));
  } finally { fs.closeSync(fd); }
}

module.exports = { synthesize, listVoices };
