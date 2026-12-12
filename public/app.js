'use strict';
/* StoryForge UI app — vanilla JS, no deps. Talks to local server API. */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const state = {
  view: 'library',
  currentProject: null,
  ideas: [],
  selectedIdea: null,
  jobs: new Map(), // jobId → interval
  showArchived: false
};

// ---------- helpers ----------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}

function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.className = ''; }, 4000);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showView(v) {
  state.view = v;
  $$('.view').forEach(el => el.classList.remove('active'));
  $(`#view-${v}`).classList.add('active');
  $$('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
}

function fmtDate(iso) { return iso ? new Date(iso).toLocaleString() : '—'; }

// ---------- health ----------
async function checkHealth() {
  try {
    const h = await api('/api/health');
    const dot = $('#health-dot');
    dot.className = h.ffmpeg?.ok ? 'ok' : 'bad';
    dot.title = h.ffmpeg?.ok ? `ffmpeg OK: ${h.ffmpeg.version}` : 'ffmpeg missing — check tools/';
    return h;
  } catch (e) {
    $('#health-dot').className = 'bad';
    return null;
  }
}

// ---------- library ----------
async function loadProjects() {
  const lib = await api('/api/projects');
  const grid = $('#project-grid');
  grid.innerHTML = '';
  const list = state.showArchived ? [...lib.projects, ...lib.archived] : lib.projects;
  if (!list.length) {
    grid.innerHTML = '<div class="card muted">No projects yet. Hit <b>New Video</b> to start your first short.</div>';
    return;
  }
  for (const p of list) {
    const el = document.createElement('div');
    el.className = 'proj-card';
    const latest = p.renders?.[p.renders.length - 1];
    el.innerHTML = `
      ${latest ? `<img class="thumb" src="/media/${encodeURIComponent(latest.thumbnail.split(/[\\/]output[\\/]/)[1] || '')}" onerror="this.style.display='none'">` : ''}
      <h4>${esc(p.name)}</h4>
      <div class="meta">
        <span>${esc(p.topic || 'no topic')}</span>
        <span>${fmtDate(p.updatedAt)}</span>
        ${p.renders?.length ? `<span>${p.renders.length} render(s)</span>` : ''}
      </div>
      <span class="stage-pill">${p.stage}${p.archivedAt ? ' · archived' : ''}</span>`;
    el.onclick = () => openProject(p.id);
    grid.appendChild(el);
  }
}

// ---------- new video / ideas ----------
async function generateIdeas() {
  const topic = $('#topic-input').value.trim();
  const btn = $('#btn-generate-ideas');
  btn.disabled = true; btn.textContent = 'Generating…';
  try {
    const r = await api('/api/ideas', { method: 'POST', body: { topic, count: 3 } });
    state.ideas = r.ideas;
    renderIdeas(r.ideas);
  } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.textContent = 'Generate ideas';
}

function renderIdeas(ideas) {
  const box = $('#idea-results');
  box.innerHTML = '';
  ideas.forEach((idea, i) => {
    const el = document.createElement('div');
    el.className = 'idea-card';
    const s = idea.scores;
    el.innerHTML = `
      <h4>${esc(idea.title)}</h4>
      <p class="muted">${esc(idea.premise)}</p>
      <div class="scores">
        ${Object.entries(s).map(([k, v]) => `<span class="score">${k.replace(/_/g, ' ')}: <b>${v}/5</b></span>`).join('')}
      </div>
      <p class="muted" style="font-size:11px">${esc(idea.scoring_note)}</p>
      <button class="primary" data-i="${i}">Use this idea →</button>`;
    el.querySelector('button').onclick = () => chooseIdea(i);
    box.appendChild(el);
  });
}

async function chooseIdea(i) {
  const idea = state.ideas[i];
  const topic = $('#topic-input').value.trim() || 'surprise me';
  try {
    const proj = await api('/api/projects', { method: 'POST', body: { name: idea.title.slice(0, 50), topic } });
    toast(`Project created: ${proj.name}`);
    openProject(proj.id);
  } catch (e) { toast(e.message, true); }
}

// ---------- project detail ----------
async function openProject(id) {
  const p = await api(`/api/projects/${id}`);
  state.currentProject = p;
  $('#proj-title').textContent = p.name;
  showView('project');
  setStage('idea');
  renderProjectStages(p);
  // if there's an active job for this project, resume polling
}

function setStage(stage) {
  $$('.stage-btn').forEach(b => b.classList.toggle('active', b.dataset.stage === stage));
  $$('.pstage').forEach(el => el.classList.remove('active'));
  $(`#pstage-${stage}`).classList.add('active');
}

function renderProjectStages(p) {
  // IDEA
  const ideaBox = $('#p-idea');
  if (p.idea) {
    ideaBox.innerHTML = `
      <div class="idea-card selected">
        <h4>${esc(p.idea.title)}</h4>
        <p class="muted">${esc(p.idea.premise)}</p>
        <p class="muted">Arc: ${esc(p.idea.arc)} · Tone: ${esc(p.idea.tone)} · World: ${esc(p.idea.world)}</p>
      </div>
      <button id="btn-regen-ideas" class="ghost">↻ Regenerate ideas</button>`;
    $('#btn-regen-ideas').onclick = async () => {
      const r = await api(`/api/projects/${p.id}/ideas`, { method: 'POST' });
      const updated = r.ideas[0];
      await api(`/api/projects/${p.id}`, { method: 'PATCH', body: { idea: updated, ideas: r.ideas } });
      openProject(p.id);
      toast('New idea chosen — regenerate again for more');
    };
  } else {
    ideaBox.innerHTML = '<p class="muted">No idea yet — render will generate one automatically, or use the Idea Lab.</p>';
  }

  // RESEARCH
  const resBox = $('#p-research');
  if (p.research) renderResearch(p.research, resBox);
  else resBox.innerHTML = '<p class="muted">No research yet.</p>';

  // SCRIPT
  const scriptBox = $('#p-script');
  if (p.script) renderScript(p.script, scriptBox);
  else scriptBox.innerHTML = '<p class="muted">No script yet — run a render to generate, or it appears after stage 1 of rendering.</p>';

  // REVIEW
  const reviewBox = $('#p-review');
  const latest = p.renders?.[p.renders?.length - 1];
  if (latest) renderReview(latest, p, reviewBox);
  else reviewBox.innerHTML = '<p class="muted">No render yet. Go to Render stage.</p>';
}

function renderResearch(r, box) {
  box.innerHTML = `
    <p class="muted">Checked: ${fmtDate(r.checkedAt)} — ${r.results.length} source(s) responded.</p>
    ${r.results.map(s => `
      <div class="source-item ${s.type === 'reference' ? 'fact' : s.type === 'discussion' ? 'uncertain' : 'fiction'}">
        <div class="src-label">${esc(s.type)} · ${esc(s.source)}</div>
        <a href="${esc(s.sourceUrl)}" target="_blank" rel="noopener">${esc(s.sourceUrl)}</a>
        <p>${esc(s.extract || '')}</p>
        <p class="muted" style="font-size:11px">Retrieved: ${fmtDate(s.retrievedAt)} · License: ${esc(s.license)}</p>
      </div>`).join('')}
    <p class="muted" style="margin-top:10px">${esc(r.disclaimer)}</p>`;
}

function renderScript(script, box) {
  const chars = script.characters;
  box.innerHTML = `
    <div class="kit-section">
      <h4>Cast</h4>
      ${[chars.hero, chars.friend].map(c => `
        <div class="source-item">
          <b>${esc(c.name)}</b> (${esc(c.role)}) — ${esc(c.personality)}
          <span class="muted"> · voice: ${esc(c.voice)}</span>
          <div class="palette">
            <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${c.skin};margin:4px 2px" title="skin"></span>
            <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${c.shirt};margin:4px 2px" title="shirt"></span>
            <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${c.pants};margin:4px 2px" title="pants"></span>
            <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${c.hair};margin:4px 2px" title="hair"></span>
          </div>
        </div>`).join('')}
    </div>
    <div class="kit-section">
      <h4>Scenes (${script.scenes.length}) · total ${script.duration}s</h4>
      ${script.scenes.map(sc => `
        <div class="scene-block">
          <div class="sc-head"><span>Scene ${sc.index + 1} · ${esc(sc.beat.replace(/-/g, ' '))}</span><span>${sc.duration.toFixed(1)}s · cam: ${esc(sc.camera)}</span></div>
          <p class="muted">${esc(sc.action)}</p>
          ${(sc.lines || []).map(l => `<div class="dialogue-line"><span class="who">${esc(l.who)}:</span>${esc(l.text)}</div>`).join('')}
        </div>`).join('')}
    </div>`;
}

function renderReview(latest, p, box) {
  const relVideo = latest.video.split(/[\\/]output[\\/]/)[1];
  const relThumb = latest.thumbnail.split(/[\\/]output[\\/]/)[1];
  const kit = p.kit;
  box.innerHTML = `
    <div style="display:flex;gap:20px;flex-wrap:wrap">
      <div>
        <video class="preview-video" controls src="/media/${encodeURIComponent(relVideo)}"></video>
        <img src="/media/${encodeURIComponent(relThumb)}" style="width:160px;border-radius:8px;display:block" alt="thumbnail">
        <p class="muted" style="margin-top:8px">${latest.durationSec?.toFixed?.(1)}s · rendered ${fmtDate(latest.at)}</p>
        <a class="muted" href="/media/${encodeURIComponent(relVideo)}" download>⬇ Download MP4</a>
      </div>
      <div style="flex:1;min-width:280px">
        ${kit ? renderKit(kit) : '<p class="muted">Marketing kit appears after render (see manifest).</p>'}
        ${renderToolsPanel(latest, p)}
        ${renderUploadPanel(latest, p)}
      </div>
    </div>`;
  wireToolsPanel(p);
  wireUploadPanel(p);
}

function renderKit(kit) {
  return `
    <div class="kit-section"><h4>Titles (options to test)</h4>
      ${kit.titles.map(t => `<div class="kit-item"><code>${esc(t)}</code><button data-copy="${esc(t)}">copy</button></div>`).join('')}
    </div>
    <div class="kit-section"><h4>Description</h4>
      <div class="kit-item"><code style="white-space:pre-wrap">${esc(kit.description)}</code><button data-copy="${esc(kit.description)}">copy</button></div>
    </div>
    <div class="kit-section"><h4>Hashtags</h4>
      <div class="kit-item"><code>${esc(kit.hashtags.join(' '))}</code><button data-copy="${esc(kit.hashtags.join(' '))}">copy</button></div>
    </div>
    <div class="kit-section"><h4>Thumbnail concepts</h4>
      ${kit.thumbnailConcepts.map(t => `<p class="muted">• ${esc(t)}</p>`).join('')}
    </div>
    <p class="muted">${esc(kit.honesty.note)}</p>`;
}

// ---------- render flow ----------
async function startRender() {
  const p = state.currentProject;
  if (!p) return;
  const quality = $('#quality-select').value;
  const duration = parseInt($('#duration-input').value, 10) || 30;
  try {
    const r = await api(`/api/projects/${p.id}/render`, { method: 'POST', body: { quality, duration } });
    pollJob(r.jobId);
    $('#render-progress').classList.remove('hidden');
    toast('Render started — you can keep browsing');
  } catch (e) { toast(e.message, true); }
}

function pollJob(jobId) {
  if (state.jobs.has(jobId)) return;
  const iv = setInterval(async () => {
    try {
      const j = await api(`/api/jobs/${jobId}`);
      if (j.status === 'running') {
        const bar = $('#render-bar');
        const lbl = $('#render-stage-label');
        if (bar) bar.style.width = Math.round(j.progress * 100) + '%';
        if (lbl) lbl.textContent = `${j.stage} — ${Math.round(j.progress * 100)}%`;
      } else {
        clearInterval(iv);
        state.jobs.delete(jobId);
        if (j.status === 'done') {
          toast('Render complete! 🎉');
          openProject(j.projectId || state.currentProject.id);
          setStage('review');
        } else {
          toast('Render failed: ' + j.error, true);
        }
      }
    } catch (e) { /* keep polling */ }
  }, 1000);
  state.jobs.set(jobId, iv);
}

// ---------- plugins ----------
async function loadPlugins() {
  const r = await api('/api/plugins');
  const cats = $('#plugin-categories');
  cats.innerHTML = '';
  const catNames = {
    research: '1 · Research, search & trends', strategy: '2 · Ideas, strategy & marketing',
    llm: '3 · LLM / scriptwriting', board: '4 · Storyboarding & references',
    asset: '5 · 3D asset creation', render: '6 · Animation, camera & rendering',
    tts: '7 · Voice, music & SFX', edit: '8 · Editing, captions & export',
    publish: '9 · Publishing & analytics', dev: '10 · Developer productivity'
  };
  for (const [cat, list] of Object.entries(r.providers)) {
    const s = r.summary[cat];
    const el = document.createElement('div');
    el.className = 'plugin-cat';
    el.innerHTML = `
      <h3>${esc(catNames[cat] || cat)}
        <span class="muted" style="font-size:12px;font-weight:400">
          ${s.working} working · ${s.detected} detected · ${s.configOnly} config-only · ${s.research} research
        </span>
      </h3>
      ${list.map(p => `
        <div class="plugin-row">
          <span class="status-pill st-${p.status === 'config-only' ? 'config' : p.status}">${esc(p.status)}</span>
          <div class="plugin-main">
            <div class="p-name">${esc(p.name)}</div>
            <div class="p-meta">
              ${p.cost ? `cost: ${esc(p.cost)} · ` : ''}${p.credentials ? `credentials: ${esc(p.credentials)} · ` : ''}local: ${p.local ? 'yes' : 'network'}
            </div>
            <div class="p-verify">${esc(p.verification)}</div>
            <div class="p-meta"><a href="${esc(p.source)}" target="_blank" rel="noopener" style="color:var(--info)">${esc(p.source)}</a> · license: ${esc(p.license)}</div>
          </div>
        </div>`).join('')}`;
    cats.appendChild(el);
  }
}

// ---------- logs ----------
async function loadLogs() {
  const r = await api('/api/logs');
  const box = $('#log-list');
  box.innerHTML = r.lines.map(l =>
    `<div class="log-line ${l.level}"><span class="lv">[${l.t.slice(11, 19)}] [${l.level}] [${l.tag}]</span> <span class="msg">${esc(l.msg)}</span></div>`
  ).join('');
  box.scrollTop = box.scrollHeight;
}

// ---------- YouTube settings ----------
async function loadYouTubeStatus() {
  try {
    const st = await api('/api/youtube/status');
    renderYouTubeSetup(st);
  } catch (e) {
    $('#yt-setup').innerHTML = `<p class="muted">YouTube status unavailable: ${esc(e.message)}</p>`;
  }
}

function renderYouTubeSetup(st) {
  const box = $('#yt-setup');
  if (st.connected) {
    box.innerHTML = `
      <div class="source-item fact"><div class="src-label">connected</div>
        <p>Your Google account is linked (offline refresh token stored, DPAPI-encrypted). Uploads from the Review stage will work.</p></div>
      <div style="margin-top:12px"><button id="btn-yt-disconnect" class="ghost">Disconnect account</button></div>`;
    $('#btn-yt-disconnect').onclick = async () => {
      try {
        await api('/api/youtube/disconnect', { method: 'POST' });
        toast('YouTube disconnected');
        loadYouTubeStatus();
      } catch (e) { toast(e.message, true); }
    };
    return;
  }
  if (st.configured) {
    box.innerHTML = `
      <div class="source-item uncertain"><div class="src-label">configured, not connected</div>
        <p>OAuth client saved. Finish connecting so your browser can authorize StoryForge.</p></div>
      <div style="margin-top:12px"><button id="btn-yt-connect" class="primary">Connect Google account</button>
      <button id="btn-yt-disconnect" class="ghost">Forget setup</button></div>`;
    wireConnect({ reconnect: false });
    return;
  }
  box.innerHTML = `
    <ol style="margin:8px 0 12px 20px;line-height:1.8">
      <li>Google Cloud Console → enable <b>YouTube Data API v3</b></li>
      <li>Create OAuth client ID (<b>Desktop app</b>)</li>
      <li>Enable test user + scope <code>youtube.upload</code></li>
    </ol>
    <div class="yt-form">
      <label>Client ID<input id="yt-client-id" type="text" placeholder="xxxxx.apps.googleusercontent.com"></label>
      <label>Client secret<input id="yt-client-secret" type="password" placeholder="paste secret"></label>
      <button id="btn-yt-connect" class="primary">Save & Connect</button>
    </div>
    <p class="muted" style="margin-top:8px">Secrets go to DPAPI-encrypted storage on this machine only — never in git, logs, or plain files. A browser tab opens for Google consent (localhost:4318).</p>`;
  wireConnect({ reconnect: true });
}

function wireConnect({ reconnect }) {
  const btn = $('#btn-yt-connect');
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = 'Waiting for Google consent…';
    try {
      const body = reconnect
        ? {}
        : { client_id: $('#yt-client-id').value.trim(), client_secret: $('#yt-client-secret').value.trim() };
      if (reconnect && (!body.client_id || !body.client_secret)) throw new Error('Client ID and secret required');
      await api('/api/youtube/connect', { method: 'POST', body });
      toast('YouTube connected ✅');
      loadYouTubeStatus();
    } catch (e) {
      toast(e.message, true);
      loadYouTubeStatus();
    }
    btn.disabled = false;
  };
}

// ---------- upload flow (Review & Publish stage) ----------
function renderUploadPanel(latest, p) {
  const kit = p.kit;
  const uploaded = latest.upload;
  if (uploaded) {
    return `
      <div class="kit-section"><h4>Uploaded to YouTube</h4>
        <div class="source-item fact"><div class="src-label">${esc(uploaded.privacy)} · made for kids: ${uploaded.madeForKids ? 'yes' : 'no'}</div>
          <a href="${esc(uploaded.url)}" target="_blank" rel="noopener">${esc(uploaded.url)}</a>
          <p class="muted" style="font-size:11px">uploaded ${fmtDate(uploaded.at)}</p></div>
      </div>`;
  }
  return `
    <div class="kit-section"><h4>Next step — YouTube upload (optional)</h4>
      <p class="muted">Official YouTube Data API v3. Uploads default to <b>private</b>. Requires your Google Cloud OAuth client — <a href="#" id="lnk-goto-settings">Settings → YouTube</a>.</p>
      <div class="yt-upload-form">
        <label>Title<input id="up-title" type="text" value="${esc(kit?.recommendedTitle || p.name)}" maxlength="100"></label>
        <label>Description<textarea id="up-desc" rows="5">${esc(kit?.description || '')}</textarea></label>
        <label>Tags<input id="up-tags" type="text" value="${esc((kit?.tags || []).join(', '))}"></label>
        <label>Privacy
          <select id="up-privacy">
            <option value="private" selected>Private (recommended)</option>
            <option value="unlisted">Unlisted</option>
            <option value="public">Public</option>
          </select>
        </label>
        <label class="chk"><input id="up-kids" type="radio" name="mfk" value="yes"> Made for kids (COPPA — pick if content appeals to children)</label>
        <label class="chk"><input id="up-notkids" type="radio" name="mfk" value="no"> Not made for kids</label>
        <label class="chk"><input id="up-confirm" type="checkbox"> I reviewed the video + metadata above and want to upload it now</label>
        <button id="btn-upload" class="primary">⬆ Upload to YouTube</button>
        <div id="upload-status"></div>
      </div>
    </div>`;
}

// ---------- plugin tools (export, thumbnail, storyboard) ----------
function renderToolsPanel(latest, p) {
  const relThumb = latest.thumbnail.split(/[\\/]output[\\/]/)[1];
  const relVideo = latest.video.split(/[\\/]output[\\/]/)[1];
  return `
    <div class="kit-section"><h4>Export presets (one click)</h4>
      <div class="tool-row">
        <button class="chip big" data-export="tiktok">TikTok MP4</button>
        <button class="chip big" data-export="youtube-shorts">YouTube Shorts</button>
        <button class="chip big" data-export="webm-small">WebM (small)</button>
        <button class="chip big" data-export="gif-preview">GIF preview</button>
      </div>
      <div id="export-status" class="muted" style="font-size:12px;margin-top:6px"></div>
    </div>
    <div class="kit-section"><h4>Branded thumbnail</h4>
      <div class="tool-row">
        <input id="thumb-title" type="text" placeholder="${esc(p.name)}" value="${esc(p.kit?.recommendedTitle || p.name)}" style="flex:1">
        <button class="chip big" id="btn-brand-thumb">Generate</button>
      </div>
      <div id="thumb-status" class="muted" style="font-size:12px;margin-top:6px"></div>
      <img id="branded-thumb" style="max-width:180px;border-radius:8px;display:none;margin-top:8px">
    </div>
    <div class="kit-section"><h4>Storyboard preview (per scene)</h4>
      <div class="tool-row">
        <select id="board-scene" style="flex:1">
          ${(p.script?.scenes || []).map((s, i) => `<option value="${i}">Scene ${i + 1} — ${esc(s.beat.replace(/-/g, ' '))}</option>`).join('')}
        </select>
        <button class="chip big" id="btn-board">Preview</button>
      </div>
      <div id="board-status" class="muted" style="font-size:12px;margin-top:6px"></div>
      <img id="board-img" style="max-width:180px;border-radius:8px;display:none;margin-top:8px">
    </div>`;
}

function wireToolsPanel(p) {
  // exports
  $$('.tool-row [data-export]').forEach(btn => {
    btn.onclick = async () => {
      const status = $('#export-status');
      btn.disabled = true;
      status.textContent = 'exporting ' + btn.dataset.export + '…';
      try {
        const r = await api('/api/plugins/export', { method: 'POST', body: { projectId: p.id, preset: btn.dataset.export } });
        status.innerHTML = `✅ saved: <a href="/media/${encodeURIComponent(r.rel)}" download>${esc(r.rel)}</a>`;
        toast('Export ready: ' + r.rel);
      } catch (e) { status.textContent = '❌ ' + e.message; toast(e.message, true); }
      btn.disabled = false;
    };
  });
  // branded thumbnail
  const btnThumb = $('#btn-brand-thumb');
  if (btnThumb) btnThumb.onclick = async () => {
    const status = $('#thumb-status');
    btnThumb.disabled = true;
    status.textContent = 'building thumbnail…';
    try {
      const r = await api('/api/plugins/thumbnail', { method: 'POST', body: { projectId: p.id, title: $('#thumb-title').value, atSec: 4 } });
      const img = $('#branded-thumb');
      img.src = '/media/' + encodeURIComponent(r.rel);
      img.style.display = 'block';
      status.innerHTML = `✅ <a href="/media/${encodeURIComponent(r.rel)}" download>download ${esc(r.rel)}</a>`;
    } catch (e) { status.textContent = '❌ ' + e.message; }
    btnThumb.disabled = false;
  };
  // storyboard
  const btnBoard = $('#btn-board');
  if (btnBoard) btnBoard.onclick = async () => {
    const status = $('#board-status');
    btnBoard.disabled = true;
    status.textContent = 'rendering preview frame…';
    try {
      const r = await api('/api/plugins/storyboard', { method: 'POST', body: { projectId: p.id, sceneIndex: parseInt($('#board-scene').value, 10) } });
      const img = $('#board-img');
      img.src = '/api/preview/' + encodeURIComponent(r.rel.replace(/^tmp\//, ''));
      img.style.display = 'block';
      status.textContent = '✅ preview ready';
    } catch (e) { status.textContent = '❌ ' + e.message; }
    btnBoard.disabled = false;
  };
}

function wireUploadPanel(p) {
  const goto = $('#lnk-goto-settings');
  if (goto) goto.onclick = (e) => { e.preventDefault(); showView('settings'); };
  const btn = $('#btn-upload');
  if (!btn) return;
  btn.onclick = async () => {
    const status = $('#upload-status');
    const kidsRadio = document.querySelector('input[name="mfk"]:checked');
    if (!kidsRadio) { toast('Choose "made for kids" (yes/no) first — COPPA requires an explicit choice', true); return; }
    if (!$('#up-confirm').checked) { toast('Check the review confirmation box first', true); return; }
    const privacy = $('#up-privacy').value;
    if (privacy === 'public' && !window.confirm('Upload as PUBLIC? The video will be visible to everyone. OK to continue.')) return;

    btn.disabled = true; btn.textContent = 'Uploading…';
    status.textContent = 'Uploading (resumable)…';
    try {
      const r = await api('/api/youtube/upload', {
        method: 'POST',
        body: {
          projectId: p.id,
          title: $('#up-title').value.trim(),
          description: $('#up-desc').value,
          tags: $('#up-tags').value.split(',').map(s => s.trim()).filter(Boolean),
          privacy,
          forcePublic: privacy === 'public',
          madeForKids: kidsRadio.value === 'yes',
          confirm: true
        }
      });
      toast('Uploaded to YouTube ✅');
      status.innerHTML = `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a> (private — review it there)`;
      const fresh = await api(`/api/projects/${p.id}`);
      state.currentProject = fresh;
      renderProjectStages(fresh);
    } catch (e) {
      toast(e.message, true);
      status.textContent = 'Upload failed: ' + e.message;
      btn.disabled = false; btn.textContent = '⬆ Upload to YouTube';
    }
  };
}

// ---------- Studio Assistant ----------
const assistant = {
  open: false,
  messages: []
};

function toggleAssistant(force) {
  const panel = $('#assistant-panel');
  const show = force !== undefined ? force : !assistant.open;
  assistant.open = show;
  panel.classList.toggle('hidden', !show);
  $('#assistant-fab').classList.toggle('active', show);
  if (show && !assistant.messages.length) {
    addAssistantMsg('assistant', 'Hey! I\'m the Studio Assistant — offline, and I can see the project you have open. Ask me for topic ideas, a script review, research summaries, or help with anything in the app. Nothing you type leaves this machine.');
  }
  if (show) $('#assistant-input').focus();
}

function addAssistantMsg(role, text) {
  assistant.messages.push({ role, text });
  renderAssistantMsgs();
}

function renderAssistantMsgs() {
  const box = $('#assistant-messages');
  box.innerHTML = assistant.messages.map(m => `
    <div class="amsg ${m.role}">
      <div class="abubble">${formatAssistantText(m.text)}</div>
    </div>`).join('');
  box.scrollTop = box.scrollHeight;
}

function formatAssistantText(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/^- /gm, '• ')
    .replace(/\n/g, '<br>');
}

async function sendAssistantMsg(text) {
  const msg = String(text || '').trim();
  if (!msg) return;
  addAssistantMsg('user', msg);
  $('#assistant-input').value = '';
  const thinking = addAssistantThinking();
  try {
    const body = { message: msg };
    if (state.currentProject) body.projectId = state.currentProject.id;
    const r = await api('/api/assistant/chat', { method: 'POST', body });
    $('#assistant-source').textContent = r.source === 'local' ? 'local' : r.source;
    thinking.remove();
    addAssistantMsg('assistant', r.reply);
  } catch (e) {
    thinking.remove();
    addAssistantMsg('assistant', 'I hit an error: ' + e.message);
  }
}

function addAssistantThinking() {
  const box = $('#assistant-messages');
  const el = document.createElement('div');
  el.className = 'amsg assistant thinking';
  el.innerHTML = '<div class="abubble">…</div>';
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
  return el;
}

// ---------- settings ----------
function renderSettings(h) {
  $('#privacy-view').innerHTML = `
    <div class="source-item fact"><div class="src-label">stays local</div>
      <p>Project data, scripts, frames, renders, thumbnails, logs, FFmpeg, all under <code>F:\project 3</code>. Voice synthesis (SAPI), music/SFX synthesis, 3D rasterization: your CPU, offline.</p></div>
    <div class="source-item uncertain"><div class="src-label">leaves machine only if you use it</div>
      <p>Research fetches (Wikipedia/DDG/HN/Reddit) when you click "Research". Optional LLM providers (if you configure keys). YouTube upload (only after your OAuth setup + explicit confirm).</p></div>
    <div class="source-item fiction"><div class="src-label">never</div>
      <p>Telemetry/stats. There is none. No account. No cloud storage.</p></div>`;
}

// ---------- wire up ----------
function init() {
  $$('#nav button').forEach(b => b.onclick = () => {
    const v = b.dataset.view;
    if (v === 'library') loadProjects();
    if (v === 'plugins') loadPlugins();
    if (v === 'logs') loadLogs();
    showView(v);
  });
  $('#btn-new-from-lib').onclick = () => showView('new');
  $('#btn-generate-ideas').onclick = generateIdeas;
  $('#btn-surprise').onclick = () => { $('#topic-input').value = ''; generateIdeas(); };
  $('#topic-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') generateIdeas(); });
  $('#btn-back').onclick = () => { showView('library'); loadProjects(); };
  $('#btn-toggle-archived').onclick = () => {
    state.showArchived = !state.showArchived;
    $('#btn-toggle-archived').textContent = state.showArchived ? 'Hide archived' : 'Show archived';
    loadProjects();
  };
  $('#btn-render').onclick = startRender;
  $('#btn-run-research').onclick = async () => {
    const p = state.currentProject;
    if (!p) return;
    $('#p-research').innerHTML = '<p class="muted">Researching…</p>';
    try {
      const r = await api(`/api/projects/${p.id}/research`, { method: 'POST' });
      renderResearch(r, $('#p-research'));
    } catch (e) { toast(e.message, true); }
  };
  $$('.stage-btn').forEach(b => b.onclick = () => setStage(b.dataset.stage));
  $('#btn-plugin-health').onclick = async () => {
    const r = await api('/api/plugins/health');
    toast(r.map(x => `${x.id}: ${x.ok ? 'OK' : 'MISSING'}`).join(' · '));
  };

  // copy buttons (event delegation)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-copy]');
    if (!btn) return;
    navigator.clipboard.writeText(btn.dataset.copy).then(() => toast('Copied'));
  });

  // assistant
  $('#assistant-fab').onclick = () => toggleAssistant();
  $('#assistant-close').onclick = () => toggleAssistant(false);
  $('#assistant-send').onclick = () => sendAssistantMsg($('#assistant-input').value);
  $('#assistant-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendAssistantMsg($('#assistant-input').value); });
  $$('#assistant-chips .chip').forEach(c => c.onclick = () => sendAssistantMsg(c.dataset.q));

  checkHealth().then(renderSettings);
  loadYouTubeStatus();
  loadProjects();
  setInterval(() => { if (state.view === 'logs') loadLogs(); }, 4000);
}

document.addEventListener('DOMContentLoaded', init);
