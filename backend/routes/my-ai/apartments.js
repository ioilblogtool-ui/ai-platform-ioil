// 나만의 AI 부동산: 관심 단지 등록, 실거래 요약과 이력
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { kstDate } = require('../../lib/kst');
const { readAll } = require('../../lib/readAll');
const { MolitError, isEnabled } = require('../../lib/realestate/molit');
const { HISTORY_MONTHS, collectInBackground, loadListing, hasListing, isRunning } = require('../../lib/realestate/collect');
const { areaGroup } = require('../../lib/realestate/complexes');
const { monthsBefore, mergeRents, summarize, monthly } = require('../../lib/realestate/summary');
const DISTRICTS = require('../../lib/realestate/districts.json');

const router = express.Router();

const MAX_WATCHES = 30;
const COOLDOWN_MS = 10 * 60 * 1000;
const SEARCH_WINDOW_MS = 60 * 60 * 1000;
const MAX_SEARCHES = 20;          // 한 시간에 새로 읽는 지역 수 (지역 하나에 API를 12번 이상 부른다)
const LIST_MONTHS = 12;           // 목록의 숫자는 최근 1년 거래로 계산한다
const MAX_PRICE = 1e12;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const districtOf = new Map(DISTRICTS.map((d) => [d.code, d]));

const fail = (res, status, code, error) => res.status(status).json({ error, code });
const notFound = (res) => fail(res, 404, 'NOT_FOUND', '관심 단지를 찾을 수 없습니다.');
const disabled = (res) => fail(res, 403, 'MOLIT_DISABLED', '서버에 실거래가 API 인증키가 없어 단지를 찾을 수 없습니다.');
function check({ data, error }) {
  if (error) throw error;
  return data;
}

/** 바꿀 수 있는 값만 골라 검사한다. 잘못된 값이면 { error } */
function readFields(body) {
  const fields = {};
  if (body.role !== undefined) {
    if (!['own', 'interest'].includes(body.role)) return { error: '구분은 보유 또는 관심이어야 합니다.' };
    fields.role = body.role;
  }
  if (body.target_kind !== undefined) {
    if (!['sale', 'jeonse'].includes(body.target_kind)) return { error: '목표가 종류는 매매 또는 전세여야 합니다.' };
    fields.target_kind = body.target_kind;
  }
  if (body.target_price !== undefined) {
    const price = body.target_price;
    if (price !== null && !(Number.isInteger(price) && price > 0 && price <= MAX_PRICE)) return { error: '목표가를 확인해 주세요.' };
    fields.target_price = price;
  }
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.trim().length > 300) return { error: '메모는 300자까지 적을 수 있습니다.' };
    fields.note = body.note.trim();
  }
  return { fields };
}

const complexView = (c) => {
  const d = districtOf.get(c.lawd_cd);
  return {
    id: c.id, name: c.name, umd: c.umd, jibun: c.jibun, district: d ? `${d.sido} ${d.name}` : c.lawd_cd, build_year: c.build_year, areas: c.areas,
    ready: !!c.backfilled_at, running: isRunning(c.lawd_cd), last_success_at: c.last_success_at, error: c.error,
  };
};
const watchView = (w) => ({ id: w.id, role: w.role, area_group: w.area_group, target_kind: w.target_kind, target_price: w.target_price, note: w.note });

async function loadComplexes(ids) {
  return ids.length ? check(await supabase.from('apt_complexes').select('*').in('id', ids)) : [];
}
async function findWatch(req) {
  if (!UUID_RE.test(req.params.id)) return null;
  return check(await supabase.from('apt_watches').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle());
}
const TRADE_COLUMNS = 'id, complex_id, kind, deal_date, area, floor, price, monthly_rent, ordinal, canceled, contract, renewal_right, dealing, first_seen_at';
const loadTrades = async (complexIds, from) => mergeRents(await readAll(() => supabase.from('apt_trades').select(TRADE_COLUMNS).in('complex_id', complexIds).gte('deal_date', from)));

// GET /api/my-ai/apartments → 관심 단지와 요약
router.get('/', requireAuth, async (req, res) => {
  const watches = check(await supabase.from('apt_watches').select('*').eq('user_id', req.user.id).order('created_at'));
  const ids = [...new Set(watches.map((w) => w.complex_id))];
  const today = kstDate();
  const [complexes, trades] = await Promise.all([loadComplexes(ids), ids.length ? loadTrades(ids, monthsBefore(today, LIST_MONTHS)) : []]);
  const byId = new Map(complexes.map((c) => [c.id, c]));
  const groups = Map.groupBy(trades, (t) => `${t.complex_id}|${areaGroup(t.area)}`);
  res.json({ data: {
    enabled: isEnabled(),
    watches: watches.map((w) => ({
      ...watchView(w), complex: complexView(byId.get(w.complex_id)), summary: summarize(groups.get(`${w.complex_id}|${w.area_group}`) ?? [], today),
    })),
  } });
});

// GET /api/my-ai/apartments/districts → 시·군·구 목록
router.get('/districts', requireAuth, (req, res) => res.json({ data: DISTRICTS }));

const searches = new Map(); // userId → 새로 읽은 시각들
function searchAllowed(userId) {
  const now = Date.now();
  for (const [id, times] of searches) if (now - times.at(-1) >= SEARCH_WINDOW_MS) searches.delete(id);
  const recent = (searches.get(userId) ?? []).filter((t) => now - t < SEARCH_WINDOW_MS);
  if (recent.length >= MAX_SEARCHES) return false;
  searches.set(userId, [...recent, now]);
  return true;
}
/** 지역의 단지 목록. 응답을 이미 보냈으면 null */
async function listingFor(req, res, lawdCd) {
  if (!districtOf.has(lawdCd)) { fail(res, 400, 'VALIDATION_FAILED', '시·군·구를 골라 주세요.'); return null; }
  if (!isEnabled()) { disabled(res); return null; }
  if (!hasListing(lawdCd) && !searchAllowed(req.user.id)) { fail(res, 429, 'TOO_MANY_SEARCHES', '지역을 너무 많이 찾았습니다. 한 시간 뒤에 다시 시도해 주세요.'); return null; }
  try {
    return await loadListing(lawdCd);
  } catch (err) {
    if (!(err instanceof MolitError)) throw err;
    console.error('[apartments] 단지 목록 실패:', err.message);
    fail(res, 424, err.code, err.message);
    return null;
  }
}

// GET /api/my-ai/apartments/complexes?lawd_cd=11110 → 최근 6개월 거래에 나온 단지
router.get('/complexes', requireAuth, async (req, res) => {
  const list = await listingFor(req, res, req.query.lawd_cd);
  if (!list) return;
  res.json({ data: list.map((c) => ({
    key: c.key, umd: c.umd, jibun: c.jibun, name: c.name, build_year: c.buildYear, areas: c.areas, sales: c.sales, rents: c.rents, last_date: c.lastDate,
  })) });
});

// POST /api/my-ai/apartments { lawd_cd, umd, jibun, key, area_group, role, target_kind, target_price, note }
router.post('/', requireAuth, async (req, res) => {
  const body = req.body ?? {};
  const { fields, error: invalid } = readFields(body);
  if (invalid) return fail(res, 400, 'VALIDATION_FAILED', invalid);
  const list = await listingFor(req, res, body.lawd_cd);
  if (!list) return;
  // 단지 정보는 요청에 적힌 값이 아니라 실거래 자료의 값을 저장한다
  const found = list.find((c) => c.umd === body.umd && c.jibun === body.jibun && c.key === body.key);
  if (!found) return fail(res, 400, 'VALIDATION_FAILED', '단지를 목록에서 골라 주세요.');
  if (!found.areas.includes(body.area_group)) return fail(res, 400, 'VALIDATION_FAILED', '전용면적을 골라 주세요.');

  const mine = check(await supabase.from('apt_watches').select('id, complex_id, area_group').eq('user_id', req.user.id));
  if (mine.length >= MAX_WATCHES) return fail(res, 409, 'TOO_MANY', `관심 단지는 ${MAX_WATCHES}개까지 등록할 수 있습니다.`);
  const identity = { lawd_cd: body.lawd_cd, umd: found.umd, jibun: found.jibun, apt_key: found.key };
  const complex = check(await supabase.from('apt_complexes').upsert({
    ...identity, apt_seq: found.seq, name: found.name, names: found.names, sole_on_lot: found.soleOnLot, build_year: found.buildYear, areas: found.areas,
  }, { onConflict: Object.keys(identity).join(',') }).select().single());
  const duplicate = () => fail(res, 409, 'DUPLICATE', '이미 등록한 단지와 면적입니다.');
  if (mine.some((w) => w.complex_id === complex.id && w.area_group === body.area_group)) return duplicate();
  const { data, error } = await supabase.from('apt_watches')
    .insert({ role: 'interest', target_kind: 'sale', target_price: null, note: '', ...fields, user_id: req.user.id, complex_id: complex.id, area_group: body.area_group }).select().single();
  if (error?.code === '23505') return duplicate();
  if (error) throw error;
  if (!complex.backfilled_at) collectInBackground([complex.lawd_cd]);
  res.status(201).json({ data: { ...watchView(data), complex: complexView(complex) } });
});

// POST /api/my-ai/apartments/collect → 내 관심 단지의 지역을 지금 수집한다
router.post('/collect', requireAuth, async (req, res) => {
  if (!isEnabled()) return disabled(res);
  const mine = check(await supabase.from('apt_watches').select('id, complex_id').eq('user_id', req.user.id));
  const complexes = await loadComplexes([...new Set(mine.map((w) => w.complex_id))]);
  if (!complexes.length) return fail(res, 400, 'VALIDATION_FAILED', '관심 단지를 먼저 등록해 주세요.');
  const idle = complexes.filter((c) => !isRunning(c.lawd_cd));
  if (!idle.length) return fail(res, 409, 'ALREADY_RUNNING', '이미 수집하고 있습니다.');
  const due = idle.filter((c) => Date.now() - (Date.parse(c.last_try_at) || 0) >= COOLDOWN_MS);
  if (!due.length) return fail(res, 429, 'TOO_SOON', '방금 수집했습니다. 10분 뒤에 다시 시도해 주세요.');
  collectInBackground(due.map((c) => c.lawd_cd));
  res.status(202).json({ data: { running: true } });
});

// GET /api/my-ai/apartments/:id → 월별 추이와 거래 목록 (3년)
router.get('/:id', requireAuth, async (req, res) => {
  const watch = await findWatch(req);
  if (!watch) return notFound(res);
  const today = kstDate();
  const [[complex], all] = await Promise.all([
    loadComplexes([watch.complex_id]),
    loadTrades([watch.complex_id], `${monthsBefore(`${today.slice(0, 7)}-01`, HISTORY_MONTHS - 1)}`),
  ]);
  const trades = all.filter((t) => areaGroup(t.area) === watch.area_group).sort((a, b) => b.deal_date.localeCompare(a.deal_date) || a.id.localeCompare(b.id));
  res.json({ data: {
    ...watchView(watch), complex: complexView(complex), summary: summarize(trades, today), monthly: monthly(trades, today, HISTORY_MONTHS),
    trades: trades.map((t) => ({
      id: t.id, kind: t.kind, deal_date: t.deal_date, area: Number(t.area), floor: t.floor, price: t.price, monthly_rent: t.monthly_rent,
      canceled: t.canceled, contract: t.contract, renewal_right: t.renewal_right, dealing: t.dealing,
    })),
  } });
});

// PATCH /api/my-ai/apartments/:id { role, target_kind, target_price, note }
router.patch('/:id', requireAuth, async (req, res) => {
  const { fields, error } = readFields(req.body ?? {});
  if (error) return fail(res, 400, 'VALIDATION_FAILED', error);
  if (!Object.keys(fields).length) return fail(res, 400, 'VALIDATION_FAILED', '바꿀 값이 없습니다.');
  const watch = await findWatch(req);
  if (!watch) return notFound(res);
  const saved = check(await supabase.from('apt_watches').update(fields).eq('id', watch.id).eq('user_id', req.user.id).select().maybeSingle());
  if (!saved) return notFound(res);
  res.json({ data: watchView(saved) });
});

// DELETE /api/my-ai/apartments/:id → 등록만 지운다. 모은 실거래는 공개 자료라 남긴다
router.delete('/:id', requireAuth, async (req, res) => {
  const watch = await findWatch(req);
  if (!watch) return notFound(res);
  check(await supabase.from('apt_watches').delete().eq('id', watch.id).eq('user_id', req.user.id));
  res.json({ success: true });
});

module.exports = router;
