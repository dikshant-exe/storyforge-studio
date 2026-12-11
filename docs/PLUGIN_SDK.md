# StoryForge Plugin SDK

Providers are declared in `server/plugins/registry.js`. Each entry is a plain object:

```js
{
  id: 'render.ffmpeg',                 // unique, namespaced
  category: 'render',                  // one of: research|strategy|llm|board|asset|render|tts|edit|publish|dev
  name: 'FFmpeg encode',
  source: 'https://ffmpeg.org',        // official URL
  license: 'LGPL',
  cost: 'Free',                        // honest label
  credentials: null,                   // or 'API key required' etc.
  local: true,                         // runs locally vs network
  capabilities: ['files', 'render'],   // permission-ish declaration
  platforms: ['windows', 'linux'],
  status: 'working',                   // working | detected | config-only | research
  verification: 'Tested: ffmpeg -version + test encode succeeded on this machine.',
  install: 'Portable copy in tools/ffmpeg.'
}
```

## Rules (non-negotiable)
1. **status is honest.** `working` only after the operation actually ran on this machine. Otherwise `detected`, `config-only`, or `research`.
2. **No auto-install.** The registry describes; the user decides.
3. **Secrets** go through DPAPI (`server/lib/youtube.js` pattern) — never plain files, never git, never logs.
4. **Network calls** must be user-triggered, logged, and time out gracefully.

## Adding an adapter
1. Write `server/lib/<provider>.js` with a small, typed interface.
2. Register it in `server/plugins/registry.js` with truthful status.
3. Surface capability in the pipeline only when status is `working` (fallback otherwise).
4. Test the operation for real, then update `verification` with what you ran.

## Example fallback pattern
```js
async function getVoices() {
  const sapi = await listSapiVoices();      // verified working
  if (sapi.length) return sapi;
  log.warn('tts', 'SAPI unavailable — using silent fallback');
  return [];                                 // degrade, never fake
}
```
