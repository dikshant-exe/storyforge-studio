# Publishing to YouTube (official API, safe defaults)

StoryForge uses the **official YouTube Data API v3** with OAuth 2.0. There is no scraping, no unofficial endpoints, no automation of likes/comments.

## One-time setup (you do this, ~10 minutes)
1. Go to https://console.cloud.google.com → create a project (any name, e.g. `storyforge`).
2. Enable **YouTube Data API v3**: APIs & Services → Library → search "YouTube Data API v3" → Enable.
3. Configure the OAuth consent screen: External, your app name, your email. Scopes needed: `youtube.upload` (and `youtube.readonly` optionally). Add yourself as a test user.
4. Create credentials → OAuth client ID → **Desktop app** → copy the **Client ID** and **Client secret**.
5. In StoryForge: Settings → YouTube → paste both values → Connect. A browser tab opens; consent; tokens are stored **DPAPI-encrypted on this machine only** (never in git, logs, or plain files).

## Quotas (honest numbers)
- Default quota: 10,000 units/day. A video upload costs ~1,600 units → roughly **6 uploads/day** on a free quota.
- Quota is Google's, not StoryForge's; we can't raise it.

## Safety defaults (non-negotiable)
- Uploads default to **private** (or unlisted if you choose). 
- **Public visibility requires an explicit extra confirmation** in the app.
- **"Made for kids" must be explicitly chosen at upload time** — StoryForge refuses to guess. Blocky, cartoon-style, toy-figure animation is often child-directed under COPPA; mislabeling is an FTC violation. When in doubt, mark it made for kids. (See https://support.google.com/youtube/answer/9383587)
- A provenance line ("Video made with StoryForge (original animation, voices, music).") is auto-appended to the description as tool disclosure. Keep it.
- Before upload, StoryForge shows the exact video + full metadata for review.
- Progress, retryable errors, and the resulting URL are shown. Nothing is ever silently published or scheduled.

## Where are my tokens?
`data/.youtube-token.dpapi` — encrypted with Windows DPAPI, **current-user scoped**. Only your Windows account can decrypt it. Gitignored. Logs redact any token-like value.

## Analytics (optional, later)
Once OAuth is set up, StoryForge can connect the official **YouTube Analytics API** (read-only). Remember: analytics describe **past** performance. They never predict virality, and StoryForge will never claim they do.
