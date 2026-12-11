'use strict';
/**
 * StoryForge — FFmpeg pipeline: PNG frames + WAV mix → H.264 MP4 (9:16),
 * thumbnail extraction, duration/level checks. Uses the portable FFmpeg
 * in tools/ (F: drive only).
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { FFMPEG_PATH, FFPROBE_PATH, VIDEO } = require('./constants');
const log = require('./logger');

function runFfmpeg(args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(FFMPEG_PATH, ['-hide_banner', '-y', ...args], { timeout: opts.timeout || 600000 }, (err, stdout, stderr) => {
      if (err) {
        log.error('ffmpeg', `failed: ${err.message}\n${String(stderr).slice(-800)}`);
        return reject(new Error('ffmpeg failed: ' + String(stderr).slice(-500)));
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

function probe(file) {
  return new Promise((resolve, reject) => {
    execFile(FFPROBE_PATH, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 60000 }, (err, stdout) => {
      if (err) return reject(err);
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
    });
  });
}

/** Check ffmpeg presence + version. */
async function healthCheck() {
  if (!fs.existsSync(FFMPEG_PATH)) {
    return { ok: false, path: FFMPEG_PATH, reason: 'ffmpeg.exe not found in tools/' };
  }
  return new Promise((resolve) => {
    execFile(FFMPEG_PATH, ['-version'], { timeout: 15000 }, (err, stdout) => {
      if (err) return resolve({ ok: false, path: FFMPEG_PATH, reason: err.message });
      const ver = String(stdout).split('\n')[0];
      resolve({ ok: true, path: FFMPEG_PATH, version: ver });
    });
  });
}

/**
 * encodeVideo({ framesDir, framePattern, fps, out, audio, w, h, quality })
 * Upscales internal 540x960 → 1080x1920 with lanczos, H.264 openh264,
 * AAC audio, faststart. Quality presets: draft | standard | high.
 */
async function encodeVideo(opts) {
  const {
    framesDir, framePattern = 'scene%04d.png', fps = VIDEO.FPS, out, audio = null,
    w = VIDEO.W, h = VIDEO.H, quality = 'standard'
  } = opts;
  if (!out) throw new Error('encodeVideo: out required');

  const q = {
    draft: { crf: 30, rate: '800k' },
    standard: { crf: 24, rate: '2500k' },
    high: { crf: 18, rate: '5000k' }
  }[quality] || { crf: 24, rate: '2500k' };

  const args = [
    '-framerate', String(fps),
    '-i', path.join(framesDir, framePattern),
  ];
  if (audio) {
    args.push('-i', audio);
    args.push('-c:a', 'aac', '-b:a', '160k', '-ar', '44100');
    args.push('-shortest');
  }
  args.push(
    '-vf', `scale=${w}:${h}:flags=lanczos`,
    '-c:v', 'libopenh264',
    '-b:v', q.rate,
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    out
  );
  await runFfmpeg(args);
  const info = await probe(out);
  return { out, durationSec: parseFloat(info.format?.duration || 0), sizeBytes: fs.statSync(out).size };
}

/**
 * encodeFramesSequence — when scenes are pre-numbered across files
 * (scene001_0000.png …), we pass the full concatenated glob dir.
 */
async function encodeFromFiles(files, opts) {
  // write a concat list of images via image2 demuxer with a file list is not
  // supported directly; instead we rename/copy into a flat dir if needed.
  // Simpler: render already writes sceneXXX_YYYY.png — build a combined pattern.
  return encodeVideo(opts);
}

/**
 * extractThumbnail(videoFile, outPng, atSec) — grabs a frame as PNG.
 */
async function extractThumbnail(videoFile, outPng, atSec = 1.0) {
  await runFfmpeg(['-ss', String(atSec), '-i', videoFile, '-frames:v', '1', outPng]);
  return outPng;
}

/**
 * muxCaptionsSrt — writes an SRT file from caption records.
 */
function writeSrt(captions, outFile) {
  const fmt = (t) => {
    const ms = Math.max(0, Math.round(t * 1000));
    const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
    const m = String(Math.floor(ms / 60000) % 60).padStart(2, '0');
    const s = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
    const mm = String(ms % 1000).padStart(3, '0');
    return `${h}:${m}:${s},${mm}`;
  };
  const blocks = captions.map((c, i) => {
    return `${i + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${c.text}\n`;
  });
  fs.writeFileSync(outFile, blocks.join('\n'), 'utf8');
  return outFile;
}

module.exports = { runFfmpeg, probe, healthCheck, encodeVideo, extractThumbnail, writeSrt };
