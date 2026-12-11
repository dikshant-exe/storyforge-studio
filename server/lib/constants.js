'use strict';
/**
 * StoryForge — constants shared across the studio.
 */
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..', '..'); // F:\project 3
const DATA_DIR = path.join(ROOT, 'data');
const OUTPUT_DIR = path.join(ROOT, 'output');
const TOOLS_DIR = path.join(ROOT, 'tools');
const LOGS_DIR = path.join(ROOT, 'logs');
const TMP_DIR = path.join(ROOT, '.tmp');

const FFMPEG_PATH = path.join(TOOLS_DIR, 'ffmpeg', 'bin', 'ffmpeg.exe');
const FFPROBE_PATH = path.join(TOOLS_DIR, 'ffmpeg', 'bin', 'ffprobe.exe');

const VIDEO = {
  W: 1080,
  H: 1920,
  FPS: 24,
  // 9:16 safe margins: keep captions/important action inside these bands (px)
  SAFE: { top: 220, bottom: 380, left: 90, right: 90 }
};

const moduleFreq = module.exports = {
  ROOT, DATA_DIR, OUTPUT_DIR, TOOLS_DIR, LOGS_DIR, TMP_DIR,
  FFMPEG_PATH, FFPROBE_PATH, VIDEO,
  VERSION: '0.1.0'
};
