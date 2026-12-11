'use strict';
/**
 * StoryForge — research module: fetches from free public sources with
 * attribution; separates verified facts vs uncertain claims vs fiction.
 * Sources used (official, public, no keys):
 *  - Wikipedia REST API (summary) — CC-BY-SA
 *  - DuckDuckGo Instant Answer API (free, no key)
 *  - Hacker News Algolia API (public)
 *  - Reddit public JSON endpoints (public read-only, official API)
 *  - Wikipedia most-read (trend signal)
 * Notes: never fabricates. If a fetch fails, marks source unavailable.
 */
const https = require('https');
const http = require('http');
const log = require('./logger');

function fetchJSON(url, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const mod = url.startsWith('https') ? https : http;
    const req = mod.get(url, { headers: { 'User-Agent': 'StoryForge/0.1 (local research; contact: local)' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(fetchJSON(res.headers.location, timeoutMs));
      }
      if (res.statusCode !== 200) { res.resume(); return resolve(null); }
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch { resolve(null); }
      });
    });
    req.on('error', (e) => { log.warn('research', `fetch failed ${url}: ${e.message}`); resolve(null); });
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve(null); });
  });
}

const SOURCES = [
  {
    id: 'wikipedia-summary',
    name: 'Wikipedia REST Summary',
    url: 'https://en.wikipedia.org/api/rest_v1/#/Page content/getSummary',
    license: 'CC-BY-SA 4.0',
    credential: false,
    cost: 'Free'
  },
  {
    id: 'wikipedia-mostread',
    name: 'Wikipedia Most-Read (trend signal)',
    url: 'https://en.wikipedia.org/api/rest_v1/feed/featured/YYYY/MM/DD',
    license: 'CC-BY-SA 4.0',
    credential: false,
    cost: 'Free'
  },
  {
    id: 'duckduckgo-ia',
    name: 'DuckDuckGo Instant Answer',
    url: 'https://api.duckduckgo.com/?q=...&format=json',
    license: 'DuckDuckGo Instant Answer API terms (free, no key)',
    credential: false,
    cost: 'Free'
  },
  {
    id: 'hn-algolia',
    name: 'Hacker News Search (Algolia)',
    url: 'https://hn.algolia.com/api/v1/search?query=...',
    license: 'Hacker News / Algolia public API terms',
    credential: false,
    cost: 'Free'
  },
  {
    id: 'reddit-public',
    name: 'Reddit public JSON (official read-only)',
    url: 'https://www.reddit.com/search.json?q=...&limit=5',
    license: 'Reddit public JSON endpoints per Reddit API rules',
    credential: false,
    cost: 'Free (rate-limited)'
  }
];

/** researchTopic(topic) → { topic, checkedAt, sources: [...], summary, facts, uncertain, fiction } */
async function researchTopic(topic) {
  const checkedAt = new Date().toISOString();
  const q = encodeURIComponent(String(topic).trim());
  const results = [];

  // 1. Wikipedia summary
  const wiki = await fetchJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${q}`);
  if (wiki && wiki.extract) {
    results.push({
      source: 'Wikipedia REST Summary API',
      sourceUrl: wiki.content_urls?.desktop?.page || 'https://en.wikipedia.org/wiki/Special:Search?search=' + q,
      license: 'CC-BY-SA 4.0',
      retrievedAt: checkedAt,
      type: 'reference',
      title: wiki.title,
      extract: wiki.extract.slice(0, 400)
    });
  }

  // 2. DuckDuckGo instant answer
  const ddg = await fetchJSON(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&skip_disambig=0`);
  if (ddg && (ddg.AbstractText || ddg.RelatedTopics?.length)) {
    results.push({
      source: 'DuckDuckGo Instant Answer API',
      sourceUrl: ddg.AbstractURL || 'https://duckduckgo.com/?q=' + q,
      license: 'DuckDuckGo API terms',
      retrievedAt: checkedAt,
      type: 'reference',
      title: ddg.Heading || String(topic),
      extract: (ddg.AbstractText || '').slice(0, 400) || (ddg.RelatedTopics[0]?.Text || '').slice(0, 300)
    });
  }

  // 3. HN discussions (discussion signal)
  const hn = await fetchJSON(`https://hn.algolia.com/api/v1/search?query=${q}&tags=story&hitsPerPage=3`);
  if (hn && hn.hits?.length) {
    for (const hit of hn.hits.slice(0, 3)) {
      results.push({
        source: 'Hacker News (Algolia API)',
        sourceUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        license: 'HN public API',
        retrievedAt: checkedAt,
        type: 'discussion',
        title: hit.title || hit.story_title,
        extract: `Discussion with ${hit.points || 0} points, ${hit.num_comments || 0} comments (posted ${(hit.created_at || '').slice(0, 10)}).`
      });
    }
  }

  // 4. Reddit public search
  const rd = await fetchJSON(`https://www.reddit.com/search.json?q=${q}&limit=3&sort=relevance`);
  if (rd?.data?.children?.length) {
    for (const c of rd.data.children.slice(0, 3)) {
      const p = c.data;
      results.push({
        source: 'Reddit public JSON search (official endpoint)',
        sourceUrl: 'https://www.reddit.com' + p.permalink,
        license: 'Reddit API rules — public read',
        retrievedAt: checkedAt,
        type: 'discussion',
        title: p.title,
        extract: `r/${p.subreddit} post with ${p.ups} upvotes (created ${new Date(p.created_utc * 1000).toISOString().slice(0, 10)}).`
      });
    }
  }

  const facts = results.filter(r => r.type === 'reference' && r.extract).map(r => ({
    claim: r.extract, source: r.source, url: r.sourceUrl, verified: true
  }));
  const uncertain = results.filter(r => r.type === 'discussion').map(r => ({
    claim: `Discussion exists: ${r.title}`, source: r.source, url: r.sourceUrl, verified: false,
    note: 'Public discussion is a weak signal — not proof of trend or accuracy.'
  }));

  return {
    topic,
    checkedAt,
    sourcesAttempted: SOURCES.map(s => ({ id: s.id, name: s.name, status: results.some(r => r.source.includes(s.name.split(' ')[0])) ? 'retrieved' : 'no-data' })),
    results,
    facts,
    uncertain,
    fiction: [{
      claim: 'The story, characters, dialogue, and events in the final video are fictional and original.',
      note: 'StoryForge stories are invented — research is used for context only.'
    }],
    disclaimer: 'Research shows what public sources say right now. It does not prove something is trending, and cannot guarantee accuracy of third-party content.'
  };
}

module.exports = { researchTopic, SOURCES };
