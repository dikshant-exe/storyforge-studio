'use strict';
/**
 * StoryForge — scene renderer: script scene → RGBA frames (PNG files) via the
 * software rasterizer. Handles camera choreography per scene profile, character
 * posing per line/expression, caption overlay, and 9:16 safe margins.
 */
const fs = require('fs');
const path = require('path');
const { V, makeCamera, makeLight, renderFrame } = require('./raster');
const { buildCharacter, buildProp, buildWorld } = require('./world');
const { encodePng } = require('./png');
const { drawTextCentered, wrapText, measureText } = require('./font');
const { drawFace } = require('./face2d');
const { VIDEO } = require('./constants');
const log = require('./logger');

const LIGHT_PRESETS = {
  day: { dir: [0.45, -1, -0.4], ambient: 0.42, sun: 0.65, skyTop: '#4a90d9', skyBottom: '#bfe3ff' },
  warm: { dir: [0.6, -0.8, -0.3], ambient: 0.45, sun: 0.6, skyTop: '#f5a623', skyBottom: '#ffd89b' },
  sunset: { dir: [0.8, -0.35, -0.2], ambient: 0.4, sun: 0.75, skyTop: '#c94b3a', skyBottom: '#f7b733' },
  night: { dir: [-0.3, -0.9, 0.2], ambient: 0.3, sun: 0.35, skyTop: '#0b1026', skyBottom: '#1a2547' },
  indoor: { dir: [0.2, -1, -0.2], ambient: 0.55, sun: 0.45, skyTop: '#d8d8d8', skyBottom: '#ececec' }
};

function hexToRgbSafe(hex) {
  try {
    const h = String(hex || '#2d221a').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  } catch { return { r: 45, g: 34, b: 26 }; }
}

/**
 * renderSceneFrames(scene, script, opts) →
 *   { frameFiles: [...], fps, w, h, captions: [{text, start, end}] }
 * Renders at reduced internal resolution then captioned at full res via 2-step.
 * To keep render times sane: internal 540x960, upscale handled by FFmpeg.
 */
async function renderSceneFrames(scene, script, opts = {}) {
  const fps = opts.fps || VIDEO.FPS;
  const w = opts.width || 540;
  const h = opts.height || 960;
  const outDir = opts.outDir;
  if (!outDir) throw new Error('renderSceneFrames: outDir required');
  fs.mkdirSync(outDir, { recursive: true });

  const heroSpec = script.characters.hero;
  const friendSpec = script.characters.friend;
  const world = buildWorld(scene.world, { timeOfDay: scene.timeOfDay, seed: `${scene.index}-${scene.beat}` });
  const lightPreset = LIGHT_PRESETS[world.light] || LIGHT_PRESETS.day;

  // dialogue timing within scene
  const lines = scene.lines.length ? scene.lines : [{ who: heroSpec.name, text: scene.action, expression: 'neutral' }];
  const lineDur = scene.duration / lines.length;

  const frameFiles = [];
  const totalFrames = Math.max(2, Math.round(scene.duration * fps));
  const captions = [];

  // per-line caption records
  lines.forEach((ln, li) => {
    captions.push({
      text: ln.text,
      start: scene.start + li * lineDur,
      end: scene.start + (li + 1) * lineDur - 0.05,
      speaker: ln.who
    });
  });

  for (let f = 0; f < totalFrames; f++) {
    const tScene = f / fps;
    const lineIdx = Math.min(lines.length - 1, Math.floor(tScene / lineDur));
    const line = lines[lineIdx];
    const speaking = line && line.who;

    // ---- title card overlay during first 1.4s of the video ----
    const isTitleCard = scene.index === 0 && tScene < 1.4;

    // ---- camera choreography ----
    const cam = cameraForProfile(scene.camera, tScene, scene.duration, w, h);

    // ---- character posing ----
    const boxes = [...world.boxes];
    const talkPhase = tScene * 14;
    const isTalking = speaking && line.who === heroSpec.name;

    const heroPose = {
      expression: line ? (line.expression || 'neutral') : 'neutral',
      armL: speaking && isTalking ? Math.sin(talkPhase) * 0.35 + 0.25 : 0.08,
      armR: speaking && isTalking ? -Math.sin(talkPhase) * 0.35 - 0.25 : -0.08,
      headTilt: Math.sin(tScene * 0.7) * 0.04,
      walkPhase: f < fps * 0.6 && scene.index === 0 ? f / fps * 9 : undefined
    };
    // mouth flap while talking
    if (isTalking) heroPose.expression = (Math.sin(talkPhase * 2) > 0) ? 'talking' : (line.expression || 'neutral');

    const heroPos = V.make(scene.blocking.hero.x, 0, scene.blocking.hero.z);
    const heroBoxes = buildCharacter({
      skin: heroSpec.skin, shirt: heroSpec.shirt, pants: heroSpec.pants, hair: heroSpec.hair
    }, heroPose).map(b => ({
      ...b, pos: V.add(b.pos, heroPos), rot: { ...b.rot, y: scene.blocking.hero.face }
    }));
    boxes.push(...heroBoxes);
    // head box (world-space) for 2D face drawing — undo the small yaw for projection
    const rawHero = buildCharacter({ hair: heroSpec.hair }, heroPose).find(b => b.role === 'head');
    const heroHeadBox = rawHero ? {
      ...rawHero,
      pos: V.add(rawHero.pos, heroPos)
    } : null;

    if (friendSpec) {
      const friendPose = {
        expression: line && line.who === friendSpec.name ? (Math.sin(talkPhase * 2) > 0 ? 'talking' : 'neutral') : 'smile',
        armL: 0.05, armR: -0.05
      };
      const friendPos = V.make(scene.blocking.friend.x, 0, scene.blocking.friend.z);
      const friendBoxes = buildCharacter({
        skin: friendSpec.skin, shirt: friendSpec.shirt, pants: friendSpec.pants, hair: friendSpec.hair
      }, friendPose).map(b => ({
        ...b, pos: V.add(b.pos, friendPos), rot: { ...b.rot, y: scene.blocking.friend.face }
      }));
      boxes.push(...friendBoxes);
      const rawFriend = buildCharacter({ hair: friendSpec.hair }, friendPose).find(b => b.role === 'head');
      var friendHeadBox = rawFriend ? { ...rawFriend, pos: V.add(rawFriend.pos, friendPos) } : null;
    }

    // scene props — deterministic per scene
    if (scene.world === 'classroom') {
      boxes.push(...buildProp('school-desk', V.make(-1.9, 0, 0.8)));
      boxes.push(...buildProp('school-desk', V.make(1.9, 0, 0.8)));
      boxes.push(...buildProp('clock', V.make(0, 0, -3.6)));
    }
    if (scene.world === 'room') {
      boxes.push(...buildProp('bed', V.make(-2.3, 0, -2.0)));
      boxes.push(...buildProp('rug', V.make(0.4, 0, 0.6)));
      boxes.push(...buildProp('phone', V.make(1.6, 0, 1.4)));
    }
    if (scene.world === 'park') { /* trees already in world */ }

    // ---- render ----
    const light = makeLight({
      dir: V.make(...lightPreset.dir),
      ambient: lightPreset.ambient,
      sun: lightPreset.sun,
      skyTop: world.sky.top,
      skyBottom: world.sky.bottom
    });
    const buf = renderFrame(boxes, cam, light, w, h);

    // ---- 2D cartoon faces (drawn in screen space over the 3D pass) ----
    const fb = { w, h, buf };
    const blinkCycle = (tScene * 0.6) % 3; // blink roughly every ~3s phase
    const blink = blinkCycle < 0.12 ? 1 - blinkCycle / 0.12 : blinkCycle > 2.94 ? (blinkCycle - 2.94) / 0.06 : 0;
    const talkAmt = isTalking ? (Math.sin(talkPhase) * 0.5 + 0.5) * 0.9 + 0.1 : 0;

    // hero face
    drawFace(fb, heroHeadBox, cam, {
      expression: isTalking ? 'talking' : (line ? (line.expression || 'neutral') : 'neutral'),
      blink,
      talking: talkAmt,
      lookX: scene.blocking.hero.face > 0 ? -0.4 : 0.4,
      browColor: hexToRgbSafe(heroSpec.hair)
    });
    // friend face (reacting)
    if (friendHeadBox) {
      const friendTalking = speaking && line.who === friendSpec.name;
      drawFace(fb, friendHeadBox, cam, {
        expression: friendTalking ? 'talking' : (isTalking ? 'smile' : (line?.expression || 'smile')),
        blink: (blink + 0.5) % 1, // offset blink so they don't blink in sync
        talking: friendTalking ? talkAmt : 0,
        lookX: scene.blocking.friend.face > 0 ? -0.4 : 0.4,
        browColor: hexToRgbSafe(friendSpec.hair)
      });
    }
    const captionText = line ? line.text : '';
    if (isTitleCard) {
      // big title + fade-out feel (alpha via smaller scale early)
      const p = tScene / 1.4; // 0..1
      const tScale = Math.max(3, Math.floor(w / 42));
      const maxW = w - 2 * Math.floor(VIDEO.SAFE.left * (w / VIDEO.W));
      const wrapped = wrapText(script.title.toUpperCase(), maxW, tScale);
      const lineH = 9 * tScale;
      const blockH = wrapped.length * lineH;
      let y = Math.floor(h * 0.38) - blockH / 2;
      // darken band behind title for punch
      darkenBand(fb, y - lineH, blockH + 2 * lineH, 0.45);
      for (const wl of wrapped) {
        drawTextCentered(fb, wl, y, tScale, { r: 255, g: 214, b: 90 }, { outline: true });
        y += lineH;
      }
      if (p > 0.85) {
        // subtle "soon" subtitle
        drawTextCentered(fb, 'A BLOCKY STORY', Math.floor(h * 0.38) + blockH / 2 + lineH, Math.max(2, Math.floor(w / 135)), { r: 255, g: 255, b: 255 }, { outline: true });
      }
    } else if (captionText) {
      const scale = Math.max(2, Math.floor(w / 90)); // ~6px font * scale
      const maxW = w - 2 * (VIDEO.SAFE.left * (w / VIDEO.W));
      const wrapped = wrapText(captionText, maxW, scale);
      const lineH = 9 * scale; // 7 glyph + 2 gap
      const blockH = wrapped.length * lineH;
      let y = h - Math.floor(VIDEO.SAFE.bottom * (h / VIDEO.H)) - blockH;
      // semi-dark backing band for readability
      darkenBand(fb, y - scale * 2, blockH + scale * 4, 0.35);
      for (const wl of wrapped) {
        drawTextCentered(fb, wl, y, scale, { r: 255, g: 255, b: 255 }, { outline: true });
        y += lineH;
      }
    }

    const file = path.join(outDir, `scene${String(scene.index).padStart(3, '0')}_${String(f).padStart(4, '0')}.png`);
    fs.writeFileSync(file, encodePng(buf, w, h));
    frameFiles.push(file);
  }

  return { frameFiles, fps, w, h, captions };
}

/** darken a horizontal band by factor (0..1) — backing for captions/titles */
function darkenBand(fb, y0, height, factor) {
  const { w, h, buf } = fb;
  const y1 = Math.min(h, y0 + height);
  y0 = Math.max(0, Math.floor(y0));
  for (let y = y0; y < y1; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      const o = row + x * 4;
      buf[o] = buf[o] * (1 - factor);
      buf[o + 1] = buf[o + 1] * (1 - factor);
      buf[o + 2] = buf[o + 2] * (1 - factor);
    }
  }
}

function cameraForProfile(profile, t, dur, w, h) {
  const base = {
    pos: V.make(0, 1.5, 4.6),
    target: V.make(0, 1.15, 0)
  };
  const p = Math.min(1, t / Math.max(0.001, dur)); // 0..1 progress
  switch (profile) {
    case 'slow-push-in': {
      const z = 4.9 - 1.1 * p;
      return makeCamera({ pos: V.make(0, 1.5, z), target: V.make(0, 1.2, 0), fov: 42 });
    }
    case 'slow-drift-left': {
      const x = -0.8 + 1.6 * p;
      return makeCamera({ pos: V.make(x, 1.6, 4.4), target: V.make(x * 0.25, 1.2, 0), fov: 44 });
    }
    case 'static-low':
      return makeCamera({ pos: V.make(0, 0.7, 4.2), target: V.make(0, 1.5, 0), fov: 40 });
    case 'static-close':
      return makeCamera({ pos: V.make(0, 1.6, 3.2), target: V.make(0, 1.35, 0), fov: 38 });
    case 'rise-up': {
      const y = 0.9 + 0.9 * p;
      return makeCamera({ pos: V.make(0, y, 4.5), target: V.make(0, y + 0.2 - 0.4 * p, 0), fov: 43 });
    }
    case 'orbit-ish': {
      const ang = -0.25 + 0.5 * p;
      return makeCamera({
        pos: V.make(Math.sin(ang) * 4.6, 1.6, Math.cos(ang) * 4.6),
        target: V.make(0, 1.2, 0), fov: 42
      });
    }
    default:
      return makeCamera({ pos: base.pos, target: base.target, fov: 43 });
  }
}

module.exports = { renderSceneFrames, LIGHT_PRESETS };
