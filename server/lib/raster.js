'use strict';
/**
 * StoryForge — pure-software 3D math + rasterizer core.
 * Original code. Renders stylized "blocky toy" worlds as raw RGBA buffers:
 * box-based characters/props, directional sun + ambient, flat/phong mix,
 * painter's-algorithm face sorting (deterministic, no GPU needed).
 */

// ---------- vec3 ----------
const V = {
  make: (x, y, z) => ({ x, y, z }),
  add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }),
  sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }),
  scale: (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s }),
  dot: (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
  cross: (a, b) => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  }),
  len: (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z),
  norm: (a) => { const l = V.len(a) || 1; return V.scale(a, 1 / l); }
};

// ---------- color ----------
function clamp255(x) { return x < 0 ? 0 : x > 255 ? 255 : x | 0; }
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function shadeRgb(rgb, f) {
  return { r: clamp255(rgb.r * f), g: clamp255(rgb.g * f), b: clamp255(rgb.b * f) };
}
function mixRgb(a, b, t) {
  return {
    r: clamp255(a.r + (b.r - a.r) * t),
    g: clamp255(a.g + (b.g - a.g) * t),
    b: clamp255(a.b + (b.b - a.b) * t)
  };
}

// ---------- rigid transform (position + yaw/pitch/roll) ----------
function transform(pos, rot = { x: 0, y: 0, z: 0 }, scale = { x: 1, y: 1, z: 1 }) {
  return { pos, rot, scale };
}
function rotPoint(p, rot) {
  // roll (x), pitch (y), yaw (z) applied in XYZ order
  let { x, y, z } = p;
  if (rot.x) { const c = Math.cos(rot.x), s = Math.sin(rot.x); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (rot.y) { const c = Math.cos(rot.y), s = Math.sin(rot.y); [x, z] = [x * c + z * s, -x * s + z * c]; }
  if (rot.z) { const c = Math.cos(rot.z), s = Math.sin(rot.z); [x, y] = [x * c - y * s, x * s + y * c]; }
  return { x, y, z };
}
function applyTransform(t, p) {
  const r = rotPoint({ x: p.x * t.scale.x, y: p.y * t.scale.y, z: p.z * t.scale.z }, t.rot);
  return V.add(t.pos, r);
}

// ---------- aabb box → faces ----------
// Each box: { pos, size:{x,y,z}, rot?, scale?, color, roles? }
// Faces order: +x,-x,+y,-y,+z,-z. Corners CCW seen from outside.
const FACE_DEFS = (() => {
  const s = 0.5;
  const corners = [
    V.make(-s, -s, -s), V.make(s, -s, -s), V.make(s, s, -s), V.make(-s, s, -s), // z- face 0-3
    V.make(-s, -s, s), V.make(s, -s, s), V.make(s, s, s), V.make(-s, s, s)      // z+ face 4-7
  ];
  const faces = [
    { idx: [5, 1, 2, 6], n: V.make(1, 0, 0) },   // +x
    { idx: [0, 4, 7, 3], n: V.make(-1, 0, 0) },  // -x
    { idx: [4, 5, 6, 7], n: V.make(0, 1, 0) },   // +y
    { idx: [1, 0, 3, 2], n: V.make(0, -1, 0) },  // -y
    { idx: [7, 6, 2, 3], n: V.make(0, 0, 1) },   // +z  (front)
    { idx: [0, 1, 5, 4], n: V.make(0, 0, -1) }   // -z
  ];
  return faces.map(f => ({ ...f, pts: f.idx.map(i => corners[i]) }));
})();

function boxToFaces(box) {
  return FACE_DEFS.map(fd => ({
    verts: fd.pts.map(p => applyTransform(box, p)),
    normal: rotPoint(fd.n, box.rot || { x: 0, y: 0, z: 0 }),
    color: hexToRgb(box.color),
    role: box.role || null
  }));
}

// ---------- camera ----------
function makeCamera(opts = {}) {
  return {
    pos: opts.pos || V.make(0, 1.6, 6),
    target: opts.target || V.make(0, 1.2, 0),
    fov: opts.fov || 45,           // vertical fov degrees
    roll: opts.roll || 0
  };
}
function cameraBasis(cam) {
  const forward = V.norm(V.sub(cam.target, cam.pos));
  const worldUp = V.make(Math.sin(-cam.roll), Math.cos(cam.roll), 0);
  let right = V.cross(forward, worldUp);
  if (V.len(right) < 1e-6) right = V.make(1, 0, 0);
  right = V.norm(right);
  const up = V.norm(V.cross(right, forward));
  return { forward, right, up };
}

// ---------- lighting ----------
function makeLight(opts = {}) {
  return {
    dir: V.norm(opts.dir || V.make(0.5, -1, -0.35)),
    color: hexToRgb(opts.color || '#ffffff'),
    ambient: opts.ambient ?? 0.38,
    sun: opts.sun ?? 0.72,
    skyTop: hexToRgb(opts.skyTop || '#4a90d9'),
    skyBottom: hexToRgb(opts.skyBottom || '#cfe8ff'),
    fogColor: hexToRgb(opts.fogColor || '#cfe8ff'),
    fogDensity: opts.fogDensity ?? 0.0
  };
}

function faceShade(light, worldNormal) {
  const n = V.norm(worldNormal);
  const lambert = Math.max(0, -V.dot(n, light.dir));
  const f = light.ambient + light.sun * lambert;
  return f;
}

// ---------- framebuffer ----------
function makeFramebuffer(w, h) {
  return { w, h, buf: Buffer.alloc(w * h * 4) };
}

function clearSky(fb, light) {
  // vertical gradient sky + subtle ground haze
  const { w, h, buf } = fb;
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const c = mixRgb(light.skyTop, light.skyBottom, t);
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      const o = row + x * 4;
      buf[o] = c.r; buf[o + 1] = c.g; buf[o + 2] = c.b; buf[o + 3] = 255;
    }
  }
}

// project a world point to screen; returns {x,y,z(view depth)}
function project(cam, fb, p) {
  const basis = cameraBasis(cam);
  const rel = V.sub(p, cam.pos);
  const zc = V.dot(rel, basis.forward);
  if (zc <= 0.05) return null; // behind camera
  const f = (fb.h / 2) / Math.tan((cam.fov * Math.PI / 180) / 2);
  const xc = V.dot(rel, basis.right) * f / zc;
  const yc = V.dot(rel, basis.up) * f / zc;
  return { x: fb.w / 2 + xc, y: fb.h / 2 - yc, z: zc };
}

// rasterize one convex quad with flat color + per-vertex fog blend via centroid depth
function rasterQuad(fb, pts2d, depth, color, fog, opts = {}) {
  const { w, h, buf } = fb;
  // quick reject if fully offscreen
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts2d) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  minX = Math.floor(minX); maxX = Math.ceil(maxX); minY = Math.floor(minY); maxY = Math.ceil(maxY);
  if (maxX < 0 || minX >= w || maxY < 0 || minY >= h) return;

  const [a, b, c, d] = pts2d;
  const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (Math.abs(area) < 1e-9) return;

  // per-pixel barycentric on triangle a,b,c then a,c,d
  const tri = [
    [a, b, c, area],
    [a, c, d, (c.x - a.x) * (d.y - a.y) - (d.x - a.x) * (c.y - a.y)]
  ];
  const fogAmt = fog ? Math.min(1, fog.density * depth) : 0;

  // vertical gradient across the quad: soft toy look (lighter top, darker bottom)
  const gradTop = shadeRgb(color, 1.18);
  const gradBot = shadeRgb(color, 0.82);

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const px = tx + 0.5, py = ty + 0.5;
      let hit = null, gy = 0;
      for (const [p0, p1, p2, ar] of tri) {
        if (Math.abs(ar) < 1e-9) continue;
        const w0 = ((p1.x - px) * (p2.y - py) - (p2.x - px) * (p1.y - py)) / ar;
        const w1 = ((p2.x - px) * (p0.y - py) - (p0.x - px) * (p2.y - py)) / ar;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          hit = 1;
          // vertical position via vertex y's (b,c,d are upper/lower edges of quad)
          const yTop = Math.min(a.y, b.y, c.y, d.y);
          const yBot = Math.max(a.y, b.y, c.y, d.y);
          gy = yBot === yTop ? 0.5 : (py - yTop) / (yBot - yTop);
          break;
        }
      }
      if (!hit) continue;
      if (tx < 0 || tx >= w || ty < 0 || ty >= h) continue;
      let col = mixRgb(gradTop, gradBot, gy);
      if (fogAmt > 0) col = mixRgb(col, fog.color, fogAmt);
      const o = (ty * w + tx) * 4;
      buf[o] = col.r; buf[o + 1] = col.g; buf[o + 2] = col.b; buf[o + 3] = 255;
    }
  }
}

/**
 * renderFrame — boxes: array of box objects; camera; light; width/height.
 * Returns Buffer (RGBA).
 */
function renderFrame(boxes, camera, light, w, h) {
  const fb = makeFramebuffer(w, h);
  clearSky(fb, light);

  // build faces, cull backfaces, sort by depth (far→near), rasterize
  const faces = [];
  const basis = cameraBasis(camera);
  for (const box of boxes) {
    const t = transform(box.pos, box.rot, box.scale || { x: 1, y: 1, z: 1 });
    for (const fd of FACE_DEFS) {
      const verts = fd.pts.map(p => applyTransform(t, p));
      const worldN = rotPoint(fd.n, t.rot);
      // cull: facing away from camera
      const centroid = V.scale(V.add(V.add(verts[0], verts[1]), V.add(verts[2], verts[3])), 0.25);
      const viewDir = V.norm(V.sub(camera.pos, centroid));
      if (V.dot(viewDir, worldN) <= 0) continue;
      const shadeF = faceShade(light, worldN);
      const pts2d = verts.map(v => project(camera, fb, v));
      if (pts2d.some(p => p === null)) continue;
      const depth = V.dot(V.sub(centroid, camera.pos), basis.forward);
      faces.push({ pts2d, depth, color: shadeRgb(hexToRgb(box.color), shadeF) });
    }
  }
  faces.sort((A, B) => B.depth - A.depth); // painter's algorithm
  for (const f of faces) {
    rasterQuad(fb, f.pts2d, f.depth, f.color,
      light.fogDensity > 0 ? { density: light.fogDensity, color: light.fogColor } : null);
  }
  return fb.buf;
}

module.exports = {
  V, hexToRgb, shadeRgb, mixRgb, clamp255,
  transform, rotPoint, applyTransform, boxToFaces,
  makeCamera, cameraBasis, makeLight, faceShade,
  makeFramebuffer, clearSky, project, rasterQuad, renderFrame
};
