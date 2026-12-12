'use strict';
/**
 * StoryForge — 2D cartoon face painter. Draws big animated cartoon eyes,
 * brows and mouths directly onto the rendered head (screen-space), the way
 * blocky storytime shorts do it. Anti-aliased ovals, blink cycles, pupils
 * that look toward the speaker.
 */
const { V, project } = require('./raster');

function drawFace(fb, headBox, cam, opts = {}) {
  const p = headBox.pos, s = headBox.size;
  const corners = [
    V.make(p.x - s.x / 2, p.y + s.y / 2, p.z + s.z / 2),
    V.make(p.x + s.x / 2, p.y + s.y / 2, p.z + s.z / 2),
    V.make(p.x - s.x / 2, p.y - s.y / 2, p.z + s.z / 2),
    V.make(p.x + s.x / 2, p.y - s.y / 2, p.z + s.z / 2)
  ];
  const pts = corners.map(c => project(cam, fb, c));
  if (pts.some(pt => pt === null)) return false;
  const x0 = Math.min(...pts.map(pt => pt.x)), x1 = Math.max(...pts.map(pt => pt.x));
  const y0 = Math.min(...pts.map(pt => pt.y)), y1 = Math.max(...pts.map(pt => pt.y));
  const fw = x1 - x0, fh = y1 - y0;
  if (fw < 8 || fh < 8) return false;

  const expression = opts.expression || 'neutral';
  const blink = opts.blink || 0;
  const talking = opts.talking;
  const lookX = opts.lookX || 0;
  const eyeColor = { r: 26, g: 26, b: 26 };
  const browColor = opts.browColor || { r: 45, g: 34, b: 26 };
  const mouthColor = { r: 122, g: 59, b: 46 };
  const mouthOpenColor = { r: 82, g: 32, b: 30 };

  // ---- EYES ----
  const eyeW = fw * 0.26;
  const eyeH = fh * 0.30 * (1 - blink * 0.92);
  const eyeY = y0 + fh * 0.38;
  const eyeDX = fw * 0.20;

  for (const side of [-1, 1]) {
    const cx = (x0 + x1) / 2 + side * eyeDX;
    if (eyeH > 2) {
      fillOvalAA(fb, cx, eyeY, eyeW, eyeH, { r: 255, g: 255, b: 255 }, { r: 30, g: 30, b: 30 }, 2);
      if (!blink || blink < 0.6) {
        const pw = eyeW * 0.55, ph = Math.min(eyeH * 0.68, eyeW * 0.75);
        const px = cx + lookX * eyeW * 0.28;
        const py = eyeY + eyeH * 0.05;
        fillOvalAA(fb, px, py, pw, ph, eyeColor, null, 0);
        const sw = pw * 0.30, sh = ph * 0.30;
        fillOvalAA(fb, px + pw * 0.22, py - ph * 0.30, sw, sh, { r: 255, g: 255, b: 255 }, null, 0);
      }
    } else {
      drawLineAA(fb, cx - eyeW / 2, eyeY, cx + eyeW / 2, eyeY, eyeColor, Math.max(2, fh * 0.02));
    }
    // ---- BROW ----
    const browW = eyeW * 1.35;
    const browH = Math.max(2.5, fh * 0.035);
    let browY = eyeY - eyeH / 2 - fh * 0.09;
    let tilt = 0;
    if (expression === 'angry') { tilt = side * -0.35; browY -= fh * 0.01; }
    if (expression === 'sad') { tilt = side * 0.35; browY += fh * 0.015; }
    if (expression === 'shocked' || expression === 'wide') { browY -= fh * 0.05; }
    drawRotatedBarAA(fb, cx, browY, browW, browH, tilt, browColor);
  }

  // ---- MOUTH ----
  const mouthY = y0 + fh * 0.68;
  const mouthW = fw * (expression === 'shocked' ? 0.24 : 0.34);
  const openAmt = {
    shocked: 0.9, talking: talking ?? 0.5, open_smile: 0.75,
    smile: 0.12, neutral: 0.06, sad: 0.1, angry: 0.12
  }[expression] ?? 0.08;
  const mouthH = fh * 0.16 * openAmt + 2;
  if (expression === 'smile' || expression === 'open_smile') {
    fillSmileAA(fb, (x0 + x1) / 2, mouthY, mouthW, mouthH + fh * 0.05, openAmt > 0.3 ? mouthOpenColor : mouthColor, openAmt > 0.3);
  } else if (expression === 'sad') {
    fillFrownAA(fb, (x0 + x1) / 2, mouthY + fh * 0.04, mouthW, mouthH + fh * 0.04, mouthColor);
  } else {
    const col = openAmt > 0.3 ? mouthOpenColor : mouthColor;
    fillOvalAA(fb, (x0 + x1) / 2, mouthY, mouthW, Math.max(3, mouthH), col, openAmt > 0.3 ? { r: 20, g: 12, b: 12 } : null, 1.5);
    if (openAmt > 0.4) {
      fillOvalAA(fb, (x0 + x1) / 2, mouthY + mouthH * 0.35, mouthW * 0.5, mouthH * 0.35, { r: 196, g: 84, b: 84 }, null, 0);
    }
  }
  return true;
}

// ---------- anti-aliased 2D primitives ----------
function fillOvalAA(fb, cx, cy, w, h, color, outlineColor, outlineW) {
  const { w: W, h: H, buf } = fb;
  const rx = w / 2, ry = h / 2;
  const pad = Math.ceil(Math.max(rx, ry)) + (outlineW || 0) + 1;
  const x0 = Math.max(0, Math.floor(cx - pad)), x1 = Math.min(W - 1, Math.ceil(cx + pad));
  const y0 = Math.max(0, Math.floor(cy - pad)), y1 = Math.min(H - 1, Math.ceil(cy + pad));
  const SS = 3;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let cov = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS, py = y + (sy + 0.5) / SS;
          const dx = (px - cx) / (rx || 1), dy = (py - cy) / (ry || 1);
          if (dx * dx + dy * dy <= 1) cov++;
        }
      }
      if (cov === 0) continue;
      const a = cov / (SS * SS);
      const o = (y * W + x) * 4;
      blend(buf, o, color, a);
      if (outlineColor && cov < SS * SS) {
        blend(buf, o, outlineColor, Math.min(0.85, a * 0.9));
      }
    }
  }
}

function drawLineAA(fb, x0, y0, x1, y1, color, width) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    fillOvalAA(fb, x, y, width, width, color, null, 0);
  }
}

function drawRotatedBarAA(fb, cx, cy, w, h, angle, color) {
  const dx = Math.cos(angle) * w / 2;
  const dy = Math.sin(angle) * w / 2;
  drawLineAA(fb, cx - dx, cy - dy, cx + dx, cy + dy, color, h);
}

function fillSmileAA(fb, cx, cy, w, h, color, open) {
  const { w: W, h: H, buf } = fb;
  const rx = w / 2, ry = h / 2;
  const pad = Math.ceil(Math.max(rx, ry)) + 2;
  const x0 = Math.max(0, Math.floor(cx - pad)), x1 = Math.min(W - 1, Math.ceil(cx + pad));
  const y0 = Math.max(0, Math.floor(cy - pad)), y1 = Math.min(H - 1, Math.ceil(cy + pad));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const dx = (px - cx) / (rx || 1), dy = (py - cy) / (ry || 1);
      const inside = dx * dx + dy * dy <= 1 && py >= cy - 1;
      if (!inside) continue;
      let a = 1;
      const edge = Math.abs(Math.sqrt(dx * dx + dy * dy) - 1);
      if (edge < 0.08) a = 0.6;
      const o = (y * W + x) * 4;
      blend(buf, o, color, a);
      if (open && py < cy + ry * 0.3) blend(buf, o, { r: 255, g: 255, b: 255 }, 0.55);
    }
  }
}

function fillFrownAA(fb, cx, cy, w, h, color) {
  const rx = w / 2;
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const ang = Math.PI * (i / steps);
    const px = cx - Math.cos(ang) * rx;
    fillOvalAA(fb, px, cy + Math.sin(ang) * (h / 4), Math.max(2, w * 0.12), Math.max(2, h * 0.5), color, null, 0);
  }
}

function blend(buf, o, color, a) {
  const ia = 1 - a;
  buf[o] = color.r * a + buf[o] * ia;
  buf[o + 1] = color.g * a + buf[o + 1] * ia;
  buf[o + 2] = color.b * a + buf[o + 2] * ia;
  buf[o + 3] = 255;
}

module.exports = { drawFace };
