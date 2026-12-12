# Legal & compliance notes (read this before publishing)

> This file is not legal advice. It records what StoryForge's code does, what
> it deliberately avoids, and what **you** must decide before publishing.

## 1. Trademark discipline

- StoryForge's own code, art, stories, characters, music, and dialogue are **original**. Nothing is copied from Roblox Corporation, and this project is **not affiliated with, endorsed by, or sponsored by Roblox Corporation**.
- "Blocky", "toy-figure", and "voxel-style" describe a **generic aesthetic**. We do **not** use "Roblox", "Roblox Studio", or any Roblox asset, name, logo, or branding anywhere in the app, its UI, its package metadata, or its output files.
- If you fork or rename this project, keep third-party marks out of your own names and branding too.

## 2. Copyright hygiene

- **Renderer, world, characters, captions font, music, SFX, story templates** — all authored in this repo. MIT-licensed code; the generated audiovisual output is yours.
- **FFmpeg** — portable LGPL build in `tools/` (gitignored, not distributed by this repo). H.264 encoding uses FFmpeg's built-in encoders.
- **Research content** (Wikipedia etc.) — fetched at runtime for **reference only**. Research extracts and citations are **never** copied into video titles, descriptions, captions, or the marketing kit. If you ever paste a research extract somewhere public, check that source's license (Wikipedia text is CC-BY-SA: attribution + share-alike).
- **Third-party assets (optional)** — Wikimedia/Openverse (CC), Pexels, Kenney, PolyHaven are documented as optional sources with per-file licenses you must check before using an asset in a published video.

## 3. COPPA / YouTube "made for kids"

Blocky, cartoon-style, toy-figure animation is at risk of being judged **child-directed** under COPPA. Mislabeling is an FTC violation, so StoryForge **does not decide for you**:

- `uploadVideo()` **requires** an explicit `madeForKids` boolean from the caller.
- The upload description auto-appends a provenance line: `"Video made with StoryForge (original animation, voices, music)."`.
- If you declare a video **not** made for kids, you are responsible for that judgement. When in doubt, mark it made for kids.
- See YouTube's own guidance: "Is your content made for kids?" — https://support.google.com/youtube/answer/9383587

## 4. Generated-content disclosures

- Uploads include a provenance line in the description (discloses the video was made with StoryForge tools). Keep it.
- Music/SFX are procedural (algorithmically generated in-repo) — no sampled or third-party loops, so no extra attribution is owed.
- YouTube may require disclosure of realistic **synthetic/altered media**; StoryForge content is stylized cartoon animation, which generally does **not** fall under YouTube's altered-content policy, but re-check the current policy when you publish.

## 5. Public API terms

- **YouTube Data API v3** — official API, OAuth 2.0, upload scope only. Default privacy **private**; public requires explicit confirmation. Quota is Google's.
- **Research sources** — Wikipedia REST (CC-BY-SA), DuckDuckGo Instant Answer, HN Algolia, Reddit public JSON. Fetched with a declared User-Agent, rate-limited, results attributed in-app only.
- No scraping of YouTube, no unofficial endpoints, no view/like automation — ever.

## 6. FCC / FTC honest marketing

The marketing kit generates titles/hooks/tags as **options**, never claims stats, and never promises views, virality, or income (FTC honest-advertising practice).

## 7. Your pre-publish checklist

1. Title/description/tags contain **no third-party trademarks** or copyrighted character names (the story engine sanitizes these automatically — keep that behavior if you fork).
2. `madeForKids` explicitly chosen at upload time — not defaulted.
3. Upload starts **private**; flip to public only after your own review.
4. Provenance/disclosure line is in the description.
5. Any optional third-party asset you added carries its own license check.

## 8. License

MIT for this repository's own code — see `LICENSE`.
