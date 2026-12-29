// 채용 공고 수집: 출처별 목록 → DB에 합치기 → 관심 직군 공고만 상세를 읽어 판단 → 저장.
// 공고 전문은 저장하지 않는다. 한 출처의 실패가 다른 출처를 멈추지 않는다.
const { createHash } = require('node:crypto');
const supabase = require('../supabase');
const { alertError, errorKind } = require('../errorAlert');
const { SOURCES, sleep } = require('./sources');
const { compileCriteria } = require('./criteria');
const { judge, inField, careerOf } = require('./judge');

const RULES_VERSION = 2;               // judge.js와 needs.js의 규칙을 바꾸면 올린다 → 다음 수집에서 전체를 다시 판단
const DETAIL_DELAY_MS = 700;
const DETAIL_MAX_AGE_MS = 3 * 864e5;   // 바뀐 것이 없어도 3일에 한 번은 상세를 다시 읽는다
const MAX_HTTP_FAILURES = 5;           // 상세 요청이 연달아 거부되면 그 출처는 그만 부른다
const KEEP_CLOSED_DAYS = 30;           // 표시하지 않은 종료 공고를 지우기까지
const MAX_CHANGES = 20;
const PAGE = 1000;

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

const runningUsers = new Set();
const isRunning = (userId) => runningUsers.has(userId);

/** 수집을 허용한 사용자. 채용 사이트 약관이 제3자 제공을 제한하므로 지정한 한 계정에서만 수집한다 */
const recruitUserId = () => (process.env.RECRUIT_USER_ID || '').trim();
const isEnabled = (userId) => !!recruitUserId() && recruitUserId() === userId;

function check({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

/** 조회 한도(1000행)를 넘겨도 전부 읽는다 */
async function fetchAllJobs(userId, columns = '*', sourceKey) {
  const all = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from('recruit_jobs').select(columns).eq('user_id', userId);
    if (sourceKey) q = q.eq('source_key', sourceKey);
    const rows = check(await q.order('first_seen_at', { ascending: false }).order('id').range(from, from + PAGE - 1));
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

// mark는 넣지 않는다: 수집하는 동안 화면에서 바꾼 관심·숨김 표시를 덮어쓰지 않게
const COLUMNS = ['user_id', 'source_key', 'external_id', 'company', 'title', 'category', 'location', 'employment', 'career', 'min_years', 'max_years',
  'deadline', 'url', 'judgement', 'changes', 'first_seen_at', 'last_seen_at', 'closed_at', 'list_hash', 'text_hash', 'rules_hash', 'detail_at'];
async function saveJobs(rows) {
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200).map((r) => Object.fromEntries(COLUMNS.map((c) => [c, r[c] ?? null])));
    check(await supabase.from('recruit_jobs').upsert(chunk, { onConflict: 'user_id,source_key,external_id' }));
  }
}

/** 사이트에서 온 목록 항목을 저장할 형태로 다듬는다 */
function cleanItem(p) {
  const minYears = Number.isInteger(p.minYears) && p.minYears > 0 ? p.minYears : null;
  const item = {
    externalId: clip(p.externalId, 100), company: clip(p.company, 100), title: clip(p.title, 300), category: clip(p.category, 200),
    location: clip(p.location, 200), employment: clip(p.employment, 60), careerText: clip(p.careerText, 60), minYears,
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(p.deadline || '') && !isNaN(new Date(p.deadline)) ? p.deadline : null, url: clip(p.url, 500),
  };
  item.career = careerOf(item);
  return item;
}

/** 새 목록을 기존 행에 합친다. 처음 본 날, 마감 변경, 종료를 남긴다 */
function mergeList(byId, items, { userId, sourceKey, now, canClose }) {
  const seen = new Set();
  for (const p of items) {
    seen.add(p.externalId);
    const old = byId.get(p.externalId);
    const row = old || { user_id: userId, source_key: sourceKey, external_id: p.externalId, first_seen_at: now, changes: [], deadline: p.deadline, closed_at: null };
    const note = (what) => { row.changes = [...row.changes, { at: now, what }].slice(-MAX_CHANGES); };
    if (row.deadline !== p.deadline) note(`마감 ${row.deadline || '상시'} → ${p.deadline || '상시'}`);
    if (row.closed_at) note('다시 열림');
    Object.assign(row, {
      company: p.company, title: p.title, category: p.category, location: p.location, employment: p.employment, career: p.career,
      deadline: p.deadline, url: p.url, last_seen_at: now, closed_at: null,
    });
    byId.set(p.externalId, row);
  }
  if (canClose) for (const row of byId.values()) if (!seen.has(row.external_id) && !row.closed_at) row.closed_at = now;
}

async function judgeItems(src, items, byId, { criteria, rulesHash, now, wait }) {
  let failed = 0;
  let httpFailures = 0;
  const apply = (row, p, judgement) => {
    row.judgement = judgement;
    row.min_years = judgement?.years?.min ?? p.minYears;
    row.max_years = judgement?.years?.max ?? null;
  };
  for (const p of items) {
    const row = byId.get(p.externalId);
    if (!criteria) { apply(row, p, null); row.rules_hash = null; continue; }
    if (!inField(p, criteria) || p.career === 'entry') { apply(row, p, judge(p, null, criteria)); continue; }
    if (!src.detail) { apply(row, p, judge(p, null, criteria, { listOnly: true })); continue; }
    const listHash = hash(JSON.stringify(p));
    const fresh = row.detail_at && Date.parse(now) - Date.parse(row.detail_at) < DETAIL_MAX_AGE_MS;
    if (row.rules_hash === rulesHash && row.list_hash === listHash && fresh) continue;
    try {
      if (httpFailures >= MAX_HTTP_FAILURES) throw new Error('상세 요청을 멈춤');
      await wait(DETAIL_DELAY_MS);
      const lines = await src.detail(p);
      httpFailures = 0;
      const textHash = hash(lines.join('\n'));
      if (row.text_hash && row.text_hash !== textHash) row.changes = [...row.changes, { at: now, what: '공고 내용 변경' }].slice(-MAX_CHANGES);
      apply(row, p, judge(p, lines, criteria));
      Object.assign(row, { text_hash: textHash, list_hash: listHash, rules_hash: rulesHash, detail_at: now });
    } catch (err) {
      failed++;
      if (err.httpStatus) httpFailures = [401, 403, 429].includes(err.httpStatus) ? MAX_HTTP_FAILURES : httpFailures + 1;
      // 전에 같은 규칙으로 판단한 결과가 있으면 남겨 두고, 다음 수집에서 다시 읽는다
      if (!row.judgement || row.rules_hash !== rulesHash) apply(row, p, judge(p, null, criteria));
      row.list_hash = null;
    }
  }
  return failed;
}

async function collectSource(src, ctx) {
  const { userId, now, prev } = ctx;
  const state = {
    user_id: userId, source_key: src.key, name: src.name, page_url: src.page, last_try_at: now,
    last_success_at: prev?.last_success_at ?? null, item_count: prev?.item_count ?? null, error: '', warning: '',
  };
  try {
    const listed = await src.list();
    const items = [...new Map(listed.items.map(cleanItem).filter((p) => p.externalId && p.title && p.company && p.url.startsWith('https://')).map((p) => [p.externalId, p])).values()];
    if (!items.length && !listed.emptyOk) throw new Error('0건을 읽음. 공고가 없는 것이 아니라 수집 이상으로 봅니다');
    const warnings = [];
    const complete = listed.items.length >= listed.total && items.length === listed.items.length;
    const dropped = !!prev?.item_count && prev.item_count >= 10 && items.length < prev.item_count * 0.5;
    if (!complete) warnings.push(`전체 ${Math.max(listed.total, listed.items.length)}건 중 ${items.length}건만 읽음`);
    if (dropped) warnings.push(`지난번 ${prev.item_count}건에서 ${items.length}건으로 급감`);

    const byId = new Map((await fetchAllJobs(userId, '*', src.key)).map((r) => [r.external_id, r]));
    // 일부만 읽었거나 급감했으면 안 보이는 공고를 종료로 처리하지 않는다
    mergeList(byId, items, { userId, sourceKey: src.key, now, canClose: complete && !dropped });
    await saveJobs([...byId.values()]); // 상세를 읽는 동안에도 새 공고가 화면에 보이게 먼저 저장
    const failed = await judgeItems(src, items, byId, ctx);
    if (failed) warnings.push(`상세 ${failed}건을 읽지 못함`);
    await saveJobs(items.map((p) => byId.get(p.externalId)));
    Object.assign(state, { warning: warnings.join(' / '), item_count: items.length, last_success_at: now });
  } catch (err) {
    const cause = err.cause?.code || err.cause?.message;
    state.error = clip(cause ? `${err.message} (${cause})` : err.message, 300);
    console.error(`[recruit] ${src.key} 수집 실패:`, state.error);
    alertError({ where: `채용 공고 수집: ${src.key}`, kind: errorKind(err) });
  }
  const { error } = await supabase.from('recruit_sources').upsert(state, { onConflict: 'user_id,source_key' });
  if (error) {
    console.error(`[recruit] ${src.key} 상태 저장 실패:`, error.message);
    alertError({ where: '채용 공고 수집: 상태 저장', kind: errorKind(error) });
  }
  return state;
}

/** 전체 출처를 한 번 수집한다. 이미 도는 중이면 null */
async function collectAll(userId, { sources = SOURCES, wait = sleep, now = new Date().toISOString() } = {}) {
  if (runningUsers.has(userId)) return null;
  runningUsers.add(userId);
  try {
    const settings = check(await supabase.from('recruit_settings').select('criteria').eq('user_id', userId).maybeSingle());
    const stored = settings?.criteria;
    const criteria = compileCriteria(stored);
    const rulesHash = hash(JSON.stringify([RULES_VERSION, stored]));
    const prevStates = check(await supabase.from('recruit_sources').select('*').eq('user_id', userId));
    const states = await Promise.all(sources.map((src) => collectSource(src, {
      userId, now, criteria, rulesHash, wait, prev: prevStates.find((s) => s.source_key === src.key),
    })));
    const cutoff = new Date(Date.parse(now) - KEEP_CLOSED_DAYS * 864e5).toISOString();
    check(await supabase.from('recruit_jobs').delete().eq('user_id', userId).is('mark', null).lt('closed_at', cutoff));
    console.log(`[recruit] 수집 끝: ${states.filter((s) => !s.error).length}/${states.length}곳 성공`);
    return states;
  } finally {
    runningUsers.delete(userId);
  }
}

/** 응답을 기다리지 않는 수집. 실패는 로그와 알림으로 남긴다 */
function collectInBackground(userId) {
  collectAll(userId).catch((err) => {
    console.error('[recruit] 수집 오류:', err.message);
    alertError({ where: '채용 공고 수집', kind: errorKind(err) });
  });
}

module.exports = { collectAll, collectInBackground, fetchAllJobs, isRunning, isEnabled, recruitUserId };
