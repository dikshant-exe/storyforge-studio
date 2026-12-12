'use strict';
/**
 * StoryForge — minimal PNG decoder for re-reading our own encoded PNGs
 * (truecolor RGBA, filter 0). Enough for thumbnail compositing.
 */
const zlib = require('zlib');

function decodePng(file) {
  const fs = require('fs');
  const buf = fs.readFileSync(file);
  // signature
  if (buf.readUInt32BE(0) !== 0x89504E47) throw new Error('not a png');
  let off = 8;
  let w = 0, h = 0, bitDepth = 8, colorType = 6;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error('unsupported png (need RGBA/RGB 8-bit)');
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const channels = colorType === 6 ? 4 : 3;
  const stride = w * channels;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    // only filter 0 is emitted by our encoder; handle 1-4 minimally
    for (let x = 0; x < stride; x++) {
      let v = row[x];
      if (filter === 1 && x >= channels) v = (v + row[x - channels]) & 255;
      else if (filter === 2 && y > 0) v = (v + raw[(y - 1) * (stride + 1) + 1 + x]) & 255;
      const o = (y * w + Math.floor(x / channels)) * 4 + (x % channels);
      out[o] = v;
    }
  }
  if (channels === 3) for (let i = 0; i < w * h; i++) out[i * 4 + 3] = 255;
  return { w, h, buf: out };
}

module.exports = { decodePng };
