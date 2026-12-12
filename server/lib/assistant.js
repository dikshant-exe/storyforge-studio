'use strict';
/**
 * StoryForge — Studio Assistant: a supportive, honest helper that works
 * fully offline. Template brain (keyword/intent matching over your actual
 * project data) — never claims to be a big model, never invents facts.
 * If a local LLM (Ollama / LM Studio) is configured, its reply is used
 * instead and labeled as such.
 */
const http = require('http');
const log = require('./logger');

// ---------- intent detection ----------

const INTENTS = [
  {
    id: 'help',
    patterns: [/help|how do i|what can you|guide|stuck|confus|how does|where is|which button|what is/i],
    build: () => ({
      text: [
        'Here is the quick tour:',
        '1. **New Video** — type a topic (or hit Surprise me) → pick an idea card.',
        '2. In a project: **Idea → Research → Script → Render → Review** tabs across the top.',
        '3. **Render** — choose quality + seconds, hit Render. First render takes a few minutes (software renderer).',
        '4. **Review** — watch the MP4, copy titles/description from the kit, upload to YouTube when ready.',
        'Ask me things like "improve my topic", "review my script", "summarize research", or "what should I make next?".'
      ].join('\n')
    })
  },
  {
    id: 'topic-coach',
    patterns: [/topic|idea|what should i (make|do|create)|suggest|niche|subject|theme|stuck on|brainstorm|hook me/i],
    build: (ctx) => {
      const tips = [
        'Strong topics for 30s blocky shorts usually have: one relatable feeling (embarrassment, wish, first-day), one clear flip (normal → chaos), and a clean ending.',
        'Formula that works: "What happens when [ordinary person] [does one small thing]?" — the story engine will do the rest.',
        'Avoid topics with famous characters or brands (they get sanitized for legal safety) — invent your own character name instead.',
        'Try adding an age or number: "turning 16", "first day at 17" — numbers make titles concrete.'
      ];
      const pickIdx = ctx.projectId ? (ctx.projectId.length % tips.length) : 0;
      const lines = ['Let\'s sharpen your topic:'];
      if (ctx.topic) {
        lines.push(`Your current topic: **${ctx.topic}**`);
        lines.push(`Tip for this one: ${tips[pickIdx]}`);
        lines.push('Or try one of these variants:');
        lines.push(`- What happens when someone ${ctx.topic.replace(/^what happens when /i, '')} — and it backfires?`);
        lines.push('- Same story, but the friend causes the whole problem.');
        lines.push('- Set it on the worst possible day: the same wish, but during a birthday.');
      } else {
        lines.push('You do not have a topic set yet. Try one of these starters:');
        lines.push('- "what happens when you turn 17"');
        lines.push('- "first day at a new school"');
        lines.push('- "a misunderstanding over one text message"');
        lines.push('- or hit **Surprise me** in the Idea Lab and I\'ll pick.');
      }
      lines.push('Want me to check public research on any of these? Just say "research <topic>".');
      return { text: lines.join('\n') };
    }
  },
  {
    id: 'script-review',
    patterns: [/script|dialogue|scene|beat|story|review|feedback|improve.*script|weak|pacing/i],
    build: (ctx) => {
      if (!ctx.script) {
        return { text: 'No script yet on this project — run a render first (the script is built at stage 2), or ask me for topic help and I\'ll get you to a render faster.' };
      }
      const s = ctx.script;
      const sceneCount = s.scenes.length;
      const avg = (s.duration / sceneCount).toFixed(1);
      const lines = [`Script review for **${s.title}** (${s.duration}s, ${sceneCount} scenes, avg ${avg}s/scene):`];
      // pacing checks
      if (avg > 6) lines.push('- ⚠️ Scenes run long for shorts — under ~5s each keeps retention. Try a shorter total duration on re-render.');
      if (avg < 2.5) lines.push('- ⚠️ Scenes are very short — dialogue may get cut off. Consider 35–40s total instead of 30.');
      if (avg >= 2.5 && avg <= 6) lines.push('- ✅ Pacing looks healthy for a short.');
      // dialogue checks
      const allLines = s.scenes.flatMap(sc => sc.lines || []);
      const heroName = s.characters?.hero?.name;
      const heroLines = allLines.filter(l => l.who === heroName).length;
      const friendLines = allLines.length - heroLines;
      if (Math.abs(heroLines - friendLines) > allLines.length * 0.5 && allLines.length > 3) {
        lines.push(`- ⚠️ Dialogue is lopsided (${heroLines} vs ${friendLines} lines) — the quieter character could get one reaction line in the middle.`);
      } else {
        lines.push(`- ✅ Dialogue balance is fine (${heroLines} hero / ${friendLines} friend lines).`);
      }
      // opening hook
      const firstLine = allLines[0]?.text || '';
      if (/normal|ordinary|typical|regular/i.test(firstLine)) {
        lines.push('- 💡 The opening sets up "ordinary" — good setup, but you could start one beat later (mid-chaos) for a stronger hook.');
      } else {
        lines.push('- ✅ Opening line has personality — good hook.');
      }
      // ending
      const lastBeat = s.scenes[s.scenes.length - 1]?.beat || '';
      if (/fix|belonging|respect|ending|sweet|new-normal|closer/i.test(lastBeat)) {
        lines.push('- ✅ Ending lands on a resolution beat — shorts need that payoff.');
      }
      lines.push('- 💡 To apply changes: edit dialogue in the Script tab, then use scene-render to re-render just that scene.');
      return { text: lines.join('\n') };
    }
  },
  {
    id: 'research-summary',
    patterns: [/research|sources|fact|verify|trend|summar(y|ize)/i],
    build: (ctx) => {
      if (!ctx.research) {
        return { text: 'No research yet — open the **Research** tab in your project and hit "Research topic now". I summarize whatever comes back (with honest caveats).' };
      }
      const r = ctx.research;
      const lines = [`Research on **${r.topic}** (${r.results.length} source(s) responded):`];
      for (const src of r.results.slice(0, 4)) {
        lines.push(`- [${src.type}] ${src.title || src.source}: ${String(src.extract || '').slice(0, 140)}${String(src.extract || '').length > 140 ? '…' : ''}`);
      }
      if (r.uncertain?.length) lines.push(`⚠️ ${r.uncertain.length} weak discussion signal(s) — not proof of a trend.`);
      lines.push(r.disclaimer || '');
      lines.push('Remember: research informs context, your story stays fictional and original.');
      return { text: lines.join('\n') };
    }
  },
  {
    id: 'render-help',
    patterns: [/render|slow|encode|ffmpeg|quality|video (not|no) (work|show)|preview|stuck at|progress|minutes|how long/i],
    build: (ctx) => ({
      text: [
        'Render facts (honest):',
        '- A 30s standard render takes a few minutes — it is a software 3D renderer on your CPU, frame by frame.',
        '- Draft quality is faster for testing; use Standard/High for the final.',
        '- Progress: the bar shows stage + %. Frames stage is the long one (~75% of the wait).',
        '- If a render fails: check **Logs** (top nav) for the exact stage + error. Common cause: FFmpeg missing from tools/.',
        '- Single broken scene? Render tab → re-render just that scene instead of everything.'
      ].join('\n')
    })
  },
  {
    id: 'publishing',
    patterns: [/upload|youtube|publish|privacy status|title|thumbnail|tag|description|seo|coppa|made for kids/i],
    build: (ctx) => {
      const lines = ['Publishing help:'];
      if (ctx.kit) {
        lines.push(`Your kit has ${ctx.kit.titles?.length || 0} title options — A/B test the first two. Recommended: **${ctx.kit.recommendedTitle}**`);
        lines.push('Description: first line = premise, then the provenance line stays (disclosure), then hashtags.');
      } else {
        lines.push('The marketing kit (titles/description/tags) appears after your first render.');
      }
      lines.push('- Uploads default to **private**. Review on YouTube first, then flip visibility there.');
      lines.push('- COPPA: choose "made for kids" honestly — blocky cartoons often are. It affects comments/ads, not reach.');
      lines.push('- YouTube setup (one-time): Settings → YouTube → paste your Google Cloud OAuth client. Guide: docs/PUBLISHING.md.');
      return { text: lines.join('\n') };
    }
  },
  {
    id: 'privacy',
    patterns: [/privacy|data|local|offline|leave|cloud|telemetry|track/i],
    build: () => ({
      text: [
        'Privacy in one line: everything stays on F:\\, nothing is uploaded unless you click Research or connect YouTube.',
        '- Project data, scripts, renders, logs: local files only.',
        '- Research click: fetches Wikipedia/DDG/HN/Reddit with a declared user-agent; results shown, stored in your project.',
        '- YouTube: only after YOUR OAuth setup, uploads always need explicit confirm.',
        '- I (the assistant) run entirely offline — no model calls, no data leaves this machine.'
      ].join('\n')
    })
  }
];

// ---------- optional local LLM passthrough ----------

async function tryLocalLLM(message, ctx) {
  // LM Studio-style OpenAI-compatible endpoint (default ports)
  for (const [name, port] of [['lmstudio', 1234], ['ollama', 11434]]) {
    const url = `http://127.0.0.1:${port}`;
    const body = name === 'lmstudio'
      ? JSON.stringify({ model: 'local-model', messages: [{ role: 'user', content: message }], max_tokens: 400, stream: false })
      : JSON.stringify({ model: 'llama3.2', prompt: message, stream: false });
    const pathReq = name === 'lmstudio' ? '/v1/chat/completions' : '/api/generate';
    const answer = await new Promise((resolve) => {
      const req = http.request(`${url}${pathReq}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        timeout: 3000
      }, (res) => {
        let b = '';
        res.on('data', (c) => b += c);
        res.on('end', () => { try { resolve({ name, port, body: b }); } catch { resolve(null); } });
      });
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
      req.end(body);
    });
    if (!answer) continue;
    try {
      const j = JSON.parse(answer.body);
      const text = (name === 'lmstudio' ? j.choices?.[0]?.message?.content : j.response) || '';
      if (text.trim()) return { text: text.trim().slice(0, 2000), source: name };
    } catch { /* not a real LLM server */ }
  }
  return null;
}

// ---------- main entry ----------

/**
 * chat({ projectId, message, history }) → { reply, source }
 * source: 'local' (template brain) | 'ollama' | 'lmstudio' (your local model)
 */
async function chat(input) {
  const message = String(input.message || '').slice(0, 1000);
  if (!message.trim()) return { reply: 'Ask me anything about your project — topics, scripts, renders, publishing.', source: 'local' };

  const ctx = input.context || {};
  const useLLM = Boolean(input.useLLM);

  // optional: try a local model first if user wants richer answers
  if (useLLM) {
    const llm = await tryLocalLLM(message, ctx);
    if (llm) {
      log.info('assistant', `answered via ${llm.source} (localhost:${llm.port})`);
      return { reply: llm.text, source: llm.source };
    }
  }

  // template brain: score intents by keyword matches
  let best = null, bestScore = 0;
  for (const intent of INTENTS) {
    // 'help' is the generic fallback intent — it only wins when nothing specific matches
    if (intent.id === 'help') continue;
    let score = 0;
    for (const re of intent.patterns) {
      const m = message.match(re);
      if (m) score += Math.min(m[0].length, 10);
    }
    if (score > bestScore) { best = intent; bestScore = score; }
  }
  if (!best) best = INTENTS.find(i => i.id === 'help');

  let reply;
  if (best) {
    reply = best.build(ctx).text;
  } else {
    // friendly fallback with context-aware nudges
    const bits = [];
    bits.push('I focus on StoryForge things — topics, scripts, research, renders, publishing.');
    if (ctx.topic) bits.push(`Your current topic is "${ctx.topic}".`);
    if (ctx.script) bits.push(`Your script "${ctx.script.title}" is ${ctx.script.duration}s across ${ctx.script.scenes.length} scenes — ask me to review it.`);
    else bits.push('No script yet — render once and I can give feedback.');
    bits.push('Try: "improve my topic", "review my script", "research summary", or "help".');
    reply = bits.join(' ');
  }
  return { reply, source: 'local' };
}

module.exports = { chat, INTENTS };
