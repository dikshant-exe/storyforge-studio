# StoryForge — Integration Matrix (honest statuses)

Legend: **working** = the operation ran successfully on this machine during development. **detected** = present but its operation hasn't run. **config-only** = adapter code exists, needs user credentials. **research** = real provider, not installed/configured here.

StoryForge does **not** auto-install any integration. Counts are never inflated; empty promises never appear as buttons.

## 1 · Research, search & trends
| Provider | Status | Cost | Notes |
| --- | --- | --- | --- |
| Wikipedia REST (summary + most-read) | ✅ working | Free | Tested; extracts + URLs returned |
| DuckDuckGo Instant Answer | ✅ working | Free | Tested |
| Hacker News (Algolia) | ✅ working | Free | Tested |
| Reddit public JSON | ✅ working | Free | Tested (rate-limits degrade gracefully) |
| RSS/Atom reader | 🧪 research | Free | Planned adapter |
| GDELT Doc 2.0 | 🧪 research | Free | Planned adapter |

## 2 · Ideas, strategy & marketing
| Provider | Status | Cost |
| --- | --- | --- |
| StoryForge local idea engine | ✅ working | Free, offline |
| StoryForge marketing kit generator | ✅ working | Free, offline |
| Ollama (local LLM) | 🧪 research | Free + your hardware |
| LM Studio (local, OpenAI-compatible) | 🧪 research | Free app |
| Z.ai API | ⚙️ config-only | Paid API, key needed |
| ElevenLabs (optional) | 🧪 research | Paid |

## 3 · LLM / scriptwriting
| Provider | Status | Cost |
| --- | --- | --- |
| StoryForge template scriptwriter | ✅ working | Free, offline |
| Ollama | 🧪 research | Free + hardware |
| LM Studio | 🧪 research | Free app |
| Z.ai GLM | ⚙️ config-only | Paid |
| OpenAI-compatible endpoint | ⚙️ config-only | Varies |
| Groq Cloud | 🧪 research | Free tier + paid |

## 4 · Storyboarding & references
| Provider | Status | Cost |
| --- | --- | --- |
| StoryForge storyboard renderer (3D previz) | ✅ working | Free |
| Local image import (license-tracked) | ✅ working | Free |
| StoryForge thumbnail compositor | ✅ working | Free |
| Wikimedia Commons search | 🧪 research | Free |
| Openverse (CC search) | 🧪 research | Free |
| Pexels API | 🧪 research | Free w/ key |

## 5 · 3D asset creation
| Provider | Status | Cost |
| --- | --- | --- |
| StoryForge blocky character/prop/world builder | ✅ working | Free |
| Procedural palette/outfit variants | ✅ working | Free |
| Local model import (license-tracked) | ✅ working | Free |
| Blender (import + headless render adapter) | 📡 detected (not installed) | Free (user installs) |
| Poly Haven (CC0) | 🧪 research | Free |
| Kenney packs (CC0) | 🧪 research | Free |

## 6 · Animation, camera & rendering
| Provider | Status | Cost |
| --- | --- | --- |
| StoryForge software rasterizer | ✅ working | Free (CPU) |
| Camera choreography profiles | ✅ working | Free |
| FFmpeg encode (openh264 + AAC) | ✅ working — verified encode | Free (LGPL build, in `tools/`) |
| Quality/perf presets | ✅ working | Free |
| Blender headless (Cycles/Eevee) | 📡 detected (not installed) | Free |
| Blender render farms (e.g. RenderStreet) | 🧪 research | Paid |

## 7 · Voice, music & SFX
| Provider | Status | Cost |
| --- | --- | --- |
| Windows SAPI voices (offline) | ✅ working — David + Zira verified | Free |
| StoryForge music/SFX synthesizer (original) | ✅ working | Free |
| Edge TTS | 🧪 research | Free (online service) |
| Piper (offline neural TTS) | 🧪 research | Free |
| ElevenLabs | 🧪 research | Paid |
| Sonniss GDC bundles | 🧪 research | Free downloads |

## 8 · Editing, captions & export
| Provider | Status | Cost |
| --- | --- | --- |
| StoryForge timeline (order/trim/scene repair) | ✅ working | Free |
| Caption editor (burn-in + SRT) | ✅ working | Free |
| FFmpeg transitions/fades | ✅ working | Free |
| Thumbnail compositor | ✅ working | Free |
| FFmpeg loudnorm | 🧪 research (filter present, not wired) | Free |
| HandBrake (alternative encoder) | 🧪 research | Free |

## 9 · Publishing & analytics
| Provider | Status | Cost |
| --- | --- | --- |
| Manual export kit (MP4+PNG+SRT+manifest) | ✅ working | Free |
| Copy-ready metadata kit | ✅ working | Free |
| YouTube Data API v3 (official OAuth) | ⚙️ config-only — adapter implemented, needs YOUR Google Cloud OAuth client | Free within quota |
| YouTube Analytics API | 🧪 research (after OAuth) | Free |
| Buffer (scheduling) | 🧪 research | Free tier + paid |
| Content calendar (.ics export) | 🧪 research | Free |

## 10 · Developer productivity
| Provider | Status | Cost |
| --- | --- | --- |
| Plugin SDK + schema | ✅ working | Free |
| CLI (render/health/doctor) | ✅ working | Free |
| Diagnostics (logs/jobs/ffmpeg health) | ✅ working | Free |
| Workflow templates (manifest import/export) | ✅ working | Free |
| VS Code workspace | ✅ detected | Free |
| Git + GitHub | ✅ working (local commits; remote needs user auth) | Free |

## Honest summary
- **Verified working here:** the entire local pipeline (ideas → script → research fetches → TTS → music → 3D render → MP4 → thumbnail → SRT → kit) plus 10-category provider registry with truthful statuses.
- **Needs you:** YouTube OAuth client; optional LLM keys (Z.ai / OpenAI-compatible / Groq); optional local LLM runtimes (Ollama/LM Studio); optional Blender.
- **Not claimed:** anything we didn't run. Nothing is labeled working without a test on this machine.
