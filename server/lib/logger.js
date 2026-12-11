'use strict';
/**
 * StoryForge — tiny logger with ring buffer + redaction of secrets.
 * Writes to logs/ (F: drive) and keeps an in-memory tail for the UI.
 */
const fs = require('fs');
const path = require('path');
const { LOGS_DIR } = require('./constants');

const MAX_RING = 800;
const ring = [];
const SECRET_PATTERNS = [
  /([Aa][Ii]za[A-Za-z0-9_-]{10,})/g,               // OpenAI-style keys
  /(sk-[A-Za-z0-9]{8,})/g,                           // sk- keys
  /(ya29\.[A-Za-z0-9_-]{10,})/g,                     // Google OAuth tokens
  /(Bearer\s+[A-Za-z0-9._-]{10,})/g,                // Bearer tokens
  /("(?:api[_-]?key|token|secret|password)"\s*:\s*")([^"]{4,})(")/g, // JSON secrets
  /(1\/[A-Za-z0-9_-]{20,})/g                         // Google refresh tokens
];

let stream = null;
function ensureStream() {
  if (stream) return stream;
  try { fs.mkdirSync(LOGS_DIR, { recursive: true }); } catch {}
  stream = fs.createWriteStream(path.join(LOGS_DIR, 'storyforge.log'), { flags: 'a' });
  return stream;
}

function redact(str) {
  let s = String(str);
  for (const re of SECRET_PATTERNS) {
    s = s.replace(re, (m, a, b, c) => {
      if (typeof b === 'string' && b.length > 0) return a + '[REDACTED]' + c;
      return '[REDACTED]';
    });
  }
  return s;
}

function push(level, tag, msg) {
  const line = { t: new Date().toISOString(), level, tag, msg: redact(msg) };
  ring.push(line);
  if (ring.length > MAX_RING) ring.shift();
  try {
    const out = `[${line.t}] [${level}] [${tag}] ${line.msg}\n`;
    ensureStream().write(out);
  } catch {}
}

const log = {
  info: (tag, msg) => push('info', tag, msg),
  warn: (tag, msg) => push('warn', tag, msg),
  error: (tag, msg) => push('error', tag, msg),
  success: (tag, msg) => push('success', tag, msg),
  tail(n = 200) { return ring.slice(-n); },
  redact
};

module.exports = log;
