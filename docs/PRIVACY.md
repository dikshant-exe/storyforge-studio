# Privacy — what stays local, what leaves

## Stays on this machine (F:\project 3)
- All project data, scripts, ideas, marketing kits
- All rendered frames, videos, thumbnails, captions
- The 3D renderer, music/SFX synthesizer, caption engine (pure CPU, offline)
- Voice synthesis via Windows SAPI (offline OS component)
- FFmpeg (portable binary in `tools/`)
- Logs (local file, secrets auto-redacted)
- YouTube OAuth tokens (DPAPI-encrypted, user-scoped)

## Leaves the machine — only when you trigger it
| Action | Where | What's sent |
| --- | --- | --- |
| Click "Research topic" | wikipedia.org, duckduckgo.com, hn.algolia.com, reddit.com | The topic text (public source query) |
| Configure + use an LLM provider | Your chosen provider (Z.ai / Ollama-local / OpenAI-compat / Groq) | Whatever prompt the feature sends (shown before use) |
| Connect/upload YouTube | Google | OAuth consent + video file + metadata you approved |

## Never happens
- No telemetry, no analytics about you, no crash reporting
- No account required to use the app
- No auto-opened browser, no background network calls at startup
- Secrets never in git, logs, or plain config

## Startup network activity
`GET /api/health` checks local ffmpeg + voices only. Zero external calls until you ask for research or configure a provider.
