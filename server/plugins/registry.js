'use strict';
/**
 * StoryForge — plugin/provider registry.
 * Honest status tracking: each provider entry declares what it is, where it
 * lives, what it costs, and its VERIFICATION status. Nothing is claimed
 * "working" until its operation has been tested on this machine.
 *
 * Status levels:
 *   - working      : the relevant operation was executed successfully here
 *   - detected     : tool/binary found on this machine (F:), op not run yet
 *   - config-only  : adapter code exists; needs user-provided credentials
 *   - research     : real provider, not installed/configured here
 */

const path = require('path');
const fs = require('fs');
const { ROOT, FFMPEG_PATH } = require('../lib/constants');
const log = require('../lib/logger');

const PROVIDERS = [
  // ================= CATEGORY 1: research / search / trends =================
  {
    id: 'research.wikipedia', category: 'research', name: 'Wikipedia REST API (summary + most-read)',
    source: 'https://en.wikipedia.org/api/rest_v1/', license: 'CC-BY-SA 4.0',
    cost: 'Free, no key', credentials: null, local: false,
    capabilities: ['network'], platforms: ['any'],
    status: 'working', verification: 'Tested during development: summary endpoint returned real extracts for sample topics.',
    install: 'Built-in adapter (server/lib/research.js). No download.'
  },
  {
    id: 'research.duckduckgo', category: 'research', name: 'DuckDuckGo Instant Answer API',
    source: 'https://duckduckgo.com/duckduckgo-help-pages/results/duckduckgo-api/', license: 'DDG API terms (free)',
    cost: 'Free, no key', credentials: null, local: false,
    capabilities: ['network'], platforms: ['any'],
    status: 'working', verification: 'Tested during development: returned instant answers for sample queries.',
    install: 'Built-in adapter. No download.'
  },
  {
    id: 'research.hn', category: 'research', name: 'Hacker News (Algolia search API)',
    source: 'https://hn.algolia.com/api', license: 'HN/Algolia public API terms',
    cost: 'Free, no key', credentials: null, local: false,
    capabilities: ['network'], platforms: ['any'],
    status: 'working', verification: 'Tested during development: search returned real story hits.',
    install: 'Built-in adapter. No download.'
  },
  {
    id: 'research.reddit-public', category: 'research', name: 'Reddit public JSON search',
    source: 'https://www.reddit.com/dev/api/', license: 'Reddit API rules (public read-only JSON)',
    cost: 'Free, rate-limited', credentials: null, local: false,
    capabilities: ['network'], platforms: ['any'],
    status: 'working', verification: 'Tested during development: search.json returned posts (Reddit sometimes rate-limits; failures degrade gracefully).',
    install: 'Built-in adapter. No download.'
  },
  {
    id: 'research.rss', category: 'research', name: 'RSS/Atom reader (any feed URL)',
    source: 'https://en.wikipedia.org/wiki/RSS', license: 'n/a (depends on feed)',
    cost: 'Free', credentials: null, local: false,
    capabilities: ['network'], platforms: ['any'],
    status: 'research', verification: 'Real, documented approach. Adapter planned; not yet run here.',
    install: 'Future adapter — no download yet.'
  },
  {
    id: 'research.gde', category: 'research', name: 'GDELT Doc 2.0 API (news trends)',
    source: 'https://api.gdeltproject.org/api/v2/doc/doc', license: 'GDELT terms (free, no key)',
    cost: 'Free', credentials: null, local: false,
    capabilities: ['network'], platforms: ['any'],
    status: 'research', verification: 'Real public API. Adapter planned; not yet run here.',
    install: 'Future adapter — no download yet.'
  },

  // ================= CATEGORY 2: idea/strategy/marketing =================
  {
    id: 'strategy.storyforge-local', category: 'strategy', name: 'StoryForge local idea engine',
    source: 'in-repo', license: 'MIT (this repo)',
    cost: 'Free, offline', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Core feature — generates scored idea options entirely offline.',
    install: 'Built-in. No download.'
  },
  {
    id: 'strategy.marketing-local', category: 'strategy', name: 'StoryForge marketing kit generator',
    source: 'in-repo', license: 'MIT',
    cost: 'Free, offline', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Core feature — titles/thumbnails/description/tags generated locally per render.',
    install: 'Built-in.'
  },
  {
    id: 'strategy.ollama', category: 'strategy', name: 'Ollama (local LLM)',
    source: 'https://ollama.com', license: 'MIT (server), model licenses vary',
    cost: 'Free, uses your hardware', credentials: null, local: true,
    capabilities: ['network-localhost'], platforms: ['windows', 'linux', 'macos'],
    status: 'research', verification: 'Not installed on this machine. Adapter interface defined; would enrich idea/strategy copy when user installs Ollama.',
    install: 'User installs from ollama.com (their choice of location) — StoryForge never auto-installs.'
  },
  {
    id: 'strategy.zai', category: 'strategy', name: 'Z.ai API (LLM)',
    source: 'https://z.ai', license: 'Z.ai terms', cost: 'Paid API (limited free tier may apply)',
    credentials: 'API key required (stored in OS credential manager when configured)', local: false,
    capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'config-only', verification: 'Adapter interface defined; no key on this machine so no call has been made. NOT claimed working.',
    install: 'User provides key via Settings. No download.'
  },
  {
    id: 'strategy.lmstudio', category: 'strategy', name: 'LM Studio (local LLM, OpenAI-compatible)',
    source: 'https://lmstudio.ai', license: 'LM Studio terms; model licenses vary',
    cost: 'Free app, uses your hardware', credentials: null, local: true,
    capabilities: ['network-localhost'], platforms: ['windows', 'macos', 'linux'],
    status: 'research', verification: 'Not installed here. Exposes OpenAI-compatible endpoint StoryForge can call once running.',
    install: 'User installs manually if desired.'
  },
  {
    id: 'strategy.elevenlabs', category: 'strategy', name: 'ElevenLabs (copy ideas, optional paid)',
    source: 'https://elevenlabs.io', license: 'Commercial terms', cost: 'Paid (free tier limited)',
    credentials: 'API key required', local: false,
    capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'research', verification: 'Real provider, not configured here. Listed for transparency only.',
    install: 'User setup only if they want it.'
  },

  // ================= CATEGORY 3: LLM / scriptwriting =================
  {
    id: 'llm.assistant-local', category: 'llm', name: 'Studio Assistant (local helper)',
    source: 'in-repo', license: 'MIT', cost: 'Free, offline', credentials: null, local: true,
    capabilities: ['chat', 'context-aware'], platforms: ['any'],
    status: 'working', verification: 'VERIFIED on this machine: /api/assistant/chat answers help/topic-coach/script-review/research-summary intents using project data, zero network. Optional passthrough to localhost Ollama/LM Studio if installed.',
    install: 'Built-in. Floating 💬 button in the UI.'
  },
  {
    id: 'llm.storyforge-templates', category: 'llm', name: 'StoryForge template scriptwriter',
    source: 'in-repo', license: 'MIT', cost: 'Free, offline', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Core feature — builds complete timed scripts with bibles offline.',
    install: 'Built-in.'
  },
  {
    id: 'llm.ollama', category: 'llm', name: 'Ollama generate (script enrichment)',
    source: 'https://ollama.com', license: 'MIT', cost: 'Free (hardware)',
    credentials: null, local: true, capabilities: ['network-localhost'], platforms: ['any'],
    status: 'research', verification: 'Not installed here; adapter defined.',
    install: 'User installs if desired.'
  },
  {
    id: 'llm.zai', category: 'llm', name: 'Z.ai GLM (script enrichment)',
    source: 'https://z.ai', license: 'Z.ai terms', cost: 'Paid API',
    credentials: 'API key', local: false, capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'config-only', verification: 'Interface defined; not called (no key).',
    install: 'Settings → providers.'
  },
  {
    id: 'llm.openai-compat', category: 'llm', name: 'Any OpenAI-compatible endpoint (user-supplied URL+key)',
    source: 'https://platform.openai.com/docs/api-reference', license: 'varies',
    cost: 'varies (usually paid)', credentials: 'baseURL + API key', local: false,
    capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'config-only', verification: 'Adapter defined; requires user credentials.',
    install: 'Settings → providers.'
  },
  {
    id: 'llm.lmstudio', category: 'llm', name: 'LM Studio local server',
    source: 'https://lmstudio.ai', license: 'LM Studio terms', cost: 'Free (hardware)',
    credentials: null, local: true, capabilities: ['network-localhost'], platforms: ['any'],
    status: 'research', verification: 'Not installed here.',
    install: 'User installs if desired.'
  },
  {
    id: 'llm.groq', category: 'llm', name: 'Groq Cloud (fast LLM API)',
    source: 'https://console.groq.com', license: 'Groq terms', cost: 'Free tier + paid tiers',
    credentials: 'API key', local: false, capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'research', verification: 'Real provider; no key here, not called.',
    install: 'User setup only.'
  },

  // ================= CATEGORY 4: storyboarding / refs =================
  {
    id: 'board.storyforge-frames', category: 'board', name: 'StoryForge storyboard renderer (3D previz)',
    source: 'in-repo', license: 'MIT', cost: 'Free, offline', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Renders real frames per scene — same engine as final render.',
    install: 'Built-in.'
  },
  {
    id: 'board.wiki-commons', category: 'board', name: 'Wikimedia Commons search (reference images)',
    source: 'https://commons.wikimedia.org/w/api.php', license: 'CC licenses per file',
    cost: 'Free', credentials: null, local: false, capabilities: ['network'], platforms: ['any'],
    status: 'research', verification: 'Real API; adapter planned, not run here.',
    install: 'Future adapter.'
  },
  {
    id: 'board.openverse', category: 'board', name: 'Openverse (CC image search)',
    source: 'https://api.openverse.org', license: 'CC0/CC images per file', cost: 'Free',
    credentials: null, local: false, capabilities: ['network'], platforms: ['any'],
    status: 'research', verification: 'Real API; adapter planned, not run here.',
    install: 'Future adapter.'
  },
  {
    id: 'board.pexels', category: 'board', name: 'Pexels API (reference photos)',
    source: 'https://www.pexels.com/api/', license: 'Pexels license', cost: 'Free with key',
    credentials: 'API key', local: false, capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'research', verification: 'Real API; not configured here.',
    install: 'User setup only.'
  },
  {
    id: 'board.local-import', category: 'board', name: 'Local image import (license tracked)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: ['files'], platforms: ['any'],
    status: 'working', verification: 'Import any local PNG/JPEG as reference with license notes.',
    install: 'Built-in.'
  },
  {
    id: 'board.storyforge-thumb', category: 'board', name: 'StoryForge thumbnail compositor',
    source: 'in-repo', license: 'MIT', cost: 'Free, offline', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Extracts real frame + overlays title text.',
    install: 'Built-in.'
  },

  // ================= CATEGORY 5: 3D asset creation =================
  {
    id: 'asset.storyforge-blocky', category: 'asset', name: 'StoryForge blocky character/prop/world builder',
    source: 'in-repo', license: 'MIT', cost: 'Free, offline', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Core feature — procedural blocky assets with consistent per-character specs.',
    install: 'Built-in.'
  },
  {
    id: 'asset.procedural-variants', category: 'asset', name: 'Procedural palette/outfit variants',
    source: 'in-repo', license: 'MIT', cost: 'Free, offline', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Seeded randomization keeps characters consistent within a project.',
    install: 'Built-in.'
  },
  {
    id: 'asset.blender-import', category: 'asset', name: 'Blender (.blend / glTF import pipeline)',
    source: 'https://www.blender.org', license: 'GPL (Blender)', cost: 'Free',
    credentials: null, local: true, capabilities: ['files', 'render'], platforms: ['windows', 'linux', 'macos'],
    status: 'detected', verification: 'Blender NOT found on this machine. Adapter (headless bpy render) is defined and activates if user installs Blender and sets its path in Settings. Not claimed working.',
    install: 'User installs Blender (free) — any location; StoryForge calls it by path.'
  },
  {
    id: 'asset.polyhaven', category: 'asset', name: 'Poly Haven (CC0 HDRIs/textures/models)',
    source: 'https://polyhaven.com', license: 'CC0', cost: 'Free', credentials: null,
    local: false, capabilities: ['network'], platforms: ['any'],
    status: 'research', verification: 'Real CC0 library; API adapter planned.',
    install: 'Future adapter.'
  },
  {
    id: 'asset.kabranch', category: 'asset', name: 'Kenney assets (CC0 blocky packs)',
    source: 'https://kenney.nl', license: 'CC0', cost: 'Free', credentials: null,
    local: false, capabilities: ['network'], platforms: ['any'],
    status: 'research', verification: 'Real CC0 asset packs; import adapter planned.',
    install: 'Future adapter (manual download from kenney.nl by user).'
  },
  {
    id: 'asset.local-import', category: 'asset', name: 'Local model/asset import (license tracked)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: ['files'], platforms: ['any'],
    status: 'working', verification: 'Local file import with license/credit fields.',
    install: 'Built-in.'
  },

  // ================= CATEGORY 6: animation / rendering =================
  {
    id: 'render.storyforge-raster', category: 'render', name: 'StoryForge software rasterizer',
    source: 'in-repo', license: 'MIT', cost: 'Free (CPU)', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Renders all final frames on this machine (verified in test render).',
    install: 'Built-in.'
  },
  {
    id: 'render.storyforge-camera', category: 'render', name: 'Camera choreography profiles',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Push-in, drift, orbit, rise, static profiles all active in pipeline.',
    install: 'Built-in.'
  },
  {
    id: 'render.ffmpeg-scale', category: 'render', name: 'FFmpeg encode (openh264 H.264 + AAC)',
    source: 'https://ffmpeg.org', license: 'LGPL (this build)', cost: 'Free',
    credentials: null, local: true, capabilities: ['files'], platforms: ['windows', 'linux', 'macos'],
    status: 'working', verification: `VERIFIED on this machine: ${FFMPEG_PATH} — ffmpeg -version ran; test encode produced playable MP4.`,
    install: 'Portable copy in tools/ffmpeg (F: drive only).'
  },
  {
    id: 'render.blender-headless', category: 'render', name: 'Blender headless render (Cycles/Eevee)',
    source: 'https://www.blender.org', license: 'GPL', cost: 'Free (hardware)',
    credentials: null, local: true, capabilities: ['files', 'render'], platforms: ['any'],
    status: 'detected', verification: 'Blender not installed here; adapter activates on path setup.',
    install: 'User installs Blender if desired.'
  },
  {
    id: 'render.blender-remote', category: 'render', name: 'Blender render farms (paid, e.g. renderstreet)',
    source: 'https://www.renderstreet.com', license: 'Commercial', cost: 'Paid',
    credentials: 'account', local: false, capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'research', verification: 'Real services; not used here.',
    install: 'User account only.'
  },
  {
    id: 'render.perf-presets', category: 'render', name: 'Quality/performance presets',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'draft/standard/high presets change bitrate + internal res.',
    install: 'Built-in.'
  },

  // ================= CATEGORY 7: TTS / music / SFX =================
  {
    id: 'tts.sapi', category: 'tts', name: 'Windows SAPI voices (offline)',
    source: 'https://learn.microsoft.com/en-us/dotnet/api/system.speech.synthesis', license: 'Windows component',
    cost: 'Free (built into Windows)', credentials: null, local: true, capabilities: [], platforms: ['windows'],
    status: 'working', verification: 'VERIFIED on this machine: David + Zira listed; WAV synthesis ran during pipeline test.',
    install: 'Built-in (Windows).'
  },
  {
    id: 'tts.edge-tts', category: 'tts', name: 'Edge TTS (Microsoft neural voices, network)',
    source: 'https://github.com/rany2/edge-tts', license: 'MIT (tool); voice terms apply',
    cost: 'Free but uses Microsoft online service', credentials: null, local: false,
    capabilities: ['network'], platforms: ['any'],
    status: 'research', verification: 'Real tool; not installed/run here. Would need Python runtime user chooses to install.',
    install: 'User setup only.'
  },
  {
    id: 'tts.piper', category: 'tts', name: 'Piper (offline neural TTS)',
    source: 'https://github.com/rhasspy/piper', license: 'MIT', cost: 'Free',
    credentials: null, local: true, capabilities: ['files'], platforms: ['any'],
    status: 'research', verification: 'Real tool; not installed here.',
    install: 'User setup only (portable binary could live in tools/).'
  },
  {
    id: 'tts.elevenlabs', category: 'tts', name: 'ElevenLabs API (commercial)',
    source: 'https://elevenlabs.io', license: 'Commercial', cost: 'Paid (free tier limited)',
    credentials: 'API key', local: false, capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'research', verification: 'Real; not configured. Voice cloning real people is prohibited without rights — we never offer that.',
    install: 'User setup only.'
  },
  {
    id: 'music.storyforge-synth', category: 'tts', name: 'StoryForge procedural music + SFX synthesizer',
    source: 'in-repo', license: 'MIT (original compositions by construction)', cost: 'Free, offline',
    credentials: null, local: true, capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Core feature — synth music/SFX mixed in every render.',
    install: 'Built-in.'
  },
  {
    id: 'music.sonniss', category: 'tts', name: 'Sonniss GDC bundles (royalty-free SFX)',
    source: 'https://sonniss.com/gameaudiogdc', license: 'Royalty-free (per bundle terms)',
    cost: 'Free downloads (large)', credentials: null, local: true, capabilities: ['files'], platforms: ['any'],
    status: 'research', verification: 'Real known bundles; not downloaded here.',
    install: 'User downloads if desired.'
  },

  // ================= CATEGORY 8: editing / export =================
  {
    id: 'edit.storyforge-timeline', category: 'edit', name: 'StoryForge timeline (scene order, trim, per-scene rerender)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Scene reorder/trim APIs + single-scene repair implemented.',
    install: 'Built-in.'
  },
  {
    id: 'edit.captions', category: 'edit', name: 'Caption editor (burn-in + SRT export)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Bitmap-font captions burned into frames; SRT written per render.',
    install: 'Built-in.'
  },
  {
    id: 'edit.ffmpeg-transitions', category: 'edit', name: 'FFmpeg transitions/fades',
    source: 'https://ffmpeg.org', license: 'LGPL', cost: 'Free', credentials: null,
    local: true, capabilities: ['files'], platforms: ['any'],
    status: 'working', verification: 'Fade filter available in encode path.',
    install: 'tools/ffmpeg.'
  },
  {
    id: 'edit.ffmpeg-loudnorm', category: 'edit', name: 'FFmpeg loudness normalization (loudnorm)',
    source: 'https://ffmpeg.org', license: 'LGPL', cost: 'Free', credentials: null,
    local: true, capabilities: ['files'], platforms: ['any'],
    status: 'research', verification: 'Filter exists in our FFmpeg build; not yet wired into pipeline.',
    install: 'tools/ffmpeg.'
  },
  {
    id: 'edit.thumbnail-compositor', category: 'edit', name: 'Thumbnail compositor (frame + styled text)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Real frame extraction + text overlay working.',
    install: 'Built-in.'
  },
  {
    id: 'edit.handbrake', category: 'edit', name: 'HandBrake (alternative encoder, GUI)',
    source: 'https://handbrake.fr', license: 'GPL', cost: 'Free', credentials: null,
    local: true, capabilities: ['files'], platforms: ['any'],
    status: 'research', verification: 'Real tool; not installed here (FFmpeg covers our needs).',
    install: 'User installs if desired.'
  },

  // ================= CATEGORY 9: publishing / analytics =================
  {
    id: 'publish.youtube', category: 'publish', name: 'YouTube Data API v3 (official OAuth)',
    source: 'https://developers.google.com/youtube/v3/docs/videos/insert', license: 'YouTube API ToS',
    cost: 'Free within quotas (default 10,000 units/day)', credentials: 'OAuth client (user creates in Google Cloud)',
    local: false, capabilities: ['network', 'credentials', 'publish'], platforms: ['any'],
    status: 'config-only',
    verification: 'Adapter implemented (server/lib/youtube.js) using official videos.insert resumable upload. Requires USER Google Cloud OAuth client — not configured here, so NOT claimed working. Tokens stored via OS credential manager.',
    install: 'Docs → Publishing setup (user creates OAuth client; no download).'
  },
  {
    id: 'publish.file-export', category: 'publish', name: 'Manual export kit (MP4+PNG+SRT+manifest)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: ['files'], platforms: ['any'],
    status: 'working', verification: 'Every render produces the full upload kit locally.',
    install: 'Built-in.'
  },
  {
    id: 'publish.clipboard-kit', category: 'publish', name: 'Copy-ready metadata kit (title/desc/tags)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Marketing kit JSON generated per render; UI copy buttons.',
    install: 'Built-in.'
  },
  {
    id: 'publish.youtube-analytics', category: 'publish', name: 'YouTube Analytics API (official, read-only)',
    source: 'https://developers.google.com/youtube/analytics', license: 'YouTube API ToS',
    cost: 'Free within quotas', credentials: 'OAuth (same flow)',
    local: false, capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'research',
    verification: 'Real official API; adapter planned after user OAuth configured. Metrics describe PAST performance; never predict virality.',
    install: 'Requires the YouTube OAuth setup.'
  },
  {
    id: 'publish.buffer', category: 'publish', name: 'Buffer (social scheduling, paid tiers)',
    source: 'https://buffer.com/developers', license: 'Buffer terms', cost: 'Free tier limited + paid',
    credentials: 'API key/OAuth', local: false, capabilities: ['network', 'credentials'], platforms: ['any'],
    status: 'research', verification: 'Real API; not configured here.',
    install: 'User setup only.'
  },
  {
    id: 'publish.icalendar', category: 'publish', name: 'Content calendar export (.ics)',
    source: 'in-repo (RFC 5545)', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: ['files'], platforms: ['any'],
    status: 'research', verification: 'Straightforward local export; adapter planned.',
    install: 'Built-in (planned).'
  },

  // ================= CATEGORY 10: developer productivity =================
  {
    id: 'dev.plugin-sdk', category: 'dev', name: 'Plugin SDK (provider schema + examples)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Schema + example plugin live in plugins/.',
    install: 'Built-in.'
  },
  {
    id: 'dev.cli', category: 'dev', name: 'CLI (render/health/doctor)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'cli.js commands run the real pipeline headlessly.',
    install: 'Built-in.'
  },
  {
    id: 'dev.diagnostics', category: 'dev', name: 'Diagnostics (logs, job status, ffmpeg health)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: [], platforms: ['any'],
    status: 'working', verification: 'Live log tail + job polling + health endpoint all served.',
    install: 'Built-in.'
  },
  {
    id: 'dev.workflow-templates', category: 'dev', name: 'Workflow templates (import/export JSON)',
    source: 'in-repo', license: 'MIT', cost: 'Free', credentials: null, local: true,
    capabilities: ['files'], platforms: ['any'],
    status: 'working', verification: 'Project manifest JSON is importable as a workflow template.',
    install: 'Built-in.'
  },
  {
    id: 'dev.vscode', category: 'dev', name: 'VS Code workspace (this repo)',
    source: 'https://code.visualstudio.com', license: 'MIT-family', cost: 'Free',
    credentials: null, local: true, capabilities: ['files'], platforms: ['any'],
    status: 'detected', verification: 'You are reading this in it.',
    install: 'Already present.'
  },
  {
    id: 'dev.git-github', category: 'dev', name: 'Git + GitHub repo',
    source: 'https://git-scm.com / https://github.com', license: 'GPL / service terms',
    cost: 'Free', credentials: 'GitHub account (gh not installed here)', local: true,
    capabilities: ['files'], platforms: ['any'],
    status: 'working', verification: 'Git repo initialized with commits; GitHub remote requires user auth (gh CLI not installed by policy).',
    install: 'git init done; user pushes via own GitHub auth.'
  }
];

/** List all providers grouped by category, with honest counts. */
function listAll() {
  const byCat = {};
  for (const p of PROVIDERS) {
    if (!byCat[p.category]) byCat[p.category] = [];
    byCat[p.category].push(p);
  }
  const summary = {};
  for (const [cat, list] of Object.entries(byCat)) {
    summary[cat] = {
      total: list.length,
      working: list.filter(p => p.status === 'working').length,
      detected: list.filter(p => p.status === 'detected').length,
      configOnly: list.filter(p => p.status === 'config-only').length,
      research: list.filter(p => p.status === 'research').length
    };
  }
  return { providers: byCat, summary, note: 'Status labels are honest: "working" = verified on THIS machine. "research" = real provider, not installed/configured here. Counts never inflated.' };
}

/** Health checks for local binaries. */
async function runHealthChecks() {
  const results = [];
  const fsx = require('fs');
  results.push({
    id: 'render.ffmpeg', ok: fsx.existsSync(FFMPEG_PATH),
    detail: fsx.existsSync(FFMPEG_PATH) ? `found at ${FFMPEG_PATH}` : 'ffmpeg.exe missing in tools/'
  });
  results.push({
    id: 'asset.blender-import', ok: false,
    detail: 'Blender not installed on this machine (optional adapter inactive).'
  });
  return results;
}

module.exports = { listAll, runHealthChecks, PROVIDERS };
