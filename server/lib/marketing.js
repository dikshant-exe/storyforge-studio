'use strict';
/**
 * StoryForge — marketing kit generator: honest titles, thumbnail concepts,
 * description, tags/hashtags, posting copy. No fake stats or promises.
 */
function seededRandom(seed) {
  let s = 0;
  for (let i = 0; i < String(seed).length; i++) s = (s * 31 + String(seed).charCodeAt(i)) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function generateKit(script, opts = {}) {
  const rand = seededRandom(script.title + (opts.seed || ''));
  const hero = script.characters.hero.name;
  const friend = script.characters.friend.name;
  const premise = script.premise;

  const titleTemplates = [
    `${script.title}`,
    `${hero} Wished For ONE Thing — It Went Too Far`,
    `What Happens When ${hero} Turns 17`,
    `The Wish That Broke ${hero}'s Whole Day`,
    `${hero} vs The Fine Print (You Won't Expect This)`,
    `I Watched What Happened To ${hero} — Broke Me`
  ];
  const titles = titleTemplates.slice(0, 4 + Math.floor(rand() * 2));

  const hooks = [
    `Hook: open on ${hero} mid-wish — freeze on the moment it comes true.`,
    `Hook: cold-open on the chaos aftermath, then '12 hours earlier'.`,
    `Hook: ${hero} looks straight at camera: 'I made one wish. ONE.'`,
    `Hook: rapid 3-shot montage of the day falling apart, then title card.`
  ];

  const thumbnailConcepts = [
    `${hero} shocked expression (wide eyes, open mouth), split-shot with glowing wish effect — bold 3-word text: 'IT WORKED?'`,
    `${hero} and ${friend} back-to-back, chaos boxes flying behind — text: 'ONE WISH'.`,
    `Close-up on ${hero}'s face, half in shadow — text: 'THE FINE PRINT'.`,
    `${hero} mid-scream, ${friend} laughing in background — text: 'WHY?!'.`
  ];

  const description = [
    `${premise}`,
    ``,
    `An original blocky story short made with StoryForge — all characters, voices, and music are original creations.`,
    ``,
    `#shorts #story #animation #blocky #storyforge`
  ].join('\n');

  const tags = ['shorts', 'animation', 'story', 'original story', 'blocky animation', '3d story', 'storyforge', 'comedy short', 'animated short', 'family friendly'];

  const hashtags = ['#shorts', '#animation', '#storytime', '#original', '#storyforge'];

  const postingCopy = [
    `New short: ${script.title} — ${premise} Watch to the end 👀`,
    `Made a thing: ${hero}'s wish goes sideways. Full video on YouTube 🎬`,
    `${script.title} is live! If blocky chaos is your thing, this one's for you.`
  ];

  return {
    titles,
    recommendedTitle: titles[0],
    hooks,
    thumbnailConcepts,
    description,
    tags,
    hashtags,
    postingCopy,
    honesty: {
      note: 'Titles/hooks are options to test — StoryForge does not guarantee views, virality, or engagement.',
      noFakeStats: true
    }
  };
}

module.exports = { generateKit };
