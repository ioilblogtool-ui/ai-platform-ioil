// 콘텐츠 소재 수집: 출처를 읽고 점수를 매겨 브랜드의 소재함에 넣는다. 한 출처의 실패가 다른 출처를 멈추지 않는다.
const supabase = require('../supabase');
const { readAll } = require('../readAll');
const { alertError, errorKind } = require('../errorAlert');
const { sourcesFor } = require('./sources');
const { scoreRows, pickTopics } = require('./topics');

const COOLDOWN_MS = 5 * 60 * 1000;  // 출처를 자주 부르지 않게
const KEEP_NEW_DAYS = 14;           // 고르지 않은 소재가 목록에서 사라진 뒤 지우기까지

const running = new Set();
const isRunning = (brandId) => running.has(brandId);
const isTooSoon = (brand, now = Date.now()) => now - (Date.parse(brand.last_try_at) || 0) < COOLDOWN_MS;

function check({ data, error }) {
  if (error) throw error;
  return data;
}

/** 브랜드 하나를 수집한다. 이미 도는 중이면 null */
async function collectBrand(brand, { sources, now = new Date().toISOString() } = {}) {
  if (running.has(brand.id)) return null;
  running.add(brand.id);
  const save = async (patch) => check(await supabase.from('studio_brands').update(patch).eq('id', brand.id).eq('user_id', brand.user_id));
  try {
    await save({ last_try_at: now });
    const time = Date.parse(now);
    const found = [];
    const results = await Promise.all((sources ?? sourcesFor(brand, time)).map(async (src) => {
      try {
        const rows = scoreRows(src.group ?? src.name, await src.read(), time);
        found.push(...rows);
        return { name: src.name, count: rows.length, error: '' };
      } catch (err) {
        return { name: src.name, count: 0, error: String(err.cause?.code || err.message).slice(0, 100) };
      }
    }));
    const worked = results.some((r) => !r.error);
    if (worked) {
      const existing = new Map((await readAll(() => supabase.from('studio_topics').select('id, url_key, origin, first_seen_at').eq('brand_id', brand.id))).map((t) => [t.url_key, t]));
      // 상태와 메모는 보내지 않는다: 수집하는 동안 화면에서 바꾼 값을 덮지 않게
      const rows = pickTopics(found, existing, now).map((t) => ({ ...t, user_id: brand.user_id, brand_id: brand.id }));
      for (let i = 0; i < rows.length; i += 200) check(await supabase.from('studio_topics').upsert(rows.slice(i, i + 200), { onConflict: 'brand_id,url_key' }));
      const cutoff = new Date(time - KEEP_NEW_DAYS * 864e5).toISOString();
      check(await supabase.from('studio_topics').delete().eq('brand_id', brand.id).eq('origin', 'collected').eq('status', 'new').eq('note', '').eq('plan', '').lt('last_seen_at', cutoff));
    } else {
      void alertError({ where: '콘텐츠 소재 수집: 모든 출처 실패', kind: 'collect_failed' });
    }
    await save({ source_results: results, ...(worked ? { last_success_at: now } : {}) });
    console.log(`[studio] 수집 끝: ${results.filter((r) => !r.error).length}/${results.length}곳 성공`);
    return results;
  } finally {
    running.delete(brand.id);
  }
}

/** 응답을 기다리지 않는 수집. 실패는 로그와 알림으로 남긴다 */
function collectInBackground(brand) {
  return collectBrand(brand).catch((err) => {
    console.error('[studio] 수집 오류:', errorKind(err));
    void alertError({ where: '콘텐츠 소재 수집', kind: errorKind(err) });
  });
}

/** 자동 수집을 켠 브랜드를 하나씩 수집한다 */
async function collectDue() {
  const brands = await readAll(() => supabase.from('studio_brands').select('*').eq('auto_collect', true));
  for (const brand of brands) if (!isTooSoon(brand)) await collectInBackground(brand);
}

module.exports = { collectBrand, collectInBackground, collectDue, isRunning, isTooSoon };
