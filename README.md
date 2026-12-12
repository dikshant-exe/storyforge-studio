# StoryForge — Blocky-Style Shorts Creator Studio

> Local-first creator platform: topic (or "surprise me") → original story → blocky 3D animation → voices → captions → real rendered vertical 9:16 MP4 → thumbnail + marketing kit → reviewable YouTube upload.

**Honesty first:** StoryForge never guarantees views, virality, income, or unlimited free AI. It makes the best *local, free* workflow possible, and clearly labels everything that costs money, needs credentials, or isn't installed yet.

**Legal safety by design:** all code, art, stories, characters, music, and dialogue are original; no third-party trademarks are used in the app, its branding, or its output (see `docs/LEGAL.md`). The blocky/toy-figure look is a generic aesthetic — this project is not affiliated with, endorsed by, or copying Roblox Corporation.

## Quick start

```
cd "F:\project 3"
npm start
```

Then open http://localhost:4317 in your browser (StoryForge does not auto-open it).

**Studio Assistant:** click the 💬 button (bottom-right) — an offline helper that knows your open project: topic coaching, script feedback, research summaries, render/publishing help. Zero network calls.

- **Zero npm dependencies.** Runs on plain Node.js ≥ 20.
- **Zero cloud calls by default.** The sample workflow needs no API key, no sign-in.
- **Everything stays on F:.** Cache, renders, tool downloads, and projects live under `F:\project 3`.

## What is real right now

| Capability | Status |
| --- | --- |
| Idea Lab (topic → original story ideas) | ✅ Working, local, no key |
| Studio Assistant (offline project-aware helper) | ✅ Working, local, no key |
| Research panel (free public sources, citations) | ✅ Working where network allows |
| Script / character & world bibles (editable) | ✅ Working, local |
| Blocky 3D software renderer (original, in-repo) | ✅ Working — renders real PNG frames |
| Windows built-in TTS (offline voices) | ✅ Working on Windows via SAPI |
| Procedural music & SFX synthesizer (original) | ✅ Working, local |
| FFmpeg encode to MP4 | ✅ Working once FFmpeg is in `tools/` (auto-checked) |
| Captions (built-in bitmap font, burned in) | ✅ Working, local |
| Thumbnail generator | ✅ Working, local |
| YouTube upload | ⚠️ Fully wired (Settings → YouTube + Review & Publish) — activates once YOU complete Google Cloud OAuth setup |
| Ollama / LM Studio / paid LLMs | ⚠️ Optional adapters — detected/configured, not installed by us |
| Blender pipeline | ⚠️ Adapter ready — activates when Blender is installed & configured |

See `docs/INTEGRATIONS.md` for the full, honest integration matrix (research, verification status, licenses, costs).

## Docs

- `docs/ARCHITECTURE.md` — how the studio is built
- `docs/INTEGRATIONS.md` — every provider, verified status, license/cost
- `docs/PLUGIN_SDK.md` — write your own provider plugin
- `docs/PRIVACY.md` — exactly what stays local vs. leaves your machine
- `docs/LIMITS.md` — honest limits of free/local AI and rendering
- `docs/LEGAL.md` — trademark, copyright, COPPA, and disclosure notes

## Layout

```
server/    Node backend (HTTP API, render engine, pipeline, providers)
public/    Browser UI (vanilla JS, offline)
data/      Your projects (gitignored)
output/    Rendered videos, thumbnails, captions (gitignored)
tools/     Portable external tools like FFmpeg (gitignored)
docs/      Documentation
```

## License

MIT for this repository's own code (see `LICENSE`). Third-party tools keep their own licenses (FFmpeg: GPL/LGPL builds; asset packs: CC0/CC-BY as labeled). The blocky/toy-figure look is a generic visual aesthetic — this project is not affiliated with, endorsed by, or copying Roblox Corporation assets, games, or creators. All stories, characters, and generated content are original. See `docs/LEGAL.md` for trademark, copyright, COPPA, and disclosure guidance.
