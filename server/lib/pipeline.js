'use strict';
/**
 * StoryForge — pipeline orchestrator: idea → script → research → frames →
 * TTS voices → music/SFX → mix → FFmpeg MP4 → thumbnail → SRT → marketing kit.
 * Each stage is independently recoverable (scene-level repair supported).
 */
const fs = require('fs');
const path = require('path');
const { V } = require('./raster');
const { renderSceneFrames } = require('./scene_render');
const story = require('./story');
const research = require('./research');
const tts = require('./tts');
const audio = require('./audio');
const ffmpegPipe = require('./ffmpeg_pipe');
const marketing = require('./marketing');
const os = require('os');
const { Worker } = require('worker_threads');
const { DATA_DIR, TMP_DIR, VIDEO } = require('./constants');
const log = require('./logger');

const jobs = new Map(); // jobId → { status, progress, stage, error, result }

/** Remove everything inside a directory (files and subdirs), Windows-safe. */
function clearDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const entry of fs.readdirSync(dir)) {
    fs.rmSync(path.join(dir, entry), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

function newJob(projectId, kind) {
  const id = 'job_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  jobs.set(id, { id, projectId, kind, status: 'queued', stage: '', progress: 0, error: null, result: null, startedAt: new Date().toISOString() });
  return id;
}

function getJob(id) { return jobs.get(id) || null; }

/** One pipeline run per project at a time — concurrent runs trample .tmp files. */
function hasActiveJob(projectId) {
  for (const j of jobs.values()) {
    if (j.projectId === projectId && (j.status === 'running' || j.status === 'queued')) return j;
  }
  return null;
}

function jobLog(j, stage, progress, msg) {
  j.stage = stage; j.progress = progress;
  log.info('pipeline', `[${j.id}] ${stage} ${Math.round(progress * 100)}% — ${msg}`);
}

/**
 * startFullPipeline(project, opts {quality, duration}) — synchronous entry.
 * Throws synchronously (HTTP layer returns 409) if this project already
 * has a running job, so a double-click can never spawn racing renders.
 */
function startFullPipeline(project, opts = {}, callbacks = {}) {
  const active = hasActiveJob(project.id);
  if (active) {
    throw new Error(`a render is already running for this project (${active.id}) — wait for it or retry after it finishes`);
  }
  const jobId = newJob(project.id, 'full');
  const j = jobs.get(jobId);
  j.status = 'running';
  runPipelineBody(j, project, opts, callbacks);
  return jobId;
}

/**
 * runFullPipeline(project, opts) — async wrapper (kept for CLI/programmatic use).
 * Rejects if a render is already running.
 */
async function runFullPipeline(project, opts = {}, callbacks = {}) {
  return startFullPipeline(project, opts, callbacks);
}

async function runPipelineBody(j, project, opts = {}, callbacks = {}) {
  const jobId = j.id;
  {
    try {
      // ---- Stage 1: idea ----
      jobLog(j, 'idea', 0.02, 'generating ideas');
      const ideas = story.generateIdeas(project.topic, 3);
      project = require('./library').updateProject(project.id, { idea: ideas[0], ideas, stage: 'script' });
      callbacks.onIdeas?.(ideas);

      // ---- Stage 2: script ----
      jobLog(j, 'script', 0.08, 'building script + bibles');
      const script = story.buildScript(ideas[0], { duration: opts.duration || 35 });
      project = require('./library').updateProject(project.id, { script, stage: 'storyboard' });
      callbacks.onScript?.(script);

      // ---- Stage 3: research (optional, non-blocking on failure) ----
      jobLog(j, 'research', 0.12, 'checking public sources (non-blocking)');
      try {
        const res = await research.researchTopic(project.topic || ideas[0].title);
        project = require('./library').updateProject(project.id, { research: res });
        callbacks.onResearch?.(res);
      } catch (e) { log.warn('pipeline', 'research skipped: ' + e.message); }

      // ---- Stage 4: TTS voices per line (Google neural, SAPI fallback) ----
      jobLog(j, 'voices', 0.18, 'synthesizing dialogue (neural voices)');
      const voiceDir = path.join(TMP_DIR, project.id, 'voices');
      fs.mkdirSync(voiceDir, { recursive: true });
      const heroGoogle = 'en';      // US accent for hero
      const friendGoogle = 'en-GB'; // UK accent for friend → distinct voices
      const voiceResults = [];
      for (const scene of script.scenes) {
        for (const [li, line] of (scene.lines || []).entries()) {
          const isHero = line.who === script.characters.hero.name;
          const outFile = path.join(voiceDir, `s${scene.index}_l${li}.wav`);
          try {
            const r = await tts.synthesize(line.text, {
              googleVoice: isHero ? heroGoogle : friendGoogle,
              sapiVoice: isHero ? 'Microsoft David Desktop' : 'Microsoft Zira Desktop',
              outFile
            });
            voiceResults.push({ sceneIndex: scene.index, li, ...r });
          } catch (e) {
            log.warn('pipeline', `tts line failed (silence substituted): ${e.message}`);
          }
        }
      }
      j.detail = { voiceLines: voiceResults.length, voiceProvider: voiceResults[0]?.provider || 'none' };

      // ---- Stage 4b: re-time scenes from REAL voice durations (captions sync) ----
      // scene duration = 0.8s pad + sum of its voice durations (+0.5s gap between lines)
      const retimedScenes = [];
      let tCursor = 0;
      for (const scene of script.scenes) {
        const sceneVoices = voiceResults.filter(v => v.sceneIndex === scene.index).sort((a, b) => a.li - b.li);
        const voiceDur = sceneVoices.reduce((a, v) => a + (v.durationSec || 0) + 0.35, 0);
        const dur = Math.max(2.0, Math.min(12, voiceDur + 0.8));
        retimedScenes.push({ ...scene, start: +tCursor.toFixed(2), duration: +dur.toFixed(2) });
        tCursor += dur;
      }
      const totalDur = +tCursor.toFixed(2);
      script.scenes = retimedScenes;
      script.duration = totalDur;
      require('./library').updateProject(project.id, { script: { ...script }, stage: 'storyboard' });
      jobLog(j, 'voices', 0.30, `scenes retimed to voices — total ${totalDur.toFixed(1)}s`);

      // build dialogue tracks from real durations
      const dialogueTracks = [];
      for (const scene of retimedScenes) {
        const sceneVoices = voiceResults.filter(v => v.sceneIndex === scene.index).sort((a, b) => a.li - b.li);
        let lineCursor = 0.4; // small lead-in per scene
        for (const v of sceneVoices) {
          try {
            const wav = audio.readWav(v.file);
            dialogueTracks.push({ samples: wav.samples, rate: wav.rate, startSec: scene.start + lineCursor, gain: 1.5 });
            lineCursor += (v.durationSec || 1) + 0.35;
          } catch (e) { log.warn('pipeline', 'voice wav unreadable: ' + e.message); }
        }
      }

      // ---- Stage 5: music + SFX (length matches retimed script) ----
      jobLog(j, 'music', 0.35, 'synthesizing original score');
      const mood = script.tone.includes('heart') ? 'heartfelt' : script.tone.includes('uplift') ? 'uplifting' : 'comedy';
      const music = audio.synthMusic({ seconds: totalDur + 1, mood, seed: project.id });
      const sfxPop = audio.synthSfx('pop');
      const sfxWhoosh = audio.synthSfx('whoosh');
      const sfxTracks = [
        { samples: sfxWhoosh.samples, rate: sfxWhoosh.rate, startSec: 0.05, gain: 0.7 },
        { samples: sfxPop.samples, rate: sfxPop.rate, startSec: retimedScenes[1] ? retimedScenes[1].start : 5, gain: 0.7 }
      ];

      // ---- Stage 6: mix (dialogue forward, music low) ----
      jobLog(j, 'mix', 0.42, 'mixing dialogue + music + sfx');
      const musicGain = 0.14; // dialogue is the star
      const mixed = audio.mix({
        rate: 22050,
        tracks: [
          ...dialogueTracks,
          ...sfxTracks,
          { samples: music.samples, rate: music.rate, startSec: 0, gain: musicGain }
        ],
        master: 0.95
      });
      const loudness = audio.approxLufs(mixed.samples, 22050);
      j.detail = j.detail || {};
      j.detail.audio = { peak: mixed.peak, clipped: mixed.clippedSamples, loudnessApprox: loudness };
      if (mixed.peak > 0.98 || mixed.clippedSamples > 50) {
        log.warn('pipeline', `audio clipping detected (${mixed.clippedSamples} samples) — output may distort`);
      }
      const audioOut = path.join(TMP_DIR, project.id, 'mix.wav');
      audio.writeWav(audioOut, 22050, mixed.samples);
      j.detail.audioFile = audioOut;

      // ---- Stage 7: render frames (PARALLEL across CPU cores) ----
      jobLog(j, 'frames', 0.5, `rendering ${script.scenes.length} scenes on ${Math.min(4, os.cpus().length)} threads`);
      const framesDir = path.join(TMP_DIR, project.id, 'frames');
      // clean old frames for re-render (dirs + files, crash leftovers included)
      clearDir(framesDir);

      const allCaptions = [];
      const renderScript = { ...script, scenes: retimedScenes };
      const sceneList = retimedScenes.map((scene, si) => ({ scene, si }));
      const numWorkers = Math.max(1, Math.min(4, os.cpus().length - 1));
      const workerFile = path.join(__dirname, 'render_worker.js');

      await new Promise((resolve, reject) => {
        let next = 0, done = 0;
        const errors = [];
        const onMsg = (msg) => {
          if (msg.error) { errors.push(msg.error); }
          else if (msg.captions) { allCaptions.push(...msg.captions); }
          if (msg.sceneIndex !== undefined) {
            done++;
            jobLog(j, 'frames', 0.5 + 0.28 * (done / sceneList.length), `scene ${done}/${sceneList.length} done (${msg.frameCount || 0} frames)`);
          }
          if (done >= sceneList.length || errors.length > 2) {
            for (const w of workers) try { w.terminate(); } catch {}
            if (errors.length) return reject(new Error('render worker: ' + errors[0]));
            resolve();
          }
        };
        const workers = [];
        for (let wi = 0; wi < numWorkers; wi++) {
          const w = new Worker(workerFile);
          w.on('message', onMsg);
          w.on('error', (e) => { errors.push(String(e.message || e)); if (errors.length > 2) onMsg({ error: errors[0] }); });
          workers.push(w);
        }
        // dispatch scenes round-robin
        for (const w of workers) {
          const item = sceneList[next++];
          if (!item) break;
          w.postMessage({ scene: item.scene, script: renderScript, outDir: path.join(framesDir, `sc${String(item.si).padStart(2, '0')}`), fps: VIDEO.FPS });
        }
        // refill as workers finish
        const refill = (w) => {
          const item = sceneList[next++];
          if (!item) return;
          w.postMessage({ scene: item.scene, script: renderScript, outDir: path.join(framesDir, `sc${String(item.si).padStart(2, '0')}`), fps: VIDEO.FPS });
        };
        workers.forEach(w => w.on('message', () => refill(w)));
      });
      // sort captions chronologically (parallel completion scrambles order)
      allCaptions.sort((a, b) => a.start - b.start);

      // flatten frames into one dir with global numbering for ffmpeg
      jobLog(j, 'frames', 0.78, 'assembling frame sequence');
      const flatDir = path.join(TMP_DIR, project.id, 'flat');
      clearDir(flatDir);
      let fi = 0;
      for (const scene of script.scenes) {
        const scDir = path.join(framesDir, `sc${String(scene.index).padStart(2, '0')}`);
        if (!fs.existsSync(scDir)) continue;
        const files = fs.readdirSync(scDir).sort();
        for (const f of files) {
          fs.copyFileSync(path.join(scDir, f), path.join(flatDir, `f${String(fi).padStart(5, '0')}.png`));
          fi++;
        }
      }
      j.detail.framesRendered = fi;

      // ---- Stage 8: encode MP4 ----
      jobLog(j, 'encode', 0.85, 'encoding H.264 MP4 (openh264 + AAC)');
      const safeName = project.name.replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '_') || 'storyforge_short';
      const outPath = require('./library').uniqueOutputPath(safeName, '.mp4');
      const enc = await ffmpegPipe.encodeVideo({
        framesDir: flatDir, framePattern: 'f%05d.png', fps: VIDEO.FPS,
        out: outPath, audio: audioOut, quality: opts.quality || 'standard'
      });

      // ---- Stage 9: thumbnail + SRT + kit ----
      jobLog(j, 'finish', 0.93, 'thumbnail + captions + marketing kit');
      const thumbOut = outPath.replace(/\.mp4$/, '.png');
      // pick a lively moment: 20% in
      const thumbAt = Math.max(1, enc.durationSec * 0.2);
      await ffmpegPipe.extractThumbnail(outPath, thumbOut, thumbAt);
      const srtOut = outPath.replace(/\.mp4$/, '.srt');
      ffmpegPipe.writeSrt(allCaptions, srtOut);

      const kit = marketing.generateKit(script, { seed: project.id });
      const manifest = {
        project: { id: project.id, name: project.name, topic: project.topic },
        video: { file: outPath, durationSec: enc.durationSec, fps: VIDEO.FPS, res: `${VIDEO.W}x${VIDEO.H}`, codec: 'h264 (openh264)', audio: 'aac' },
        frames: j.detail.framesRendered,
        audio: j.detail.audio,
        captions: allCaptions,
        files: { video: outPath, thumbnail: thumbOut, srt: srtOut },
        kit,
        generatedAt: new Date().toISOString(),
        generator: `StoryForge v0.1.0 — original blocky animation, local render`
      };
      const manifestOut = outPath.replace(/\.mp4$/, '.manifest.json');
      fs.writeFileSync(manifestOut, JSON.stringify(manifest, null, 2));

      // save into library
      require('./library').addRenderRecord(project.id, {
        video: outPath, thumbnail: thumbOut, srt: srtOut, manifest: manifestOut,
        durationSec: enc.durationSec, quality: opts.quality || 'standard'
      });

      j.status = 'done';
      j.progress = 1;
      j.result = { video: outPath, thumbnail: thumbOut, srt: srtOut, manifest: manifestOut, durationSec: enc.durationSec, kit };
      log.success('pipeline', `[${j.id}] complete → ${outPath}`);
      callbacks.onDone?.(j.result);
    } catch (e) {
      j.status = 'error';
      j.error = String(e.message || e);
      log.error('pipeline', `[${j.id}] failed: ${j.error}`);
      callbacks.onError?.(e);
    }
  }
}

/**
 * rerenderScene(project, sceneIndex, opts) — repair ONE scene without
 * re-running the whole pipeline. Re-renders frames for that scene only
 * and re-encodes from existing flat dir.
 */
async function rerenderScene(project, sceneIndex, opts = {}) {
  const active = hasActiveJob(project.id);
  if (active) {
    throw new Error(`a render is already running for this project (${active.id}) — wait for it to finish`);
  }
  const jobId = newJob(project.id, 'scene-rerender');
  const j = jobs.get(jobId);
  j.status = 'running';
  rerenderSceneBody(j, project, sceneIndex, opts);
  return jobId;
}

async function rerenderSceneBody(j, project, sceneIndex, opts = {}) {
  const jobId = j.id;
  {
    try {
      const script = project.script;
      const scene = script.scenes[sceneIndex];
      if (!scene) throw new Error('scene not found: ' + sceneIndex);
      jobLog(j, 'rerender-scene', 0.2, `re-rendering scene ${sceneIndex}`);

      // allow script text edits to flow through
      const framesDir = path.join(TMP_DIR, project.id, 'frames');
      const scDir = path.join(framesDir, `sc${String(scene.index).padStart(2, '0')}`);
      const r = await renderSceneFrames(scene, script, { outDir: scDir, fps: VIDEO.FPS });
      jobLog(j, 'reassemble', 0.6, 'rebuilding flat sequence');
      const flatDir = path.join(TMP_DIR, project.id, 'flat');
      fs.mkdirSync(flatDir, { recursive: true });
      for (const f of fs.readdirSync(flatDir)) fs.rmSync(path.join(flatDir, f), { recursive: true, force: true });
      let fi = 0;
      for (const s of script.scenes) {
        const d = path.join(framesDir, `sc${String(s.index).padStart(2, '0')}`);
        if (!fs.existsSync(d)) continue;
        for (const f of fs.readdirSync(d).sort()) {
          fs.copyFileSync(path.join(d, f), path.join(flatDir, `f${String(fi).padStart(5, '0')}.png`));
          fi++;
        }
      }
      jobLog(j, 'encode', 0.8, 're-encoding MP4');
      const audioOut = path.join(TMP_DIR, project.id, 'mix.wav');
      const safeName = project.name.replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '_') + '_fix';
      const outPath = require('./library').uniqueOutputPath(safeName, '.mp4');
      const enc = await ffmpegPipe.encodeVideo({
        framesDir: flatDir, framePattern: 'f%05d.png', fps: VIDEO.FPS,
        out: outPath, audio: fs.existsSync(audioOut) ? audioOut : null,
        quality: opts.quality || 'standard'
      });
      j.status = 'done'; j.progress = 1;
      j.result = { video: outPath, durationSec: enc.durationSec, reRenderedScene: sceneIndex, frames: r.frameFiles.length };
      log.success('pipeline', `[${j.id}] scene repair complete → ${outPath}`);
    } catch (e) {
      j.status = 'error'; j.error = String(e.message || e);
      log.error('pipeline', `[${j.id}] scene rerender failed: ${e.message}`);
    }
  }
}

module.exports = { runFullPipeline, startFullPipeline, rerenderScene, getJob, jobs, newJob, hasActiveJob };
