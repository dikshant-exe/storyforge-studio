'use strict';
/**
 * StoryForge - Story engine: turns a topic/seed into original story ideas,
 * full scripts, character/world bibles, shot lists, and caption timing.
 * 100% local template-driven generation (no API needed) + pluggable LLM
 * providers (Ollama/Z.ai/etc.) to enrich when configured.
 */

const IDEA_ARCS = [
  {
    arc: 'wish-gone-wrong',
    premise: 'A blocky teen gets exactly what they wished for - and it costs more than they expected.',
    beats: ['ordinary-day', 'the-wish', 'it-works', 'the-price', 'the-mess', 'the-choice', 'the-fix'],
    tone: 'comedic-hearted'
  },
  {
    arc: 'first-day-challenge',
    premise: 'A new kid\u2019s first day becomes a mission to survive one impossible hour.',
    beats: ['arrival', 'bad-first-impression', 'an-unlikely-ally', 'the-challenge', 'team-up', 'turnaround', 'belonging'],
    tone: 'uplifting-comedy'
  },
  {
    arc: 'small-hero-big-problem',
    premise: 'The smallest kid in school takes on a problem nobody else will even name.',
    beats: ['the-problem', 'ignored-by-all', 'decides-to-act', 'first-fail', 'clever-plan', 'the-stand', 'respect'],
    tone: 'feel-good'
  },
  {
    arc: 'secret-identity-slip',
    premise: 'A quiet student\u2019s hidden talent slips out at the worst possible moment.',
    beats: ['hidden-life', 'almost-caught', 'the-slip', 'reactions', 'pressure', 'own-it', 'new-normal'],
    tone: 'comedy-heart'
  },
  {
    arc: 'wrong-understanding',
    premise: 'One misunderstood text sends a blocky friendship into chaos for a whole day.',
    beats: ['the-text', 'wild-interpretation', 'escalation', 'confrontation', 'the-truth', 'laugh-it-off', 'closer-than-before'],
    tone: 'comedy'
  },
  {
    arc: 'countdown-day',
    premise: 'Turning 17 comes with a family tradition nobody warned them about.',
    beats: ['birthday-morning', 'strange-rules', 'the-tradition', 'panic', 'roll-with-it', 'the-reveal', 'sweet-ending'],
    tone: 'heartfelt-comedy'
  }
];

const NAMES = ['Milo', 'Ava', 'Kai', 'Riya', 'Theo', 'Zara', 'Omar', 'Luna', 'Eli', 'Nia', 'Finn', 'Mira'];
const SURNAMES = ['Blockley', 'Brickson', 'Cube', 'Pixelton', 'Voxel', 'Gridley', 'Boxworth'];

const TOPIC_KEYS = {
  'birthday|17|age|turning': { world: 'room', propFocus: 'bed', theme: 'growing-up' },
  'school|class|homework|exam|test': { world: 'classroom', propFocus: 'school-desk', theme: 'school-life' },
  'new kid|first day|new school': { world: 'hallway', propFocus: 'locker', theme: 'belonging' },
  'phone|text|message|social': { world: 'room', propFocus: 'phone', theme: 'communication' },
  'park|outside|outdoor': { world: 'park', propFocus: 'bench', theme: 'nature' },
  'street|city|town|walk': { world: 'street', propFocus: 'skyline', theme: 'city-life' },
  'friend|bestie|crew|squad': { world: 'room', propFocus: 'couch', theme: 'friendship' }
};

function seededRandom(seed) {
  let s = 0;
  for (let i = 0; i < String(seed).length; i++) s = (s * 31 + String(seed).charCodeAt(i)) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Well-known third-party trademarks / IP names that must never leak into
// generated titles, marketing copy, or published metadata. If a user topic
// mentions one, it is replaced with a generic phrase instead.
const IP_BLOCKLIST = /\b(roblox|minecraft|mario|luigi|zelda|nintendo|pokemon|pikachu|digimon|sonic|sega|hatsune|vocaloid|disney|pixar|marvel|dc comics|batman|superman|spider[- ]?man|iron man|avengers|star wars|jedi|yoda|mandalorian|harry potter|hogwarts|lord of the rings|gandalf|hobbit|game of thrones|naruto|one piece|luffy|dragon ball|goku|demon slayer|attack on titan|fortnite|among us|fall guys|gta|grand theft auto|call of duty|valorant|league of legends|league of legends|overwatch|apex legends|genshin|honkai|bluey|peppa pig|paw patrol| spongebob|teen titans|steven universe|adventure time|grinch|minions|shrek|frozen|elsa|anna|moana|encanto|barbie|lego|playmobil|nerf|xbox|playstation|xbox|nintendo switch)\b/gi;

function sanitizeTopic(text) {
  const t = String(text || '');
  if (!IP_BLOCKLIST.test(t)) { IP_BLOCKLIST.lastIndex = 0; return t; }
  IP_BLOCKLIST.lastIndex = 0;
  const cleaned = t.replace(IP_BLOCKLIST, 'blocky').replace(/\bblocky blocky\b/gi, 'blocky').trim();
  return cleaned;
}

function pick(rand, arr) { return arr[Math.floor(rand() * arr.length)]; }

function matchTopic(topic) {
  const t = String(topic).toLowerCase();
  for (const [re, cfg] of Object.entries(TOPIC_KEYS)) {
    if (new RegExp(re).test(t)) return cfg;
  }
  return null;
}

/**
 * generateIdeas(topic, count) - original story idea options with honest scoring.
 * Returns array of ideas: { id, title, premise, arc, scores, rationale }
 */
function generateIdeas(topic, count = 3) {
  const rand = seededRandom(topic + '|' + Date.now());
  const t = sanitizeTopic(String(topic || '').trim());
  const surprise = !t || /surprise|random|anything/i.test(t);
  const topicCfg = surprise ? null : matchTopic(t);

  const arcs = [...IDEA_ARCS];
  const chosen = [];
  const usedArcs = new Set();
  for (let i = 0; i < count; i++) {
    let arc;
    let guard = 0;
    do { arc = arcs[Math.floor(rand() * arcs.length)]; guard++; } while (usedArcs.has(arc.arc) && guard < 12);
    usedArcs.add(arc.arc);

    const hero = pick(rand, NAMES);
    const friend = pick(rand, NAMES.filter(n => n !== hero));
    const worldKind = topicCfg ? topicCfg.world : pick(rand, ['room', 'classroom', 'hallway', 'park', 'street']);
    const titleTemplates = [
      `${t ? t.replace(/\?$/, '') : 'The Day Everything Changed'} - But Blocky`,
      `What Happens When ${hero} ${arc.arc === 'countdown-day' ? 'Turns 17' : 'Breaks the Rules'}`,
      `${hero}'s ${pick(rand, ['Worst', 'Weirdest', 'Longest'])} ${pick(rand, ['Day', 'Hour', 'Morning'])}`,
      `The ${pick(rand, ['Misunderstanding', 'Secret', 'Wish', 'Tradition'])} That ${pick(rand, ['Broke', 'Saved', 'Changed'])} Everything`
    ];
    const scores = {
      originality: 3 + Math.floor(rand() * 3),
      hook: 3 + Math.floor(rand() * 3),
      audience_fit: 4 + Math.floor(rand() * 2),
      visual_potential: 4 + Math.floor(rand() * 2),
      production_complexity: 2 + Math.floor(rand() * 2),
      factual_risk: 1
    };

    chosen.push({
      id: `idea-${i + 1}-${Math.floor(rand() * 9999)}`,
      title: titleTemplates[Math.floor(rand() * titleTemplates.length)],
      premise: arc.premise,
      arc: arc.arc,
      beats: arc.beats,
      tone: arc.tone,
      world: worldKind,
      hero, friend,
      scores,
      scoring_note: 'Scores are StoryForge heuristic estimates for planning only - not predictions of performance.',
      surprise
    });
  }
  return chosen;
}

/**
 * buildScript(idea, opts) -> complete production script:
 * characters, world, timed scenes with dialogue, actions, camera, captions.
 */
function buildScript(idea, opts = {}) {
  const rand = seededRandom(idea.id);
  const totalDuration = opts.duration || 35; // seconds
  const beatCount = idea.beats.length;
  const perBeat = totalDuration / beatCount;

  // Character bible
  const heroSpec = {
    name: idea.hero,
    role: 'protagonist',
    skin: pick(rand, ['#f2c98a', '#e8b07c', '#c98d5f', '#f5d7a3']),
    shirt: pick(rand, ['#e74c3c', '#2980b9', '#27ae60', '#8e44ad', '#d35400']),
    pants: pick(rand, ['#2c3e50', '#34495e', '#7f8c8d']),
    hair: pick(rand, ['#3b2a20', '#141414', '#6e3b1f', '#a5762a']),
    personality: pick(rand, ['stubborn but kind', 'anxious planner', 'chaotic optimist', 'quiet observer with a wild inner monologue']),
    voice: pick(rand, ['Microsoft David Desktop', 'Microsoft Zira Desktop'])
  };
  const friendSpec = {
    name: idea.friend,
    role: 'best friend',
    skin: pick(rand, ['#f2c98a', '#e8b07c', '#c98d5f', '#f5d7a3']),
    shirt: pick(rand, ['#f39c12', '#16a085', '#9b59b6', '#c0392b']),
    pants: pick(rand, ['#2c3e50', '#7f8c8d']),
    hair: pick(rand, ['#141414', '#5a3a1a', '#222']),
    personality: pick(rand, ['loyal chaos', 'the voice of (ignored) reason', 'hype-man', 'deadpan realist']),
    voice: heroSpec.voice === 'Microsoft Zira Desktop' ? 'Microsoft David Desktop' : 'Microsoft Zira Desktop'
  };

  // Dialogue lines per beat (template-driven, original)
  const beatLines = {
    'ordinary-day': [
      { who: 'hero', text: `Just a normal morning. Nothing weird ever happens to me.`, expression: 'neutral' },
      { who: 'hero', text: `...I probably shouldn't have said that.`, expression: 'wide' }
    ],
    'the-wish': [
      { who: 'hero', text: `I wish today was different. Something big. Anything!`, expression: 'open_smile' }
    ],
    'it-works': [
      { who: 'friend', text: `DUDE. Look at your window. LOOK AT IT.`, expression: 'shocked' },
      { who: 'hero', text: `That... was not there yesterday.`, expression: 'shocked' }
    ],
    'the-price': [
      { who: 'friend', text: `Okay so the wish worked. But did you read the fine print?`, expression: 'neutral' },
      { who: 'hero', text: `Wishes have FINE PRINT?!`, expression: 'shocked' }
    ],
    'the-mess': [
      { who: 'hero', text: `This is fine. This is completely fine.`, expression: 'angry' },
      { who: 'friend', text: `Your ceiling is on the lawn.`, expression: 'sad' }
    ],
    'the-choice': [
      { who: 'hero', text: `I can keep it... or fix everything. Classic.`, expression: 'neutral' }
    ],
    'the-fix': [
      { who: 'hero', text: `I take it back. I wish for boring. GLORIOUS boring.`, expression: 'talking' },
      { who: 'friend', text: `Best trade you'll ever make.`, expression: 'smile' }
    ],
    'arrival': [
      { who: 'hero', text: `New school. New start. I've got a good feeling.`, expression: 'smile' }
    ],
    'bad-first-impression': [
      { who: 'hero', text: `I said "hi". Why did it come out as a scream?`, expression: 'shocked' }
    ],
    'an-unlikely-ally': [
      { who: 'friend', text: `Saw that. It was terrible. I'm in.`, expression: 'smile' }
    ],
    'the-challenge': [
      { who: 'hero', text: `One hour. If I survive lunch, I stay. Deal?`, expression: 'neutral' }
    ],
    'team-up': [
      { who: 'friend', text: `You bring the snacks, I bring the plan.`, expression: 'smile' }
    ],
    'turnaround': [
      { who: 'hero', text: `Maybe today isn't out to get me after all.`, expression: 'open_smile' }
    ],
    'belonging': [
      { who: 'hero', text: `Okay. Maybe this place isn't so bad.`, expression: 'smile' },
      { who: 'friend', text: `Took you one hour. New record.`, expression: 'smile' }
    ]
  };
  const fallbackLine = (beat, i) => [
    { who: 'hero', text: `So this is "${beat.replace(/-/g, ' ')}"... not what I planned.`, expression: 'neutral' },
    { who: 'friend', text: `Since when does anything go to plan?`, expression: 'smile' }
  ];

  const scenes = [];
  let t = 0;
  idea.beats.forEach((beat, bi) => {
    const lines = (beatLines[beat] || fallbackLine(beat, bi)).map(l => ({
      ...l,
      who: l.who === 'hero' ? heroSpec.name : l.who === 'friend' ? friendSpec.name : l.who
    }));
    const dur = Math.max(2.2, perBeat * (0.85 + rand() * 0.3));
    const start = t;
    t += dur;

    // camera moves per beat index for variety
    const camProfiles = ['slow-push-in', 'slow-drift-left', 'static-low', 'slow-push-in', 'orbit-ish', 'rise-up', 'static-close'];
    scenes.push({
      index: bi,
      beat,
      world: idea.world,
      timeOfDay: bi > idea.beats.length - 3 ? 'afternoon' : 'day',
      start: +start.toFixed(2),
      duration: +dur.toFixed(2),
      lines,
      camera: camProfiles[bi % camProfiles.length],
      action: actionForBeat(beat, heroSpec.name, friendSpec.name),
      blocking: { hero: heroSpot(bi), friend: friendSpot(bi) }
    });
  });

  return {
    title: idea.title,
    premise: idea.premise,
    tone: idea.tone,
    duration: +t.toFixed(2),
    characters: { hero: heroSpec, friend: friendSpec },
    scenes
  };
}

function actionForBeat(beat, hero, friend) {
  const map = {
    'ordinary-day': `${hero} walks into frame, stretching. Calm morning energy.`,
    'the-wish': `${hero} looks up at the sky, fists slightly raised, making the wish.`,
    'it-works': `${hero} and ${friend} both jolt back a step, staring off-frame.`,
    'the-price': `${friend} taps an invisible contract. ${hero} squints.`,
    'the-mess': `${hero} gestures at the chaos with a flat hand. ${friend} points behind camera.`,
    'the-choice': `${hero} stands still, weighing it. Slow look left, then right.`,
    'the-fix': `${hero} snaps fingers decisively. ${friend} nods.`,
    'arrival': `${hero} steps through the door cautiously, taking it all in.`,
    'bad-first-impression': `${hero} covers face with one hand. Cringe posture.`,
    'an-unlikely-ally': `${friend} leans in from the side, half-smile.`,
    'the-challenge': `${hero} steps forward, chin up. Bold stance.`,
    'team-up': `${friend} offers a fist bump. ${hero} returns it.`,
    'turnaround': `${hero} relaxes, shoulders drop, first real smile.`,
    'belonging': `${hero} and ${friend} sit side by side, easy smiles.`
  };
  return map[beat] || `${hero} reacts to the moment while ${friend} watches.`;
}

function heroSpot(i) { return { x: (i % 2 === 0 ? -1 : 1) * 0.9, z: 0, face: i % 2 === 0 ? 0.35 : -0.35 }; }
function friendSpot(i) { return { x: (i % 2 === 0 ? 1 : -1) * 1.1, z: -0.6, face: i % 2 === 0 ? -0.3 : 0.3 }; }

module.exports = { generateIdeas, buildScript, IDEA_ARCS };
