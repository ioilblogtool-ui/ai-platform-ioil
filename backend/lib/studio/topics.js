// 콘텐츠 소재를 거르고 점수를 매기는 규칙 (순수 함수). AI를 쓰지 않는다.
// 점수 100 = 수집처 안의 인기 순위 50 + 최신성 20 + 화면으로 보여 주기 좋은 말 30
const DAY = 864e5;
const DAYS = 14;            // 최근 며칠까지 볼지
const MAX_NEW = 60;         // 한 번에 새로 넣을 소재
const MAX_PER_SOURCE = 12;  // 한 수집처가 목록을 다 차지하지 않게

const VISUAL = /\b(videos?|images?|photos?|3d|motion|animat\w*|design\w*|websites?|games?|slides?|music|voice|avatars?|render\w*|canvas|draw\w*|posters?|comics?|maps?|remotion|shorts|reels?|blender)\b/i;
// 다루지 않을 소재: 성인·무검열, 얼굴 바꾸기, 음성 복제, 탈옥, 워터마크 제거
const BLOCK = /uncensored|nsfw|nude|undress|(face|head)[- ]?swap|deepfake|voice[- ]?clon|jailbreak|破甲|pojia|remove watermark|watermark remov/i;
const TRACKING = /^(utm_.*|mtm_.*|fbclid|gclid|si)$/;

/** 같은 글인지 견줄 주소. http(s)가 아니거나 너무 길면 null */
function urlKey(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.href.length > 500) return null;
  for (const name of [...u.searchParams.keys()]) if (TRACKING.test(name)) u.searchParams.delete(name);
  return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`;
}

/**
 * 한 수집처에서 온 글에 점수를 매긴다. 인기 숫자는 단위가 제각각이라 같은 수집처 안의 순위로 바꿔 견준다.
 * rows: [{ title, url, popularity(null 가능), unit, at, trending }]  trending: 만든 날과 상관없이 지금 뜨는 목록
 */
function scoreRows(source, rows, now) {
  const kept = rows.filter((r) => r.title && urlKey(r.url) && !BLOCK.test(`${r.title} ${r.url}`) && (r.trending || now - Date.parse(r.at) < DAYS * DAY));
  const sorted = kept.map((r) => r.popularity ?? 0).sort((a, b) => a - b);
  return kept.map((r) => {
    const rank = r.popularity === null ? 0.4 : sorted.length < 2 ? 0.5 : sorted.filter((p) => p < r.popularity).length / (sorted.length - 1);
    const fresh = r.trending ? 0.5 : Math.min(1, Math.max(0, 1 - (now - Date.parse(r.at)) / (DAYS * DAY)));
    const at = Date.parse(r.at);
    return {
      source, title: r.title.slice(0, 200), url: r.url, url_key: urlKey(r.url),
      popularity: r.popularity === null ? null : Math.round(r.popularity), popularity_unit: r.unit ?? '',
      published_at: Number.isNaN(at) ? null : new Date(at).toISOString(),
      score: Math.round(rank * 50 + fresh * 20 + (VISUAL.test(r.title) ? 30 : 0)),
    };
  });
}

/** 같은 주소는 점수가 높은 것만 남긴다 */
function dedupe(topics) {
  const byKey = new Map();
  for (const t of topics) if (!byKey.has(t.url_key) || byKey.get(t.url_key).score < t.score) byKey.set(t.url_key, t);
  return [...byKey.values()].sort((a, b) => b.score - a.score);
}

/**
 * 저장할 소재를 고른다. 있던 소재는 인기와 점수만 새로 하고, 직접 넣은 소재는 건드리지 않는다.
 * existing: Map(url_key → { origin, first_seen_at })
 */
function pickTopics(topics, existing, now) {
  const perSource = {};
  let fresh = 0;
  return dedupe(topics).flatMap((t) => {
    const old = existing.get(t.url_key);
    if (old?.origin === 'manual') return [];
    if (!old) {
      if (fresh >= MAX_NEW || (perSource[t.source] ?? 0) >= MAX_PER_SOURCE) return [];
      perSource[t.source] = (perSource[t.source] ?? 0) + 1;
      fresh++;
    }
    return [{ ...t, origin: 'collected', first_seen_at: old?.first_seen_at ?? now, last_seen_at: now }];
  });
}

module.exports = { DAYS, MAX_NEW, MAX_PER_SOURCE, urlKey, scoreRows, dedupe, pickTopics };
