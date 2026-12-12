'use strict';
/**
 * StoryForge — HTTP server: serves UI + REST API. Zero dependencies.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { ROOT, DATA_DIR, OUTPUT_DIR, VERSION, VIDEO } = require('./lib/constants');
const log = require('./lib/logger');
const library = require('./lib/library');
const pipeline = require('./lib/pipeline');
const story = require('./lib/story');
const research = require('./lib/research');
const tts = require('./lib/tts');
const ffmpegPipe = require('./lib/ffmpeg_pipe');
const youtube = require('./lib/youtube');
const assistant = require('./lib/assistant');
const pluginRegistry = require('./plugins/registry');
const pluginModules = require('./plugins/plugin_modules');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.mp4': 'video/mp4', '.srt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

const PORT = process.env.PORT || 4317;

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 5e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const p = u.pathname;
  try {
    // ---------- static UI ----------
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      return serveFile(res, path.join(ROOT, 'public', 'index.html'));
    }
    if (req.method === 'GET' && p.startsWith('/public/')) {
      const rel = p.slice('/public/'.length).replace(/\.\./g, '');
      const fp = path.join(ROOT, 'public', rel);
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return serveFile(res, fp);
      return json(res, 404, { error: 'not found' });
    }
    if (req.method === 'GET' && (p === '/favicon.ico' || p === '/favicon.svg')) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="3" y="3" width="12" height="12" rx="2" fill="#ff5470"/><rect x="17" y="3" width="12" height="12" rx="2" fill="#ffd166"/><rect x="3" y="17" width="12" height="12" rx="2" fill="#06d6a0"/><rect x="17" y="17" width="12" height="12" rx="2" fill="#118ab2"/></svg>`);
    }

    // ---------- health ----------
    if (p === '/api/health' && req.method === 'GET') {
      const ffmpeg = await ffmpegPipe.healthCheck();
      const voices = await tts.listVoices();
      return json(res, 200, {
        ok: true, app: 'StoryForge', version: VERSION,
        ffmpeg, voices,
        video: VIDEO,
        diskPolicy: 'All storage under F:\\project 3 (source, renders, cache, tools).'
      });
    }

    // ---------- logs ----------
    if (p === '/api/logs' && req.method === 'GET') {
      return json(res, 200, { lines: log.tail(300) });
    }

    // ---------- projects ----------
    if (p === '/api/projects' && req.method === 'GET') {
      return json(res, 200, library.listProjects());
    }
    if (p === '/api/projects' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b.topic && !b.name) return json(res, 400, { error: 'topic or name required' });
      const proj = library.createProject(b.name || (b.topic || 'Short').slice(0, 40), b.topic || '');
      return json(res, 201, proj);
    }
    const projMatch = p.match(/^\/api\/projects\/([\w-]+)(\/[\w-]+)?$/);
    if (projMatch) {
      const pid = projMatch[1];
      const action = projMatch[2] ? projMatch[2].slice(1) : null;
      const proj = library.getProject(pid);
      if (!proj) return json(res, 404, { error: 'project not found' });

      if (!action && req.method === 'GET') return json(res, 200, proj);
      if (!action && req.method === 'DELETE') { library.archiveProject(pid); return json(res, 200, { archived: true, id: pid }); }
      if (!action && req.method === 'PATCH') {
        const b = await readBody(req);
        const updated = library.updateProject(pid, b);
        return json(res, 200, updated);
      }
      if (action === 'restore' && req.method === 'POST') {
        library.restoreProject(pid);
        return json(res, 200, { restored: true, id: pid });
      }
      if (action === 'duplicate') {
        const copy = library.createProject(proj.name + ' (copy)', proj.topic);
        const dup = library.updateProject(copy.id, { idea: proj.idea, script: proj.script, kit: proj.kit, research: proj.research, stage: proj.stage });
        return json(res, 201, dup);
      }
      // pipeline runs
      if (action === 'render' && req.method === 'POST') {
        const b = await readBody(req);
        try {
          const jobId = pipeline.startFullPipeline(proj, { quality: b.quality || 'standard', duration: b.duration });
          return json(res, 202, { jobId });
        } catch (e) {
          return json(res, 409, { error: e.message });
        }
      }
      if (action === 'scene-render' && req.method === 'POST') {
        const b = await readBody(req);
        if (b.sceneIndex === undefined) return json(res, 400, { error: 'sceneIndex required' });
        try {
          const jobId = pipeline.rerenderScene(proj, b.sceneIndex, { quality: b.quality || 'standard' });
          return json(res, 202, { jobId });
        } catch (e) {
          return json(res, 409, { error: e.message });
        }
      }
      // idea regeneration
      if (action === 'ideas' && req.method === 'POST') {
        const ideas = story.generateIdeas(proj.topic, 5);
        return json(res, 200, { ideas });
      }
      // research
      if (action === 'research' && req.method === 'POST') {
        const r = await research.researchTopic(proj.topic || 'blocky animation stories');
        library.updateProject(pid, { research: r });
        return json(res, 200, r);
      }
    }

    // ---------- jobs ----------
    const jobMatch = p.match(/^\/api\/jobs\/([\w-]+)$/);
    if (jobMatch && req.method === 'GET') {
      const job = pipeline.getJob(jobMatch[1]);
      if (!job) return json(res, 404, { error: 'job not found' });
      return json(res, 200, job);
    }

    // ---------- ideas (standalone) ----------
    if (p === '/api/ideas' && req.method === 'POST') {
      const b = await readBody(req);
      const ideas = story.generateIdeas(b.topic || '', b.count || 3);
      return json(res, 200, { ideas });
    }

    // ---------- research (standalone) ----------
    if (p === '/api/research' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b.topic) return json(res, 400, { error: 'topic required' });
      const r = await research.researchTopic(b.topic);
      return json(res, 200, r);
    }

    // ---------- voices ----------
    if (p === '/api/voices' && req.method === 'GET') {
      const voices = await tts.listVoices();
      return json(res, 200, { voices });
    }

    // ---------- plugins ----------
    if (p === '/api/plugins' && req.method === 'GET') {
      return json(res, 200, pluginRegistry.listAll());
    }
    if (p === '/api/plugins/health' && req.method === 'GET') {
      const results = await pluginRegistry.runHealthChecks();
      return json(res, 200, results);
    }
    // working plugin modules (new)
    if (p === '/api/plugins/modules' && req.method === 'GET') {
      return json(res, 200, pluginModules.listAll());
    }
    if (p === '/api/plugins/storyboard' && req.method === 'POST') {
      const b = await readBody(req);
      const proj = library.getProject(b.projectId);
      if (!proj?.script) return json(res, 400, { error: 'project has no script — render once first' });
      const si = Math.min(Math.max(0, b.sceneIndex | 0), proj.script.scenes.length - 1);
      const outFile = path.join(ROOT, '.tmp', proj.id, `board_sc${si}.png`);
      try {
        const r = await pluginModules.storyboardPreview(proj.script.scenes[si], proj.script, outFile);
        return json(res, 200, { file: outFile, rel: `tmp/${proj.id}/board_sc${si}.png`, sceneIndex: si });
      } catch (e) { return json(res, 500, { error: e.message }); }
    }
    if (p === '/api/plugins/export' && req.method === 'POST') {
      const b = await readBody(req);
      const proj = library.getProject(b.projectId);
      const latest = proj?.renders?.[proj.renders.length - 1];
      if (!latest) return json(res, 400, { error: 'no rendered video — render first' });
      const presets = ['tiktok', 'youtube-shorts', 'webm-small', 'gif-preview'];
      const preset = presets.includes(b.preset) ? b.preset : 'tiktok';
      const ext = preset === 'webm-small' ? '.webm' : preset === 'gif-preview' ? '.gif' : '.mp4';
      const outFile = latest.video.replace(/\.(mp4)$/, '_' + preset + ext);
      try {
        const r = await pluginModules.exportPreset(latest.video, outFile, preset);
        return json(res, 200, { ...r, rel: path.basename(outFile) });
      } catch (e) { return json(res, 500, { error: 'export failed: ' + e.message });
      }
    }
    if (p === '/api/plugins/thumbnail' && req.method === 'POST') {
      const b = await readBody(req);
      const proj = library.getProject(b.projectId);
      const latest = proj?.renders?.[proj.renders.length - 1];
      if (!latest) return json(res, 400, { error: 'no rendered video — render first' });
      const outFile = latest.video.replace(/\.mp4$/, '_branded.png');
      try {
        const r = await pluginModules.buildThumbnail(latest.video, b.atSec || 3, b.title || proj.name, outFile);
        return json(res, 200, { ...r, rel: path.basename(outFile) });
      } catch (e) { return json(res, 500, { error: 'thumbnail failed: ' + e.message }); }
    }

    // ---------- Studio Assistant (offline helper) ----------
    if (p === '/api/assistant/chat' && req.method === 'POST') {
      const b = await readBody(req);
      const message = String(b.message || '').slice(0, 1000);
      if (!message.trim()) return json(res, 400, { error: 'message required' });
      // load project context if given (assistant sees only this project's data)
      let context = {};
      if (b.projectId) {
        const proj = library.getProject(String(b.projectId).slice(0, 64));
        if (proj) {
          context = {
            projectId: proj.id,
            topic: proj.topic || null,
            script: proj.script || null,
            kit: proj.kit || null,
            research: proj.research || null
          };
        }
      }
      try {
        const r = await assistant.chat({ message, context, useLLM: Boolean(b.useLLM), history: b.history || [] });
        return json(res, 200, { reply: r.reply, source: r.source });
      } catch (e) {
        return json(res, 500, { error: 'assistant failed: ' + e.message });
      }
    }

    // ---------- YouTube (optional, official API, safe defaults) ----------
    // NOTE: secrets are never returned to the client — only presence flags.
    if (p === '/api/youtube/status' && req.method === 'GET') {
      const cfg = await youtube.getConfig();
      const tokens = await youtube.loadTokens();
      return json(res, 200, {
        configured: Boolean(cfg?.client_id),
        connected: Boolean(tokens?.refresh_token),
        redirectPort: 4318
      });
    }
    if (p === '/api/youtube/connect' && req.method === 'POST') {
      const b = await readBody(req);
      // body may carry new credentials, or be empty to re-run consent with saved config
      let clientId = String(b.client_id || '');
      let clientSecret = String(b.client_secret || '');
      if (!clientId || !clientSecret) {
        const cfg = await youtube.getConfig();
        if (!cfg?.client_id || !cfg?.client_secret) {
          return json(res, 400, { error: 'client_id and client_secret required' });
        }
        clientId = cfg.client_id;
        clientSecret = cfg.client_secret;
      }
      await youtube.saveConfig({ client_id: clientId, client_secret: clientSecret });
      try {
        await youtube.startOAuthFlow(clientId, clientSecret);
        return json(res, 200, { connected: true });
      } catch (e) {
        return json(res, 502, { error: 'OAuth flow failed: ' + e.message });
      }
    }
    if (p === '/api/youtube/disconnect' && req.method === 'POST') {
      youtube.clearTokens();
      return json(res, 200, { connected: false });
    }
    if (p === '/api/youtube/upload' && req.method === 'POST') {
      const b = await readBody(req);
      const proj = library.getProject(b.projectId);
      if (!proj) return json(res, 404, { error: 'project not found' });
      const latest = proj.renders?.[proj.renders.length - 1];
      if (!latest || !fs.existsSync(latest.video)) return json(res, 400, { error: 'no rendered video — render first' });

      // COPPA: explicit choice required, never defaulted
      if (typeof b.madeForKids !== 'boolean') return json(res, 400, { error: 'madeForKids (true/false) is required — COPPA declaration must be explicit' });
      // Public visibility requires double explicit consent from the user
      const privacy = b.privacy || 'private';
      if (privacy === 'public' && !b.forcePublic) return json(res, 400, { error: 'public visibility requires forcePublic: true (explicit confirmation)' });
      if (!b.confirm) return json(res, 400, { error: 'confirm: true required — uploads are never silent' });
      if (!/^(private|unlisted|public)$/.test(privacy)) return json(res, 400, { error: 'privacy must be private|unlisted|public' });

      try {
        const result = await youtube.uploadVideo({
          file: latest.video,
          title: b.title || proj.name,
          description: b.description || '',
          tags: Array.isArray(b.tags) ? b.tags : [],
          privacy,
          forcePublic: Boolean(b.forcePublic),
          madeForKids: b.madeForKids
        });
        // record the upload on the project's render record
        const lib = library.listProjects();
        const rIdx = lib.projects.findIndex(x => x.id === proj.id);
        if (rIdx !== -1) {
          const rNo = lib.projects[rIdx].renders.length - 1;
          lib.projects[rIdx].renders[rNo].upload = {
            ...result, madeForKids: b.madeForKids, privacy, at: new Date().toISOString()
          };
          library.savePublic(lib);
        }
        return json(res, 200, result);
      } catch (e) {
        log.error('youtube', `upload failed: ${e.message}`);
        return json(res, 502, { error: e.message });
      }
    }

    // ---------- media files ----------
    if (req.method === 'GET' && (p.startsWith('/media/'))) {
      // serve output/* and .tmp/* previews safely
      const rel = decodeURIComponent(p.slice('/media/'.length));
      const base = rel.startsWith('tmp/') ? path.join(ROOT, '.tmp') : OUTPUT_DIR;
      const fp = path.join(base, rel.replace(/^tmp\//, '').replace(/\.\./g, ''));
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return serveFile(res, fp);
      return json(res, 404, { error: 'media not found' });
    }

    // ---------- preview single frame ----------
    if (req.method === 'GET' && p.startsWith('/api/preview/')) {
      const rel = decodeURIComponent(p.slice('/api/preview/'.length));
      const fp = path.join(ROOT, '.tmp', rel.replace(/\.\./g, ''));
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return serveFile(res, fp);
      return json(res, 404, { error: 'preview not found' });
    }

    return json(res, 404, { error: 'not found', path: p });
  } catch (e) {
    log.error('server', `${req.method} ${p} → ${e.message}`);
    return json(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  log.success('server', `StoryForge v${VERSION} listening on http://localhost:${PORT}`);
  log.info('server', `Root: ${ROOT} — all storage on F: drive.`);
});

process.on('SIGINT', () => { log.info('server', 'shutting down'); process.exit(0); });
// never let a background job crash the server
process.on('unhandledRejection', (e) => { log.error('server', 'unhandled rejection: ' + (e?.message || e)); });
process.on('uncaughtException', (e) => { log.error('server', 'uncaught exception: ' + (e?.message || e)); });
