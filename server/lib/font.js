'use strict';
/**
 * StoryForge — built-in 8px bitmap font for burned-in captions.
 * Original glyph set (public domain style, hand-authored patterns).
 * Supports A-Z, 0-9, basic punctuation. Uppercase-style rendering for
 * phone readability (like common shorts caption styles).
 */

// 5x7 glyphs in 8-wide slots, rows as bit patterns (bit 4..0 left→right)
const G = {
  'A': [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  'B': [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
  'C': [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
  'D': [0b11100, 0b10010, 0b10001, 0b10001, 0b10001, 0b10010, 0b11100],
  'E': [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
  'F': [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
  'G': [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01111],
  'H': [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  'I': [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b11111],
  'J': [0b00111, 0b00010, 0b00010, 0b00010, 0b00010, 0b10010, 0b01100],
  'K': [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
  'L': [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
  'M': [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
  'N': [0b10001, 0b10001, 0b10101, 0b10101, 0b10101, 0b11001, 0b10001],
  'O': [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  'P': [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
  'Q': [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
  'R': [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
  'S': [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
  'T': [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
  'U': [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  'V': [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
  'W': [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b10101, 0b01010],
  'X': [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
  'Y': [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
  'Z': [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
  '0': [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
  '1': [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  '2': [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
  '3': [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  '4': [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  '5': [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  '6': [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  '7': [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  '8': [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  '9': [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0b00100, 0b00100],
  ',': [0, 0, 0, 0, 0, 0b00100, 0b01000],
  '!': [0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0, 0b00100],
  '?': [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0, 0b00100],
  "'": [0b00100, 0b00100, 0, 0, 0, 0, 0],
  '-': [0, 0, 0, 0b11111, 0, 0, 0],
  ':': [0, 0b00100, 0, 0, 0, 0b00100, 0],
  '"': [0b01010, 0b01010, 0, 0, 0, 0, 0],
  '+': [0, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0],
  '/': [0b00001, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b10000],
  '#': [0b01010, 0b11111, 0b01010, 0b01010, 0b11111, 0b01010, 0],
  '%': [0b11001, 0b11001, 0b00010, 0b00100, 0b01000, 0b10011, 0b10011],
  '&': [0b01100, 0b10010, 0b10100, 0b01000, 0b10101, 0b10010, 0b01101],
  '(': [0b00010, 0b00100, 0b01000, 0b01000, 0b01000, 0b00100, 0b00010],
  ')': [0b01000, 0b00100, 0b00010, 0b00010, 0b00010, 0b00100, 0b01000],
  '*': [0, 0b00100, 0b10101, 0b01110, 0b10101, 0b00100, 0],
  '=': [0, 0, 0b11111, 0, 0b11111, 0, 0],
  '<': [0b00010, 0b00100, 0b01000, 0b10000, 0b01000, 0b00100, 0b00010],
  '>': [0b01000, 0b00100, 0b00010, 0b00001, 0b00010, 0b00100, 0b01000],
  '@': [0b01110, 0b10001, 0b10111, 0b10101, 0b10111, 0b10000, 0b01110],
  '$': [0b00100, 0b01111, 0b10100, 0b01110, 0b00101, 0b11110, 0b00100],
  '♥': [0b01010, 0b11111, 0b11111, 0b11111, 0b01110, 0b00100, 0]
};

const GLYPH_W = 6;  // 5 wide + 1 spacing
const GLYPH_H = 7;

function measureText(text, scale = 1) {
  const chars = String(text).toUpperCase().split('');
  return {
    w: Math.max(1, chars.length * GLYPH_W * scale),
    h: GLYPH_H * scale
  };
}

/**
 * drawText(fb, text, x, y, scale, color {r,g,b}, opts)
 * opts.outline: draw 1px black outline for readability
 */
function drawText(fb, text, x, y, scale = 1, color = { r: 255, g: 255, b: 255 }, opts = {}) {
  const chars = String(text).toUpperCase().split('');
  const { w, h, buf } = fb;
  const putPixel = (px, py, c) => {
    if (px < 0 || px >= w || py < 0 || py >= h) return;
    const o = (py * w + px) * 4;
    if (buf[o + 3] === 0) return; // don't overwrite cleared caption layer trick
    buf[o] = c.r; buf[o + 1] = c.g; buf[o + 2] = c.b; buf[o + 3] = 255;
  };
  const glyphAt = (px, py, ch) => {
    const g = G[ch];
    if (!g) return false;
    const row = g[py];
    if (row === undefined) return false;
    return (row & (1 << (4 - px))) !== 0;
  };

  chars.forEach((ch, ci) => {
    const gx = x + ci * GLYPH_W * scale;
    for (let py = 0; py < GLYPH_H; py++) {
      for (let px = 0; px < 5; px++) {
        if (!glyphAt(px, py, ch)) continue;
        // fill scale×scale block
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const X = gx + px * scale + sx;
            const Y = y + py * scale + sy;
            if (opts.outline) {
              // draw outline first (offsets)
              for (const [dx, dy] of [[-scale, 0], [scale, 0], [0, -scale], [0, scale]]) {
                putPixel(X + dx, Y + dy, { r: 0, g: 0, b: 0 });
              }
            }
            putPixel(X, Y, color);
          }
        }
      }
    }
  });
  return { w: chars.length * GLYPH_W * scale, h: GLYPH_H * scale };
}

/**
 * drawTextCentered — centers horizontally at given y
 */
function drawTextCentered(fb, text, y, scale = 1, color, opts = {}) {
  const m = measureText(text, scale);
  return drawText(fb, text, Math.floor((fb.w - m.w) / 2), y, scale, color, opts);
}

/**
 * drawTextWrapped — wraps text to max width, returns lines drawn
 */
function wrapText(text, maxWidth, scale = 1) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const wd of words) {
    const test = cur ? cur + ' ' + wd : wd;
    if (measureText(test, scale).w > maxWidth && cur) {
      lines.push(cur); cur = wd;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

module.exports = { drawText, drawTextCentered, drawTextWrapped: (fb, text, y, scale, color, opts) => drawText(fb, text, 0, y, scale, color, opts), measureText, wrapText, GLYPH_W, GLYPH_H };
