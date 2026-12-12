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
const tts = require('./tts_sapi');
const audio = require('./audio');
const ffmpegPipe = require('./ffmpeg_pipe');
const marketing = require('./marketing');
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

      // ---- Stage 4: TTS voices per line ----
      jobLog(j, 'voices', 0.18, 'synthesizing dialogue (SAPI)');
      const voiceDir = path.join(TMP_DIR, project.id, 'voices');
      fs.mkdirSync(voiceDir, { recursive: true });
      const heroVoice = script.characters.hero.voice;
      const friendVoice = script.characters.friend.voice;
      let voiceCursor = 0;
      const dialogueTracks = [];
      for (const scene of script.scenes) {
        for (const [li, line] of (scene.lines || []).entries()) {
          const isHero = line.who === script.characters.hero.name;
          const outFile = path.join(voiceDir, `s${scene.index}_l${li}.wav`);
          try {
            const r = await tts.synthesize(line.text, {
              voice: isHero ? heroVoice : friendVoice,
              rate: 0,
              outFile
            });
            // place line at its scene-relative start + proportional offset
            const lineDur = scene.duration / scene.lines.length;
            const startSec = scene.start + li * lineDur;
            const wav = audio.readWav(r.file);
            dialogueTracks.push({ samples: wav.samples, rate: wav.rate, startSec: startSec + 0.15, gain: 1.0 });
            voiceCursor++;
          } catch (e) {
            log.warn('pipeline', `tts line failed (silence substituted): ${e.message}`);
          }
        }
      }
      j.detail = { voiceLines: voiceCursor };

      // ---- Stage 5: music + SFX ----
      jobLog(j, 'music', 0.35, 'synthesizing original score');
      const mood = script.tone.includes('heart') ? 'heartfelt' : script.tone.includes('uplift') ? 'uplifting' : 'comedy';
      const music = audio.synthMusic({ seconds: script.duration + 1, mood, seed: project.id });
      const sfxPop = audio.synthSfx('pop');
      const sfxWhoosh = audio.synthSfx('whoosh');
      const sfxTracks = [
        { samples: sfxWhoosh.samples, rate: sfxWhoosh.rate, startSec: 0.05, gain: 0.8 },
        { samples: sfxPop.samples, rate: sfxPop.rate, startSec: script.scenes[1] ? script.scenes[1].start : 5, gain: 0.9 }
      ];

      // ---- Stage 6: mix ----
      jobLog(j, 'mix', 0.42, 'mixing dialogue + music + sfx');
      const musicGain = 0.24; // keep dialogue clear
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

      // ---- Stage 7: render frames ----
      jobLog(j, 'frames', 0.5, `rendering ${script.scenes.length} scenes`);
      const framesDir = path.join(TMP_DIR, project.id, 'frames');
      // clean old frames for re-render (dirs + files, crash leftovers included)
      clearDir(framesDir);

      const allCaptions = [];
      for (const [si, scene] of script.scenes.entries()) {
        const r = await renderSceneFrames(scene, script, { outDir: path.join(framesDir, `sc${String(si).padStart(2, '0')}`), fps: VIDEO.FPS });
        allCaptions.push(...r.captions);
        jobLog(j, 'frames', 0.5 + 0.25 * ((si + 1) / script.scenes.length), `scene ${si + 1}/${script.scenes.length} done (${r.frameFiles.length} frames)`);
      }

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
