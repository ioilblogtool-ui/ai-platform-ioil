// 해외 소재를 읽는 곳. 공개 API와 RSS에서 제목·링크·인기 숫자만 가져온다. 영상과 본문은 받지 않는다.
// 주소는 여기 적은 곳뿐이다. 사용자가 적은 주소를 서버가 대신 열지 않는다 (유튜브는 형식을 검사한 채널 ID만 받는다).
const { DAYS } = require('./topics');

const UA = 'topic-collector/1.0';
const FEEDS = {
  TechCrunch: 'https://techcrunch.com/category/artificial-intelligence/feed/',
  'The Decoder': 'https://the-decoder.com/feed/',
  'Ars Technica': 'https://arstechnica.com/ai/feed/',
  Wired: 'https://www.wired.com/feed/tag/ai/latest/rss',
  'MIT Tech Review': 'https://www.technologyreview.com/topic/artificial-intelligence/feed',
  'Claude Code': 'https://github.com/anthropics/claude-code/releases.atom',
};
/** 새 브랜드를 만들 때 채워 두는 값. 브랜드마다 화면에서 바꾼다 */
const DEFAULTS = {
  keywords: ['claude', 'ai video', 'remotion', 'motion graphics', 'image generation', 'vibe coding', 'ai agent'],
  youtube: [
    { name: 'Futurepedia', id: 'UC_RovKmk0OCbuZjA8f08opw' }, { name: 'Matt Wolfe', id: 'UChpleBmo18P08aKCIgti38g' },
    { name: 'The AI Advantage', id: 'UCHhYXsLBEVVnbvsq57n1MTQ' }, { name: 'Fireship', id: 'UCsBjURrPoezykLs9EqgamOA' },
    { name: 'Matthew Berman', id: 'UCawZsQWqfGSbCI5yjkdVkTA' }, { name: 'AI Explained', id: 'UCNJ1Ymd5yFuUPtn21xtRbbw' },
  ],
};

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const ENTITIES = { quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', amp: '&' };
/** 태그와 기호 표기를 걷어 낸 한 줄 */
const clean = (s) => String(s ?? '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(x?)([0-9a-f]+)|(quot|apos|lt|gt|nbsp|amp));/gi, (m, hex, code, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    try { return String.fromCodePoint(parseInt(code, hex ? 16 : 10)); } catch { return m; }
  })
  .replace(/\s+/g, ' ').trim();
const pick = (xml, re) => clean(xml.match(re)?.[1]);

const parseYoutube = (xml) => xml.split('<entry>').slice(1).map((e) => ({
  title: pick(e, /<title>([\s\S]*?)<\/title>/), url: pick(e, /<link[^>]*href="([^"]+)"/),
  popularity: Number(e.match(/views="(\d+)"/)?.[1] ?? 0), unit: '회', at: pick(e, /<published>([^<]+)/),
}));
/** RSS와 Atom. 인기 숫자가 없다 */
const parseFeed = (xml) => xml.split(/<(?:item|entry)[ >]/).slice(1).map((e) => ({
  title: pick(e, /<title[^>]*>([\s\S]*?)<\/title>/), url: pick(e, /<link>([\s\S]*?)<\/link>/) || pick(e, /<link[^>]*href="([^"]+)"/),
  popularity: null, at: pick(e, /<(?:pubDate|published|updated)>([^<]+)/),
}));
const named = (name, text) => (clean(text) ? `${name}: ${clean(text)}` : name);

/** 브랜드 설정 → [{ name, group, read() }]. group은 목록에 적을 수집처 이름 */
function sourcesFor({ keywords = [], youtube = [] }, now = Date.now()) {
  const since = now - DAYS * 864e5;
  return [
    { name: 'GitHub', read: async () => JSON.parse(await get(`https://api.github.com/search/repositories?q=topic:ai+created:>${new Date(since).toISOString().slice(0, 10)}&sort=stars&order=desc&per_page=40`))
      .items.map((r) => ({ title: named(r.full_name, r.description), url: r.html_url, popularity: r.stargazers_count, unit: '별', at: r.created_at })) },
    { name: 'Hugging Face', read: async () => JSON.parse(await get('https://huggingface.co/api/spaces?sort=trendingScore&limit=40&full=true'))
      .map((s) => ({ title: named(s.id, s.cardData?.short_description), url: `https://huggingface.co/spaces/${s.id}`, popularity: s.trendingScore ?? 0, unit: '인기점수', at: s.lastModified || s.createdAt, trending: true })) },
    ...keywords.map((k) => ({ name: `Show HN (${k})`, group: 'Show HN', read: async () =>
      JSON.parse(await get(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(k)}&tags=show_hn&numericFilters=created_at_i>${Math.floor(since / 1000)}&hitsPerPage=30`))
        .hits.map((h) => ({ title: clean(h.title), url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, popularity: h.points || 0, unit: '점', at: h.created_at })) })),
    ...youtube.map((c) => ({ name: `YouTube ${c.name}`, read: async () => parseYoutube(await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(c.id)}`)) })),
    ...Object.entries(FEEDS).map(([name, url]) => ({ name, read: async () => parseFeed(await get(url)) })),
  ];
}

module.exports = { DEFAULTS, sourcesFor, parseYoutube, parseFeed, clean };
