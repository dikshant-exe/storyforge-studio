# StoryForge Architecture

## What it is
A local-first creator studio that turns a topic (or "surprise me") into an original, blocky-style (toy-figure) animated vertical short — story, 3D render, voices, captions, marketing kit, and a reviewable YouTube upload path. Runs on plain Node.js (zero npm dependencies) + portable FFmpeg. Everything stays on `F:\project 3`.

## Stack (verified on this machine)
| Layer | Tech | Location |
| --- | --- | --- |
| Runtime | Node.js 24 (built-in http, fs, zlib) | system (already installed) |
| Video encode | FFmpeg (LGPL build, portable) | `tools/ffmpeg/` (F: only) |
| TTS | Windows SAPI (David + Zira) | OS component, offline |
| Music/SFX | In-repo procedural synthesizer | `server/lib/audio.js` |
| 3D renderer | In-repo software rasterizer | `server/lib/raster.js` |
| UI | Vanilla HTML/CSS/JS | `public/` |

## Pipeline (the happy path)
```
topic ──▶ Idea Lab (story.js: scored original ideas)
      ──▶ Script build (beats → timed scenes, characters, dialogue)
      ──▶ Research (research.js: Wikipedia/DDG/HN/Reddit, cited, honest)
      ──▶ TTS per line (tts_sapi.js → WAV per dialogue line)
      ──▶ Music + SFX (audio.js synth) ─▶ mix (levels, clipping check)
      ──▶ Frame render (raster.js + world.js + scene_render.js → PNGs)
      ──▶ Encode (ffmpeg_pipe.js: openh264 H.264 + AAC, 1080x1920)
      ──▶ Thumbnail + SRT + manifest + marketing kit
```
Each stage is logged and the job object is pollable (`/api/jobs/:id`). Scene-level repair (`rerenderScene`) re-renders one scene and re-encodes without touching the rest.

## Rendering approach
- Software rasterizer (painter's algorithm, backface culling, directional sun + ambient, gradient sky). Deterministic: all randomness is seeded, so re-renders are reproducible and frames never flicker.
- Internal render at 540×960 → Lanczos upscale to 1080×1920 at encode time (keeps CPU cost sane; output is true 9:16).
- Characters: parametric blocky rigs (head/torso/arms/legs/face boxes) built from the character bible — identical across scenes by construction.
- Captions: in-repo 5×7 bitmap font burned into frames with outline + backing band, inside YouTube-safe margins; SRT exported alongside.
- Title card: first 1.4 s shows the video title + "A BLOCKY STORY".

## Data model
- `data/library.json` — projects (id, topic, idea, script, kit, renders), archived (recoverable delete).
- `output/` — final MP4 + PNG + SRT + manifest per render. Never overwrites (auto-suffixes).
- `.tmp/<projectId>/` — intermediate frames/voices/mix per project.
- Secrets — DPAPI-encrypted blobs in `data/` (user-scoped, gitignored); never in logs/git.

## HTTP API (server/index.js)
```
GET  /api/health            ffmpeg + voices + disk policy
GET  /api/logs              recent log tail (redacted)
GET  /api/projects          list + archived
POST /api/projects          create
GET/PATCH/DELETE /api/projects/:id    read / update / archive (recoverable)
POST /api/projects/:id/restore        un-archive
POST /api/projects/:id/duplicate
POST /api/projects/:id/render         full pipeline → jobId
POST /api/projects/:id/scene-render   single-scene repair → jobId
POST /api/projects/:id/ideas          regenerate ideas
POST /api/projects/:id/research       cited public research
GET  /api/jobs/:id          job status/progress/stage
POST /api/ideas | /api/research       standalone
POST /api/assistant/chat   Studio Assistant (offline, project-aware; optional localhost LLM passthrough)
GET  /api/voices            installed SAPI voices
GET  /api/plugins           provider registry (honest statuses)
GET  /api/plugins/health    local binary checks
GET  /api/youtube/status    OAuth configured/connected flags (never secrets)
POST /api/youtube/connect   save client id/secret (DPAPI) + run consent flow
POST /api/youtube/disconnect  forget stored tokens
POST /api/youtube/upload    guarded upload (madeForKids + confirm + privacy rules)
GET  /media/*               output files (video/thumbnail)
```

## Plugin/provider system
`server/plugins/registry.js` — every provider entry declares: id, category, source URL, license, cost, credential needs, local vs network, capabilities, platform, **verification status** (`working` / `detected` / `config-only` / `research`), install location, and a verification note describing exactly what was tested. The UI renders these statuses with color coding and never inflates counts.

Categories (5–6 entries each, see `docs/INTEGRATIONS.md`):
research · strategy · llm · board · asset · render · tts · edit · publish · dev

## Why zero-dependency?
The user's rule: nothing on C:. Node's stdlib covers HTTP/zlib/crypto; npm's default cache/paths would write to the user profile on C:. By using zero npm packages we eliminate that class of problem entirely. FFmpeg is a portable zip extracted into `tools/` on F:.
