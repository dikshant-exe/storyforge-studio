'use strict';
/**
 * StoryForge — render worker thread: renders ONE scene to PNG frames.
 * Deterministic (seeded), same output as the single-thread path.
 */
const { parentPort } = require('worker_threads');
const { renderSceneFrames } = require('./scene_render');

parentPort.on('message', (msg) => {
  const { scene, script, outDir, fps } = msg;
  (async () => {
    try {
      const r = await renderSceneFrames(scene, script, { outDir, fps });
      parentPort.postMessage({ sceneIndex: scene.index, frameCount: r.frameFiles.length, captions: r.captions });
    } catch (e) {
      parentPort.postMessage({ sceneIndex: scene.index, error: String(e.message || e) });
    }
  })();
});
