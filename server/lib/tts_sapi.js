'use strict';
/**
 * StoryForge — offline TTS via Windows SAPI (System.Speech) through PowerShell.
 * Voices: whatever is installed (David/Zira verified on this machine).
 * Falls back to silence + warning if SAPI unavailable (non-Windows).
 * Each line rendered to WAV (16-bit PCM) at 22050 Hz mono.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { TMP_DIR } = require('./constants');
const log = require('./logger');

function listVoices() {
  return new Promise((resolve) => {
    const ps = [
      "Add-Type -AssemblyName System.Speech",
      "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
      "$s.GetInstalledVoices() | ForEach-Object { Write-Output ($_.VoiceInfo.Name + '~~' + $_.VoiceInfo.Gender + '~~' + $_.VoiceInfo.Culture) }"
    ].join('\n');
    const script = path.join(TMP_DIR, 'sf-voices.ps1');
    try { fs.mkdirSync(TMP_DIR, { recursive: true }); fs.writeFileSync(script, ps, 'utf8'); } catch { return resolve([]); }
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { timeout: 20000 }, (err, stdout) => {
      if (err) { log.warn('tts', 'SAPI voice list failed: ' + err.message); return resolve([]); }
      const voices = String(stdout).trim().split(/\r?\n/).filter(Boolean).map(l => {
        const [name, gender, culture] = l.split('~~');
        return { id: name, name, gender, culture, provider: 'sapi' };
      });
      resolve(voices);
    });
  });
}

/**
 * synthesize(text, opts {voice, rate, pitch, outFile}) → Promise<{file, durationSec}>
 * Uses SAPI SetOutputToWaveFile — no temp on C: (we pass our F: path).
 */
function synthesize(text, opts = {}) {
  return new Promise((resolve, reject) => {
    const voice = opts.voice || 'Microsoft David Desktop';
    const rate = opts.rate ?? 0;
    const outFile = opts.outFile;
    if (!outFile) return reject(new Error('tts: outFile required'));
    fs.mkdirSync(path.dirname(outFile), { recursive: true });

    const safeText = String(text).replace(/'/g, "''").replace(/"/g, '""');
    const ps = [
      "Add-Type -AssemblyName System.Speech",
      "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
      `try { $s.SelectVoice('${voice.replace(/'/g, "''")}') } catch { Write-Output 'voice-fallback' }`,
      `$s.Rate = ${rate}`,
      "$s.SetOutputToWaveFile('" + outFile.replace(/'/g, "''") + "')",
      `$s.Speak('${safeText}')`,
      "$s.Dispose()",
      "Write-Output 'tts-ok'"
    ].join('\n');
    const script = path.join(TMP_DIR, 'sf-tts.ps1');
    fs.writeFileSync(script, ps, 'utf8');

    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { timeout: 90000 }, (err, stdout) => {
      if (err) return reject(new Error('tts failed: ' + err.message));
      if (!fs.existsSync(outFile) || fs.statSync(outFile).size < 200) {
        return reject(new Error('tts produced no audio for: ' + text.slice(0, 40)));
      }
      const durationSec = wavDuration(outFile);
      resolve({ file: outFile, durationSec, voice, provider: 'sapi', text });
    });
  });
}

/** Parse a RIFF/WAVE header to compute duration (PCM 16-bit). */
function wavDuration(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const hdr = Buffer.alloc(64);
    fs.readSync(fd, hdr, 0, 64, 0);
    // find 'fmt ' chunk
    let off = 12;
    let byteRate = 22050, channels = 1, bits = 16, dataSize = 0;
    while (off < hdr.length - 8) {
      const id = hdr.toString('ascii', off, off + 4);
      const size = hdr.readUInt32LE(off + 4);
      if (id === 'fmt ') {
        channels = hdr.readUInt16LE(off + 10);
        bits = hdr.readUInt16LE(off + 22);
        byteRate = hdr.readUInt32LE(off + 16) || 22050;
      } else if (id === 'data') {
        dataSize = size;
        break;
      }
      off += 8 + size;
    }
    if (!dataSize) dataSize = fs.statSync(file).size - off - 8;
    return Math.max(0.2, dataSize / (byteRate || 22050));
  } finally { fs.closeSync(fd); }
}

module.exports = { synthesize, listVoices, wavDuration };
