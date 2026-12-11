'use strict';
/**
 * StoryForge — blocky character / prop / environment builders.
 * Original geometry: head, torso, arms, legs (blocky toy proportions),
 * expressive faces via per-scene parameters, simple props, sets.
 * All randomness is SEEDED so every frame of a scene renders identically.
 */
const { V } = require('./raster');

function seededRandom(seed) {
  let s = 0;
  const str = String(seed);
  for (let i = 0; i < str.length; i++) s = (s * 31 + str.charCodeAt(i)) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const DEFAULT_CHAR = {
  // palette (all original)
  skin: '#f2c98a',
  shirt: '#e74c3c',
  pants: '#2c3e50',
  shoes: '#1a1a1a',
  hair: '#3b2a20',
  eyes: '#1a1a1a',
  mouth: '#7a3b2e',
  headW: 0.72, headH: 0.62, headD: 0.62,
  torsoW: 0.72, torsoH: 0.75, torsoD: 0.4,
  armW: 0.20, armH: 0.68, armD: 0.20,
  legW: 0.26, legH: 0.8, legD: 0.26,
  height: 1.0 // scale multiplier
};

/**
 * buildCharacter(spec, pose) → array of boxes (world units, feet at y=0)
 * pose: { expression, armL, armR (angles), headTilt, walkPhase, sitting }
 */
function buildCharacter(spec = {}, pose = {}) {
  const c = { ...DEFAULT_CHAR, ...spec };
  const S = c.height;
  const boxes = [];
  const legTop = c.legH;
  const torsoTop = legTop + c.torsoH;

  // legs
  const legGap = c.torsoW / 4;
  const walkSwing = pose.walkPhase !== undefined ? Math.sin(pose.walkPhase) * 0.5 : 0;
  for (const side of [-1, 1]) {
    const swing = side === -1 ? walkSwing : -walkSwing;
    const rotZ = (pose.sitting ? -1.4 : 0) + swing * (pose.sitting ? 0 : 1) + (pose.legSwing || 0) * side;
    boxes.push({
      pos: V.make(side * (legGap + c.legW / 2), pose.sitting ? c.legH : c.legH / 2, pose.sitting ? -c.legH / 2 : 0),
      size: { x: c.legW, y: c.legH, z: c.legD },
      rot: { x: 0, y: 0, z: pose.sitting ? 1.35 : (swing * 0.35) },
      color: c.pants, role: `leg-${side < 0 ? 'L' : 'R'}`
    });
    // shoes as slightly wider foot box
    boxes.push({
      pos: V.make(side * (legGap + c.legW / 2), pose.sitting ? c.legH * 0.2 : 0.09, pose.sitting ? -c.legH * 0.85 : 0.06),
      size: { x: c.legW * 1.15, y: 0.18, z: c.legD * 1.3 },
      color: c.shoes, role: 'shoe'
    });
  }

  // torso
  boxes.push({
    pos: V.make(0, legTop + c.torsoH / 2, 0),
    size: { x: c.torsoW, y: c.torsoH, z: c.torsoD },
    color: c.shirt, role: 'torso'
  });

  // arms (rotated from shoulder)
  const shoulderY = torsoTop - 0.08;
  for (const side of [-1, 1]) {
    const angle = side === -1 ? (pose.armL ?? 0) : (pose.armR ?? 0);
    const armLen = c.armH;
    const rotZ = angle; // radians, 0 = down
    const shoulder = V.make(side * (c.torsoW / 2 + c.armW / 2), shoulderY, 0);
    const dy = Math.cos(rotZ) * armLen / 2;
    const dx = Math.sin(rotZ) * armLen / 2 * side;
    boxes.push({
      pos: V.make(shoulder.x + dx, shoulderY - dy, 0),
      size: { x: c.armW, y: c.armH, z: c.armD },
      rot: { x: 0, y: 0, z: rotZ * -side },
      color: c.skin, role: `arm-${side < 0 ? 'L' : 'R'}`
    });
  }

  // head with face
  const headY = torsoTop + c.headH / 2 + 0.02;
  const headTilt = pose.headTilt || 0;
  boxes.push({
    pos: V.make(0, headY, 0),
    size: { x: c.headW, y: c.headH, z: c.headD },
    rot: { x: 0, y: 0, z: headTilt },
    color: c.skin, role: 'head'
  });

  // hair cap (slightly bigger box on top-back)
  boxes.push({
    pos: V.make(0, headY + c.headH * 0.42, -0.02),
    size: { x: c.headW * 1.06, y: c.headH * 0.3, z: c.headD * 1.06 },
    rot: { x: 0, y: 0, z: headTilt },
    color: c.hair, role: 'hair'
  });

  // FACE (front of head, z+): eyes + brows + mouth as thin boxes
  const fz = c.headD / 2 + 0.015;
  const eyeY = headY + c.headH * 0.10;
  const eyeDX = c.headW * 0.17;
  const expression = pose.expression || 'neutral';
  const eyeH = expression === 'shocked' ? 0.15 : expression === 'wide' ? 0.13 : 0.10;
  const eyeW = expression === 'shocked' || expression === 'wide' ? 0.11 : 0.09;
  for (const side of [-1, 1]) {
    boxes.push({
      pos: V.make(side * eyeDX, eyeY, fz),
      size: { x: eyeW, y: eyeH, z: 0.025 },
      rot: { x: 0, y: 0, z: headTilt },
      color: c.eyes, role: 'eye'
    });
    // eye shine dot (small light box upper-right of eye)
    boxes.push({
      pos: V.make(side * eyeDX + eyeW * 0.18, eyeY + eyeH * 0.22, fz + 0.01),
      size: { x: eyeW * 0.35, y: eyeH * 0.35, z: 0.012 },
      rot: { x: 0, y: 0, z: headTilt },
      color: '#ffffff', role: 'eye-shine'
    });
    // brows
    const browY = eyeY + 0.13 + (expression === 'angry' ? -0.04 * side * -1 : 0);
    const browRot = expression === 'angry' ? 0.25 * side * -1 : expression === 'sad' ? -0.2 * side : 0;
    boxes.push({
      pos: V.make(side * eyeDX, browY, fz),
      size: { x: 0.14, y: 0.045, z: 0.025 },
      rot: { x: 0, y: 0, z: headTilt + browRot },
      color: c.hair, role: 'brow'
    });
  }
  // mouth
  const mouthY = headY - c.headH * 0.20;
  const mouthSpec = {
    neutral: { w: 0.17, h: 0.05, rot: 0 },
    smile: { w: 0.24, h: 0.055, rot: 0 },
    open_smile: { w: 0.26, h: 0.13, rot: 0 },
    shocked: { w: 0.13, h: 0.17, rot: 0 },
    sad: { w: 0.19, h: 0.05, rot: 0 },
    angry: { w: 0.21, h: 0.05, rot: 0 },
    talking: { w: 0.15, h: 0.11, rot: 0 }
  }[expression] || { w: 0.17, h: 0.05, rot: 0 };
  boxes.push({
    pos: V.make(0, mouthY, fz),
    size: { x: mouthSpec.w, y: mouthSpec.h, z: 0.025 },
    rot: { x: 0, y: 0, z: headTilt + mouthSpec.rot },
    color: expression === 'shocked' || expression === 'talking' || expression === 'open_smile' ? '#5a2420' : c.mouth,
    role: 'mouth'
  });
  if (expression === 'smile' || expression === 'open_smile') {
    // smile "curve" via two angled boxes (cheeks)
    for (const side of [-1, 1]) {
      boxes.push({
        pos: V.make(side * 0.09, mouthY + 0.03, fz),
        size: { x: 0.10, y: 0.045, z: 0.025 },
        rot: { x: 0, y: 0, z: headTilt + side * -0.5 },
        color: c.mouth, role: 'smile-corner'
      });
    }
  }

  return boxes.map(b => ({ ...b, pos: V.scale(b.pos, S), size: V.scale(b.size, S) }));
}

/**
 * buildProp — simple props: table, chair, phone, school desk, bed, tree, counter, poster
 */
function buildProp(kind, at = V.make(0, 0, 0), scale = 1) {
  const boxes = [];
  const P = (pos, size, color, rot) => boxes.push({ pos: V.add(at, V.scale(pos, scale)), size: V.scale(size, scale), rot, color });
  switch (kind) {
    case 'table':
      P(V.make(0, 0.95, 0), { x: 1.8, y: 0.08, z: 1.0 }, '#8b5a2b');
      for (const [dx, dz] of [[-0.8, -0.4], [0.8, -0.4], [-0.8, 0.4], [0.8, 0.4]]) {
        P(V.make(dx, 0.45, dz), { x: 0.1, y: 0.9, z: 0.1 }, '#6e451f');
      }
      break;
    case 'chair':
      P(V.make(0, 0.5, 0), { x: 0.55, y: 0.08, z: 0.55 }, '#7a4b22');
      P(V.make(0, 0.85, -0.24), { x: 0.55, y: 0.7, z: 0.08 }, '#7a4b22');
      for (const [dx, dz] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
        P(V.make(dx, 0.25, dz), { x: 0.08, y: 0.5, z: 0.08 }, '#5e3a18');
      }
      break;
    case 'phone': // smartphone on Y plane, standing
      P(V.make(0, 0.06, 0), { x: 0.3, y: 0.02, z: 0.6 }, '#111');
      P(V.make(0, 0.2, 0.02), { x: 0.28, y: 0.36, z: 0.5 }, '#222');
      P(V.make(0, 0.2, 0.04), { x: 0.26, y: 0.34, z: 0.5 }, '#0af');
      break;
    case 'bed':
      P(V.make(0, 0.3, 0), { x: 1.4, y: 0.25, z: 2.1 }, '#8b5a2b');
      P(V.make(0, 0.5, 0), { x: 1.35, y: 0.18, z: 2.0 }, '#c0392b');
      P(V.make(0, 0.62, -0.7), { x: 0.9, y: 0.14, z: 0.45 }, '#ecf0f1');
      P(V.make(0, 0.55, 1.05), { x: 1.4, y: 0.8, z: 0.1 }, '#6e451f');
      break;
    case 'tree':
      P(V.make(0, 0.9, 0), { x: 0.35, y: 1.8, z: 0.35 }, '#6e451f');
      P(V.make(0, 2.4, 0), { x: 1.6, y: 1.4, z: 1.6 }, '#2ecc71');
      P(V.make(0, 3.1, 0), { x: 1.1, y: 0.9, z: 1.1 }, '#27ae60');
      break;
    case 'counter':
      P(V.make(0, 0.55, 0), { x: 2.2, y: 0.1, z: 0.9 }, '#d9c8a9');
      P(V.make(0, 0.28, 0), { x: 2.1, y: 0.55, z: 0.8 }, '#95a5a6');
      break;
    case 'school-desk':
      P(V.make(0, 0.72, 0.1), { x: 1.1, y: 0.07, z: 0.7 }, '#a97b50');
      P(V.make(0, 0.45, -0.28), { x: 1.1, y: 0.55, z: 0.08 }, '#a97b50');
      for (const [dx, dz] of [[-0.48, 0.32], [0.48, 0.32], [-0.48, -0.32], [0.48, -0.32]]) {
        P(V.make(dx, 0.36, dz), { x: 0.07, y: 0.72, z: 0.07 }, '#82603e');
      }
      break;
    case 'door':
      P(V.make(0, 1.1, 0), { x: 1.0, y: 2.2, z: 0.12 }, '#6e451f');
      P(V.make(0.38, 1.1, 0.08), { x: 0.08, y: 0.12, z: 0.08 }, '#f1c40f');
      break;
    case 'clock':
      P(V.make(0, 2.2, 0), { x: 0.5, y: 0.5, z: 0.06 }, '#ecf0f1');
      P(V.make(0, 2.2, 0.05), { x: 0.42, y: 0.42, z: 0.04 }, '#fff');
      P(V.make(0, 2.2, 0.08), { x: 0.05, y: 0.3, z: 0.02 }, '#111');
      P(V.make(0.1, 2.2, 0.08), { x: 0.16, y: 0.04, z: 0.02 }, '#111');
      break;
    case 'couch':
      P(V.make(0, 0.4, 0), { x: 1.8, y: 0.35, z: 0.85 }, '#9b59b6');
      P(V.make(0, 0.75, -0.35), { x: 1.8, y: 0.6, z: 0.22 }, '#8e44ad');
      P(V.make(-0.85, 0.6, 0), { x: 0.22, y: 0.5, z: 0.85 }, '#8e44ad');
      P(V.make(0.85, 0.6, 0), { x: 0.22, y: 0.5, z: 0.85 }, '#8e44ad');
      break;
    case 'rug':
      P(V.make(0, 0.02, 0), { x: 2.2, y: 0.04, z: 1.5 }, '#e67e22');
      P(V.make(0, 0.03, 0), { x: 1.8, y: 0.04, z: 1.1 }, '#f39c12');
      break;
    default:
      P(V.make(0, 0.5, 0), { x: 1, y: 1, z: 1 }, '#95a5a6');
  }
  return boxes;
}

/**
 * buildWorld — scene environments: room, classroom, street, park, hallway
 * Returns { boxes, ground: {color, size}, sky: {top,bottom} }
 */
function buildWorld(kind, opts = {}) {
  const boxes = [];
  const timeOfDay = opts.timeOfDay || 'day';
  const rand = seededRandom(kind + '|' + (opts.seed || 'w1'));
  const palette = {
    day: { skyTop: '#4a90d9', skyBottom: '#bfe3ff', light: 'day', ground: '#7ec850' },
    afternoon: { skyTop: '#f5a623', skyBottom: '#ffd89b', light: 'warm', ground: '#c9a15a' },
    sunset: { skyTop: '#e74c3c', skyBottom: '#f7b733', light: 'sunset', ground: '#a9743f' },
    night: { skyTop: '#0b1026', skyBottom: '#1a2547', light: 'night', ground: '#26324f' },
    indoor: { skyTop: '#d8d8d8', skyBottom: '#ececec', light: 'indoor', ground: '#b0804f' }
  }[timeOfDay] || {};

  const W = 8; // half-extent of floor
  switch (kind) {
    case 'room':
      // floor + back wall + side walls (open front for camera)
      boxes.push({ pos: V.make(0, -0.06, 0), size: { x: W, y: 0.12, z: W }, color: palette.ground || '#b0804f' });
      boxes.push({ pos: V.make(0, 3.2, -W / 2), size: { x: W, y: 6.4, z: 0.2 }, color: opts.wallColor || '#e8e2d0' });
      // window on back wall
      boxes.push({ pos: V.make(-2.2, 2.4, -W / 2 + 0.12), size: { x: 1.8, y: 1.6, z: 0.08 }, color: timeOfDay === 'night' ? '#0b1026' : '#9fd6ff' });
      boxes.push({ pos: V.make(2.2, 2.4, -W / 2 + 0.12), size: { x: 1.8, y: 1.6, z: 0.08 }, color: timeOfDay === 'night' ? '#0b1026' : '#9fd6ff' });
      // baseboard
      boxes.push({ pos: V.make(0, 0.15, -W / 2 + 0.13), size: { x: W, y: 0.3, z: 0.06 }, color: '#cfc7b2' });
      break;
    case 'classroom':
      boxes.push({ pos: V.make(0, -0.06, 0), size: { x: W, y: 0.12, z: W }, color: '#a8825a' });
      boxes.push({ pos: V.make(0, 3.2, -W / 2), size: { x: W, y: 6.4, z: 0.2 }, color: '#dff0e2' });
      // chalkboard
      boxes.push({ pos: V.make(0, 2.6, -W / 2 + 0.12), size: { x: 4.4, y: 1.5, z: 0.08 }, color: '#2c3e50' });
      boxes.push({ pos: V.make(0, 2.6, -W / 2 + 0.14), size: { x: 4.2, y: 0.35, z: 0.04 }, color: '#ecf0f1', role: 'chalk-text' });
      // posters
      boxes.push({ pos: V.make(-3, 2.5, -W / 2 + 0.12), size: { x: 0.9, y: 1.2, z: 0.06 }, color: '#f1c40f' });
      boxes.push({ pos: V.make(3, 2.5, -W / 2 + 0.12), size: { x: 0.9, y: 1.2, z: 0.06 }, color: '#3498db' });
      break;
    case 'street':
      boxes.push({ pos: V.make(0, -0.06, 0), size: { x: W, y: 0.12, z: W }, color: '#57606f' });
      // road markings
      for (let z = -3; z <= 3; z += 1.2) {
        boxes.push({ pos: V.make(0, 0.01, z), size: { x: 0.25, y: 0.02, z: 0.55 }, color: '#f7f7f7' });
      }
      // sidewalk
      boxes.push({ pos: V.make(0, 0.02, 3.2), size: { x: W, y: 0.1, z: 1.4 }, color: '#95a5a6' });
      // buildings (blocky skyline backdrop) — seeded, deterministic every frame
      const bld = [[-5.8, 4, 5, '#7f8c8d'], [-3.2, 6, 6, '#95a5a6'], [4.2, 5, 4.5, '#b07a4e'], [6.2, 7, 5.5, '#7f8c8d'], [0.5, 3.4, 3, '#e0a96d']];
      for (const [bi, bl] of bld.entries()) {
        const bx = bl[0], bh = bl[1], bd = bl[2], col = bl[3];
        const bz = -4.5 - (bi * 0.02); // stable per-building offset
        boxes.push({ pos: V.make(bx, bh / 2, bz), size: { x: 2.2, y: bh, z: bd * 0.8 }, color: col });
        // windows — seeded pattern, identical every frame
        const brand = seededRandom('bld' + bi);
        for (let wy = 1; wy < bh - 0.6; wy += 0.9) {
          for (let wx = -0.8; wx <= 0.8; wx += 0.55) {
            if (brand() > 0.35) {
              const frontZ = bz + (bd * 0.8) / 2 + 0.03;
              boxes.push({ pos: V.make(bx + wx, wy, frontZ), size: { x: 0.32, y: 0.45, z: 0.06 }, color: brand() > 0.4 ? '#ffe9a8' : '#5d6d7e' });
            }
          }
        }
      }
      break;
    case 'park':
      boxes.push({ pos: V.make(0, -0.06, 0), size: { x: W, y: 0.12, z: W }, color: palette.ground || '#7ec850' });
      // path
      boxes.push({ pos: V.make(0, 0.01, 0), size: { x: 1.6, y: 0.04, z: W }, color: '#d9c8a9' });
      boxes.push(...buildProp('tree', V.make(-3, 0, -2), 1));
      boxes.push(...buildProp('tree', V.make(3.2, 0, -1), 1.2));
      boxes.push(...buildProp('tree', V.make(-2.6, 0, -4), 0.9));
      // bench
      boxes.push({ pos: V.make(2.5, 0.45, 1.5), size: { x: 1.6, y: 0.1, z: 0.5 }, color: '#6e451f' });
      boxes.push({ pos: V.make(2.5, 0.22, 1.5), size: { x: 1.4, y: 0.45, z: 0.4 }, color: '#5e3a18' });
      boxes.push({ pos: V.make(2.5, 0.8, 1.28), size: { x: 1.6, y: 0.55, z: 0.1 }, color: '#6e451f' });
      break;
    case 'hallway':
      boxes.push({ pos: V.make(0, -0.06, 0), size: { x: 3.4, y: 0.12, z: W }, color: '#9c8468' });
      boxes.push({ pos: V.make(-1.7, 3, 0), size: { x: 0.2, y: 6, z: W }, color: '#d5d0c5' });
      boxes.push({ pos: V.make(1.7, 3, 0), size: { x: 0.2, y: 6, z: W }, color: '#d5d0c5' });
      // lockers
      for (let z = -3.5; z <= 3.5; z += 0.95) {
        boxes.push({ pos: V.make(-1.5, 1.1, z), size: { x: 0.35, y: 2.0, z: 0.8 }, color: '#3498db' });
        boxes.push({ pos: V.make(1.5, 1.1, z), size: { x: 0.35, y: 2.0, z: 0.8 }, color: '#3498db' });
      }
      boxes.push({ pos: V.make(0, 0.9, -W / 2 + 0.3), size: { x: 0.9, y: 1.8, z: 0.1 }, color: '#f1c40f', role: 'sign' });
      break;
    default: // void stage
      boxes.push({ pos: V.make(0, -0.06, 0), size: { x: W, y: 0.12, z: W }, color: palette.ground || '#7ec850' });
  }

  return {
    boxes,
    sky: { top: palette.skyTop || '#4a90d9', bottom: palette.skyBottom || '#bfe3ff' },
    light: palette.light || 'day'
  };
}

module.exports = { buildCharacter, buildProp, buildWorld, DEFAULT_CHAR };
