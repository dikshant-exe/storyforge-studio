'use strict';
/**
 * StoryForge — audio: WAV reader/writer + procedural music/SFX synthesizer
 * (original, royalty-free by construction) + simple mixer with loudness
 * measurement and clipping detection.
 */
const fs = require('fs');

// ---------- WAV I/O (16-bit PCM) ----------
function readWav(file) {
  const buf = fs.readFileSync(file);
  // locate fmt and data chunks
  let off = 12, fmt = null, data = null;
  while (off < buf.length - 8) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 14) };
    if (id === 'data') { data = { off: off + 8, size }; break; }
    off += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('readWav: not PCM wav: ' + file);
  const nSamples = Math.floor(data.size / 2); // mono assumed for SAPI output
  const samples = new Float32Array(nSamples);
  for (let i = 0; i < nSamples; i++) {
    samples[i] = buf.readInt16LE(data.off + i * 2) / 32768;
  }
  return { rate: fmt.rate, channels: fmt.channels, samples, duration: nSamples / fmt.rate / (fmt.channels || 1) };
}

function writeWav(file, rate, samples, channels = 1) {
  const dataLen = samples.length * 2 * channels;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);        // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2 * channels, 28);
  buf.writeUInt16LE(2 * channels, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    const o = 44 + i * 2 * channels;
    const iv = v < 0 ? v * 32768 : v * 32767;
    for (let ch = 0; ch < channels; ch++) buf.writeInt16LE(iv, o + ch * 2);
  }
  fs.writeFileSync(file, buf);
}

// ---------- music synthesizer (original, procedurally generated) ----------
const SCALES = {
  uplifting: [0, 2, 4, 7, 9, 12, 14, 16],   // major pentatony
  tense: [0, 1, 5, 7, 8, 12, 13, 17],       // phrygian-ish
  comedy: [0, 3, 5, 6, 7, 10, 12, 15],      // bluesy
  heartfelt: [0, 2, 3, 7, 8, 12, 14, 15]    // minor mix
};

/**
 * synthMusic(opts {seconds, mood, bpm, seed}) → Float32Array @ 22050
 * Simple layered synth: bass pulse + chord pad + arpeggio + hat noise.
 * 100% procedural → original composition, no sampled content.
 */
function synthMusic(opts = {}) {
  const seconds = opts.seconds || 30;
  const rate = 22050;
  const mood = opts.mood || 'uplifting';
  const bpm = opts.bpm || 100;
  const scale = SCALES[mood] || SCALES.uplifting;
  const root = opts.root || 220; // A3
  let seed = 0;
  const seedStr = String(opts.seed || mood);
  for (let i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const n = Math.floor(seconds * rate);
  const out = new Float32Array(n);
  const beat = 60 / bpm;
  const noteFreq = (semi) => root * Math.pow(2, semi / 12);

  // chord progression: 4 chords x mood
  const prog = [0, 3, 5, 3].map(() => Math.floor(rnd() * 3));
  const chordIdx = [0, 2, 3, 1]; // scale degrees

  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const beatPos = t / beat;
    const bar = Math.floor(beatPos / 4);
    const chord = chordIdx[bar % 4];

    // bass: root of chord every beat
    const bassEnv = Math.max(0, 1 - (beatPos % 1) * 2.2);
    const bassF = noteFreq(scale[chord] / 2);
    out[i] += 0.22 * bassEnv * Math.sin(2 * Math.PI * bassF * t);

    // pad: triad sustained
    const padNote = (s) => 0.1 * Math.sin(2 * Math.PI * noteFreq(scale[s]) * t) * 0.5;
    out[i] += padNote(chord) + padNote((chord + 2) % scale.length) + padNote((chord + 4) % scale.length);

    // arpeggio: 8th notes cycling scale
    const arpStep = Math.floor(beatPos * 2) % 8;
    const arpEnv = Math.max(0, 1 - ((beatPos * 2) % 1) * 3);
    const arpF = noteFreq(scale[(arpStep + chord) % scale.length] + 12);
    out[i] += 0.16 * arpEnv * Math.sin(2 * Math.PI * arpF * t) * (0.6 + 0.4 * Math.sin(t * 0.4));

    // hat: noise on off-beats
    if (Math.floor(beatPos * 2) % 2 === 1 && (t % beat) < 0.03) {
      out[i] += 0.08 * (rnd() * 2 - 1) * Math.max(0, 1 - (t % 0.03) / 0.03);
    }
  }

  // fades: 0.5s in, 1.5s out
  const fadeIn = Math.floor(0.5 * rate), fadeOut = Math.floor(1.5 * rate);
  for (let i = 0; i < fadeIn && i < n; i++) out[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut && i < n; i++) out[n - 1 - i] *= i / fadeOut;

  return { rate, samples: out };
}

/**
 * synthSfx(kind, opts) → Float32Array — whoosh, pop, ding, thud, sparkle, alarm
 */
function synthSfx(kind, opts = {}) {
  const rate = 22050;
  const dur = { whoosh: 0.4, pop: 0.15, ding: 0.8, thud: 0.25, sparkle: 0.6, alarm: 0.5, tick: 0.05 }[kind] || 0.3;
  const n = Math.floor(dur * rate);
  const out = new Float32Array(n);
  let seed = 42;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = Math.max(0, 1 - t / dur);
    switch (kind) {
      case 'whoosh':
        out[i] = (rnd() * 2 - 1) * env * Math.sin(Math.PI * t / dur) * 0.5; break;
      case 'pop': {
        const f = 900 - 600 * (t / dur);
        out[i] = Math.sin(2 * Math.PI * f * t) * env * 0.6; break;
      }
      case 'ding': {
        const f = 1318.5; // E6
        out[i] = (Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(2 * Math.PI * f * 2 * t) * 0.2) * Math.exp(-t * 4) * 0.7; break;
      }
      case 'thud':
        out[i] = Math.sin(2 * Math.PI * (70 - 40 * t) * t) * Math.exp(-t * 18) * 0.9; break;
      case 'sparkle': {
        const f = 1200 + 2000 * t;
        out[i] = Math.sin(2 * Math.PI * f * t) * env * 0.3 * (rnd() > 0.5 ? 1 : 0.3); break;
      }
      case 'alarm': {
        const f = 800 + 200 * Math.sign(Math.sin(t * 30));
        out[i] = Math.sin(2 * Math.PI * f * t) * env * 0.5; break;
      }
      case 'tick':
        out[i] = (rnd() * 2 - 1) * Math.exp(-t * 100) * 0.4; break;
    }
  }
  return { rate, samples: out };
}

// ---------- mixer ----------
/**
 * mix({ tracks: [{samples, startSec, gain, rate, pan?}], master, rate })
 * → { samples, peak, rms, clippedSamples }
 */
function mix(opts) {
  const rate = opts.rate || 22050;
  const tracks = opts.tracks || [];
  let totalLen = 0;
  for (const tr of tracks) {
    const end = Math.floor((tr.startSec || 0) * rate) + tr.samples.length;
    if (end > totalLen) totalLen = end;
  }
  const out = new Float32Array(totalLen);
  for (const tr of tracks) {
    const start = Math.floor((tr.startSec || 0) * rate);
    const gain = tr.gain ?? 1;
    // naive resample if rates differ
    const ratio = tr.rate && tr.rate !== rate ? tr.rate / rate : 1;
    for (let i = 0; i < tr.samples.length; i++) {
      const j = Math.floor(i * ratio);
      if (j >= tr.samples.length) break;
      const dst = start + i;
      if (dst < totalLen) out[dst] += tr.samples[j] * gain;
    }
  }
  const master = opts.master ?? 0.9;
  let peak = 0, sumSq = 0, clipped = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] *= master;
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
    if (a >= 0.999) clipped++;
    sumSq += out[i] * out[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, out.length));
  return { samples: out, peak, rms, clippedSamples: clipped, duration: totalLen / rate };
}

/** Estimate LUFS-ish loudness (simplified K-weighting approximation). */
function approxLufs(samples, rate) {
  // crude: RMS → dB with -0.7 offset; good enough for warnings
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 16) sumSq += samples[i] * samples[i];
  const rms = Math.sqrt(sumSq / Math.max(1, Math.floor(samples.length / 16)));
  if (rms <= 0) return -Infinity;
  return 20 * Math.log10(rms) - 3;
}

module.exports = { readWav, writeWav, synthMusic, synthSfx, mix, approxLufs };
