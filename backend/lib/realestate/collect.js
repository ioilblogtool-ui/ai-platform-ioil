// 관심 단지의 실거래 수집: 시·군·구의 한 달 자료를 받아 → 등록된 단지의 거래만 골라 → DB와 맞춘다.
// 신고는 계약 뒤 30일까지 들어오고 나중에 해제·정정되므로 최근 달은 매일 다시 받는다.
const supabase = require('../supabase');
const { alertError, errorKind } = require('../errorAlert');
const { kstDate } = require('../kst');
const { readAll } = require('../readAll');
const molit = require('./molit');
const { listComplexes, belongsTo } = require('./complexes');
const { monthsBefore } = require('./summary');

const HISTORY_MONTHS = 36;   // 처음 등록할 때 받는 기간
const DAILY_MONTHS = 4;      // 매일 다시 받는 기간
const WEEKLY_MONTHS = 12;    // 일요일에는 늦게 해제된 거래까지 본다
const LISTING_MONTHS = 6;    // 단지를 고를 때 살피는 기간
const LISTING_TTL_MS = 6 * 60 * 60_000;
const LISTING_MAX = 50;
const CALL_DELAY_MS = 150;
const EMPTY_SUSPECT = 5;

const running = new Map();         // 수집 중이거나 기다리는 시·군·구 → 작업 수
const hold = (code) => running.set(code, (running.get(code) ?? 0) + 1);
const release = (code) => { if (running.get(code) > 1) running.set(code, running.get(code) - 1); else running.delete(code); };
let queue = Promise.resolve();     // 한 번에 한 지역씩

function check({ data, error }) {
  if (error) throw error;
  return data;
}
const recentMonths = (today, n) => Array.from({ length: n }, (_, i) => monthsBefore(`${today.slice(0, 7)}-01`, i).slice(0, 7).replace('-', ''));

// ── 단지 목록 (고르기용, 메모리에만 둔다) ──
const listings = new Map(); // lawdCd → { at, promise }
const hasListing = (lawdCd) => Date.now() - (listings.get(lawdCd)?.at ?? 0) < LISTING_TTL_MS;
function loadListing(lawdCd, { fetchMonth = molit.fetchMonth } = {}) {
  if (hasListing(lawdCd)) return listings.get(lawdCd).promise;
  const promise = (async () => {
    const trades = [];
    for (const ym of recentMonths(kstDate(), LISTING_MONTHS)) {
      const [sale, rent] = await Promise.all(['sale', 'rent'].map((s) => fetchMonth(s, lawdCd, ym)));
      trades.push(...sale, ...rent);
    }
    return listComplexes(trades);
  })();
  const entry = { at: Date.now(), promise };
  listings.delete(lawdCd);
  listings.set(lawdCd, entry);
  if (listings.size > LISTING_MAX) listings.delete(listings.keys().next().value);
  promise.catch(() => { if (listings.get(lawdCd) === entry) listings.delete(lawdCd); }); // 실패는 기억하지 않는다
  return promise;
}

// ── 저장 ──
const keyOf = (r) => [r.kind, r.deal_date, Number(r.area), r.floor, Number(r.price), Number(r.monthly_rent), r.ordinal].join('|');
const DETAILS = ['canceled', 'contract', 'renewal_right', 'dealing'];

function toRows(trades, { complexId, source, ym, firstSeenAt }) {
  const counts = new Map();
  // 같은 내용이 해제된 뒤 다시 신고되면 둘 다 온다. 순번이 매번 같도록 해제된 것을 앞에 둔다
  return [...trades].sort((a, b) => Number(b.canceled) - Number(a.canceled)).map((t) => {
    const row = {
      complex_id: complexId, source, deal_ym: ym, kind: t.kind, deal_date: t.date, area: t.area, floor: t.floor, price: t.price,
      monthly_rent: t.monthlyRent, ordinal: 0, canceled: t.canceled, contract: t.contract, renewal_right: t.renewalRight, dealing: t.dealing, first_seen_at: firstSeenAt,
    };
    const same = keyOf(row);
    row.ordinal = counts.get(same) ?? 0;
    counts.set(same, row.ordinal + 1);
    return row;
  });
}

/** 한 단지의 한 달 자료를 DB와 맞춘다. 처음 본 시각은 새로 넣는 거래에만 적는다 */
async function syncMonth(complex, source, ym, trades, now) {
  const saved = await readAll(() => supabase.from('apt_trades').select('*').eq('complex_id', complex.id).eq('source', source).eq('deal_ym', ym));
  const byKey = new Map(saved.map((r) => [keyOf(r), r]));
  const fresh = [];
  for (const row of toRows(trades, { complexId: complex.id, source, ym, firstSeenAt: complex.backfilled_at ? now : null })) {
    const old = byKey.get(keyOf(row));
    if (!old) { fresh.push(row); continue; }
    byKey.delete(keyOf(row));
    if (DETAILS.some((k) => old[k] !== row[k])) {
      check(await supabase.from('apt_trades').update(Object.fromEntries(DETAILS.map((k) => [k, row[k]]))).eq('id', old.id));
    }
  }
  if (fresh.length) check(await supabase.from('apt_trades').insert(fresh));
  const gone = [...byKey.values()].map((r) => r.id); // 정정되어 자료에서 사라진 거래
  for (let i = 0; i < gone.length; i += 100) check(await supabase.from('apt_trades').delete().in('id', gone.slice(i, i + 100)));
  return saved.length;
}

async function collectDistrict(lawdCd, complexes, { fetchMonth, now, wait }) {
  const ids = complexes.map((c) => c.id);
  const mark = async (patch) => check(await supabase.from('apt_complexes').update(patch).in('id', ids));
  await mark({ last_try_at: now });
  try {
    const today = kstDate(new Date(now));
    const daily = recentMonths(today, new Date(`${today}T00:00:00Z`).getUTCDay() === 0 ? WEEKLY_MONTHS : DAILY_MONTHS);
    const months = complexes.some((c) => !c.backfilled_at) ? recentMonths(today, HISTORY_MONTHS) : daily;
    for (const ym of months) {
      const targets = complexes.filter((c) => !c.backfilled_at || daily.includes(ym));
      const results = await Promise.all(['sale', 'rent'].map(async (source) => ({ source, trades: await fetchMonth(source, lawdCd, ym) })));
      for (const { source, trades } of results) {
        // 지역 전체가 0건인데 저장된 거래가 여럿이면 자료 이상으로 보고 지우지 않는다
        if (!trades.length) {
          const kept = check(await supabase.from('apt_trades').select('id').in('complex_id', ids).eq('source', source).eq('deal_ym', ym).limit(EMPTY_SUSPECT));
          if (kept.length === EMPTY_SUSPECT) throw new molit.MolitError(`실거래가 ${ym} 자료가 비어 있어 저장된 거래를 그대로 두었습니다.`, 'MOLIT_EMPTY');
        }
        for (const c of targets) await syncMonth(c, source, ym, trades.filter((t) => belongsTo(c, t)), now);
      }
      await wait(CALL_DELAY_MS);
    }
    await mark({ last_success_at: now, error: '' });
    const first = complexes.filter((c) => !c.backfilled_at).map((c) => c.id);
    if (first.length) check(await supabase.from('apt_complexes').update({ backfilled_at: now }).in('id', first));
    return true;
  } catch (err) {
    console.error(`[apartments] ${lawdCd} 수집 실패:`, err.message);
    alertError({ where: '아파트 실거래 수집', kind: errorKind(err) });
    await mark({ error: err instanceof molit.MolitError ? err.message : '실거래를 저장하지 못했습니다.' });
    return false;
  }
}

/** 등록된 단지가 있는 지역을 차례로 수집한다. lawdCds를 주면 그 지역만 */
function collect(lawdCds, { fetchMonth = molit.fetchMonth, now, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) } = {}) {
  const only = lawdCds && [...new Set(lawdCds)];
  only?.forEach(hold);
  const job = queue.then(async () => {
    const at = now ?? new Date().toISOString();
    const watches = await readAll(() => supabase.from('apt_watches').select('id, complex_id'));
    const watched = new Set(watches.map((w) => w.complex_id));
    const complexes = (await readAll(() => supabase.from('apt_complexes').select('*')))
      .filter((c) => watched.has(c.id) && (!only || only.includes(c.lawd_cd)));
    const groups = Map.groupBy(complexes, (c) => c.lawd_cd);
    let ok = 0;
    for (const [code, list] of groups) {
      hold(code);
      try {
        if (await collectDistrict(code, list, { fetchMonth, now: at, wait })) ok += 1;
      } finally { release(code); }
    }
    console.log(`[apartments] 수집 끝: ${ok}/${groups.size}개 지역 성공`);
  }).finally(() => only?.forEach(release));
  queue = job.catch(() => {}); // 실패해도 다음 수집은 돈다
  return job;
}

/** 응답을 기다리지 않는 수집 */
function collectInBackground(lawdCds) {
  collect(lawdCds).catch((err) => {
    console.error('[apartments] 수집 오류:', err.message);
    alertError({ where: '아파트 실거래 수집', kind: errorKind(err) });
  });
}

module.exports = { HISTORY_MONTHS, collect, collectInBackground, loadListing, hasListing, isRunning: (lawdCd) => running.has(lawdCd) };
