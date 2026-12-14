// Casebook 케이스: 목록·상세·생성·수정·삭제 + 단계 이벤트 + 회고 3줄.
// /:caseId 하위 경로는 모두 router.param의 loadCase가 소유권을 먼저 확인한다 (남의 것 → 404).
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { wrap, notFound, loadCase, loadCodeSets } = require('../../middleware/casebook');
const R = require('../../lib/casebook/rules');

const router = express.Router();
router.use(requireAuth);              // param 콜백보다 먼저 인증한다
router.param('caseId', loadCase);

// 필수 칸은 PATCH에서도 비울 수 없다 (pickFields가 partial이면 들어온 칸만 검사한다)
function caseSpec(sets) {
  const req = { required: true };
  return {
    kind: v => R.checkEnum(v, 'kind', R.KINDS, req),
    package_code: v => R.checkCode(v, 'package_code', 'package', sets, req),
    career_band: v => R.checkCode(v, 'career_band', 'career_band', sets),
    role_group: v => R.checkCode(v, 'role_group', 'role_group', sets),
    stage: v => R.checkCode(v, 'stage', 'stage', sets, req),
    ai_used: v => R.checkBool(v, 'ai_used'),
    started_month: v => R.checkMonth(v, 'started_month', req),
    purchase_confirmed_at: v => R.checkDate(v, 'purchase_confirmed_at'),
    raw_delete_due_at: v => R.checkDate(v, 'raw_delete_due_at'),
    deleted_at: v => R.checkTimestamp(v, 'deleted_at'),
    local_ref_removed: v => R.checkBool(v, 'local_ref_removed'),
  };
}

function eventSpec(sets, { partial }) {
  return {
    step_code: v => R.checkCode(v, 'step_code', 'step', sets, { required: true }),
    occurred_at: v => (partial || (v !== undefined && v !== null && v !== '')
      ? R.checkTimestamp(v, 'occurred_at', { required: partial })
      : new Date().toISOString()),
    tool_version: v => R.checkVersion(v, 'tool_version'),
    pattern_version: v => R.checkVersion(v, 'pattern_version'),
    minutes: v => R.checkInt(v, 'minutes', { min: 0, max: 10000 }),
    result_code: v => R.checkCode(v, 'result_code', 'result', sets),
  };
}

const RETRO_SPEC = {
  went_well: v => R.checkNote(v, 'went_well'),
  blocked: v => R.checkNote(v, 'blocked'),
  next_change: v => R.checkNote(v, 'next_change'),
};

// GET /api/casebook/cases?kind=&package_code=&stage= → 케이스 + 이벤트 수·총 소요 분
router.get('/', wrap(async (req, res) => {
  const { kind, package_code, stage } = req.query;
  let query = supabase.from('cb_cases').select('*').eq('user_id', req.user.id)
    .order('started_month', { ascending: false }).order('created_at', { ascending: false });
  if (kind) query = query.eq('kind', String(kind));
  if (package_code) query = query.eq('package_code', String(package_code));
  if (stage) query = query.eq('stage', String(stage));
  const { data: cases, error } = await query;
  if (error) throw error;

  const ids = cases.map(c => c.id);
  const totals = new Map();
  if (ids.length) {
    const { data: events, error: evErr } = await supabase
      .from('cb_events').select('case_id, minutes').eq('user_id', req.user.id).in('case_id', ids);
    if (evErr) throw evErr;
    for (const e of events) {
      const t = totals.get(e.case_id) || { event_count: 0, total_minutes: 0 };
      t.event_count += 1;
      t.total_minutes += e.minutes || 0;
      totals.set(e.case_id, t);
    }
  }
  const data = cases.map(c => ({ ...c, ...(totals.get(c.id) || { event_count: 0, total_minutes: 0 }) }));
  res.json({ data, total: data.length });
}));

// POST /api/casebook/cases
router.post('/', wrap(async (req, res) => {
  const sets = await loadCodeSets(req.user.id);
  const fields = R.pickFields(req.body, caseSpec(sets));
  const { data, error } = await supabase
    .from('cb_cases').insert({ ai_used: false, local_ref_removed: false, ...fields, user_id: req.user.id })
    .select().single();
  if (error) throw error;
  res.status(201).json({ data });
}));

// GET /api/casebook/cases/:caseId → 케이스 + 이벤트(시간순) + 회고 + 연결된 개선 항목
router.get('/:caseId', wrap(async (req, res) => {
  const c = req.cbCase;
  const [events, retro, improvements] = await Promise.all([
    supabase.from('cb_events').select('*').eq('case_id', c.id).eq('user_id', req.user.id)
      .order('occurred_at', { ascending: true }),
    supabase.from('cb_retros').select('*').eq('case_id', c.id).eq('user_id', req.user.id).maybeSingle(),
    supabase.from('cb_improvements').select('*').eq('source_case_id', c.id).eq('user_id', req.user.id)
      .order('created_at', { ascending: false }),
  ]);
  for (const r of [events, retro, improvements]) if (r.error) throw r.error;
  res.json({ data: { case: c, events: events.data, retro: retro.data, improvements: improvements.data } });
}));

// PATCH /api/casebook/cases/:caseId
router.patch('/:caseId', wrap(async (req, res) => {
  const sets = await loadCodeSets(req.user.id);
  const fields = R.pickFields(req.body, caseSpec(sets), { partial: true });
  if (!Object.keys(fields).length) return res.json({ data: req.cbCase });
  const { data, error } = await supabase
    .from('cb_cases').update(fields).eq('id', req.cbCase.id).eq('user_id', req.user.id)
    .select().maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res);
  res.json({ data });
}));

// DELETE /api/casebook/cases/:caseId (이벤트·회고는 함께 지워지고 개선 항목은 출처만 비워진다)
router.delete('/:caseId', wrap(async (req, res) => {
  const { error } = await supabase
    .from('cb_cases').delete().eq('id', req.cbCase.id).eq('user_id', req.user.id);
  if (error) throw error;
  res.json({ success: true });
}));

// ── 단계 이벤트 ──

// POST /api/casebook/cases/:caseId/events
router.post('/:caseId/events', wrap(async (req, res) => {
  const sets = await loadCodeSets(req.user.id);
  const fields = R.pickFields(req.body, eventSpec(sets, { partial: false }));
  const { data, error } = await supabase
    .from('cb_events').insert({ ...fields, case_id: req.cbCase.id, user_id: req.user.id })
    .select().single();
  if (error) throw error;
  res.status(201).json({ data });
}));

async function findEvent(req) {
  if (!R.UUID_RE.test(String(req.params.eventId))) return null;
  const { data, error } = await supabase.from('cb_events').select('id')
    .eq('id', req.params.eventId).eq('case_id', req.cbCase.id).eq('user_id', req.user.id).maybeSingle();
  if (error) throw error;
  return data;
}

// PATCH /api/casebook/cases/:caseId/events/:eventId
router.patch('/:caseId/events/:eventId', wrap(async (req, res) => {
  if (!(await findEvent(req))) return notFound(res, '이벤트');
  const sets = await loadCodeSets(req.user.id);
  const fields = R.pickFields(req.body, eventSpec(sets, { partial: true }), { partial: true });
  const { data, error } = await supabase
    .from('cb_events').update(fields)
    .eq('id', req.params.eventId).eq('case_id', req.cbCase.id).eq('user_id', req.user.id)
    .select().maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res, '이벤트');
  res.json({ data });
}));

// DELETE /api/casebook/cases/:caseId/events/:eventId
router.delete('/:caseId/events/:eventId', wrap(async (req, res) => {
  if (!(await findEvent(req))) return notFound(res, '이벤트');
  const { error } = await supabase.from('cb_events').delete()
    .eq('id', req.params.eventId).eq('case_id', req.cbCase.id).eq('user_id', req.user.id);
  if (error) throw error;
  res.json({ success: true });
}));

// ── 회고 3줄 ──

// PUT /api/casebook/cases/:caseId/retro { went_well, blocked, next_change }
router.put('/:caseId/retro', wrap(async (req, res) => {
  const fields = R.pickFields(req.body, RETRO_SPEC);
  const { data, error } = await supabase
    .from('cb_retros')
    .upsert({ ...fields, case_id: req.cbCase.id, user_id: req.user.id }, { onConflict: 'case_id' })
    .select().single();
  if (error) throw error;
  res.json({ data });
}));

module.exports = router;
