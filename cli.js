'use strict';
/**
 * StoryForge — CLI: headless render + health + doctor.
 * Usage:
 *   node cli.js health
 *   node cli.js doctor
 *   node cli.js render --topic "what happens when you turn 17" --name "Turn17" --quality standard
 *   node cli.js render --surprise
 */
const path = require('path');
const fs = require('fs');

async function main() {
  const cmd = process.argv[2];
  const args = process.argv.slice(3);
  const flag = (name) => {
    const i = args.indexOf('--' + name);
    return i >= 0 ? args[i + 1] : null;
  };
  const has = (name) => args.includes('--' + name);

  if (cmd === 'health') {
    const ffmpegPipe = require('./server/lib/ffmpeg_pipe');
    const tts = require('./server/lib/tts_sapi');
    const ff = await ffmpegPipe.healthCheck();
    const voices = await tts.listVoices();
    console.log('StoryForge health:');
    console.log('  ffmpeg:', ff.ok ? `OK (${ff.version})` : `FAIL: ${ff.reason}`);
    console.log('  voices:', voices.map(v => v.name).join(', ') || 'none');
    console.log('  node:', process.version);
    process.exit(ff.ok ? 0 : 1);
  }

  if (cmd === 'doctor') {
    const ffmpegPipe = require('./server/lib/ffmpeg_pipe');
    const { ROOT, DATA_DIR, OUTPUT_DIR, TMP_DIR } = require('./server/lib/constants');
    const ff = await ffmpegPipe.healthCheck();
    console.log('StoryForge doctor:');
    console.log('  root:', ROOT);
    console.log('  ffmpeg:', ff.ok ? 'OK' : ff.reason);
    console.log('  data dir writable:', fs.existsSync(DATA_DIR) || (fs.mkdirSync(DATA_DIR, { recursive: true }), true));
    console.log('  output dir writable:', fs.existsSync(OUTPUT_DIR) || (fs.mkdirSync(OUTPUT_DIR, { recursive: true }), true));
    console.log('  tmp dir writable:', fs.existsSync(TMP_DIR) || (fs.mkdirSync(TMP_DIR, { recursive: true }), true));
    console.log('  projects:', (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'library.json'))).projects.length; } catch { return 0; } })());
    process.exit(0);
  }

  if (cmd === 'render') {
    const topic = has('surprise') ? '' : (flag('topic') || flag('t'));
    const name = flag('name') || (topic ? topic.slice(0, 30) : 'Surprise Short');
    const quality = flag('quality') || 'standard';
    if (!['draft', 'standard', 'high'].includes(quality)) {
      console.error('quality must be draft|standard|high'); process.exit(1);
    }
    process.env.RENDER_ONLY = '1';
    const library = require('./server/lib/library');
    const pipeline = require('./server/lib/pipeline');
    const proj = library.createProject(name, topic);
    console.log(`project: ${proj.id} "${proj.name}" (quality: ${quality})`);
    const jobId = pipeline.runFullPipeline(proj, { quality, duration: 30 });
    const poll = setInterval(() => {
      const j = pipeline.getJob(jobId);
      if (!j) return;
      process.stdout.write(`\r  ${j.stage} — ${Math.round(j.progress * 100)}%`);
      if (j.status === 'done') {
        clearInterval(poll);
        console.log(`\nDONE: ${j.result.video}`);
        console.log(`  duration: ${j.result.durationSec}s`);
        console.log(`  thumbnail: ${j.result.thumbnail}`);
        console.log(`  srt: ${j.result.srt}`);
        process.exit(0);
      }
      if (j.status === 'error') {
        clearInterval(poll);
        console.error(`\nFAILED: ${j.error}`);
        process.exit(1);
      }
    }, 700);
    return;
  }

  console.log('Usage: node cli.js <health|doctor|render> [--topic "..."] [--name "..."] [--quality draft|standard|high] [--surprise]');
  process.exit(cmd ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
