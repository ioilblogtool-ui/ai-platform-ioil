// Casebook 개선 로그: 회고에서 나온 개선 항목. 상태 proposed → approved → applied → verified
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { wrap, notFound, sendError, findOwnCase } = require('../../middleware/casebook');
const R = require('../../lib/casebook/rules');

const router = express.Router();
router.use(requireAuth);

const SPEC = {
  target_type: v => R.checkEnum(v, 'target_type', R.TARGET_TYPES, { required: true }),
  status: v => R.checkEnum(v, 'status', R.IMPROVEMENT_STATUSES, { required: true }),
  applied_version: v => R.checkVersion(v, 'applied_version'),
  before_metric: v => R.checkNumber(v, 'before_metric'),
  after_metric: v => R.checkNumber(v, 'after_metric'),
  method_note: v => R.checkNote(v, 'method_note', { required: true }),
  source_case_id: v => (v === undefined || v === null || v === '' ? null : String(v)),
};

/** source_case_id가 있으면 내 케이스인지 확인. 남의 것·없는 것 → false */
async function sourceCaseOk(caseId, userId) {
  if (caseId === null || caseId === undefined) return true;
  return Boolean(await findOwnCase(caseId, userId));
}

function appliedVersionError(res) {
  return sendError(res, 400, 'VALIDATION_FAILED', '반영(applied)·검증(verified) 상태는 반영 버전이 필요합니다.', { field: 'applied_version' });
}

async function findOwn(id, userId) {
  if (!R.UUID_RE.test(String(id))) return null;
  const { data, error } = await supabase.from('cb_improvements').select('*')
    .eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

// GET /api/casebook/improvements?status=&target_type=&source_case_id=
router.get('/', wrap(async (req, res) => {
  const { status, target_type, source_case_id } = req.query;
  let query = supabase.from('cb_improvements').select('*').eq('user_id', req.user.id)
    .order('created_at', { ascending: false });
  if (status) query = query.eq('status', String(status));
  if (target_type) query = query.eq('target_type', String(target_type));
  if (source_case_id) query = query.eq('source_case_id', String(source_case_id));
  const { data, error } = await query;
  if (error) throw error;
  res.json({ data, total: data.length });
}));

// POST /api/casebook/improvements (새 항목은 proposed로 시작한다)
router.post('/', wrap(async (req, res) => {
  const fields = R.pickFields({ status: 'proposed', ...req.body }, SPEC);
  if (fields.status !== 'proposed') {
    return sendError(res, 400, 'VALIDATION_FAILED', '새 개선 항목은 proposed 상태로 만듭니다.', { field: 'status' });
  }
  if (!(await sourceCaseOk(fields.source_case_id, req.user.id))) return notFound(res);
  const { data, error } = await supabase
    .from('cb_improvements').insert({ ...fields, user_id: req.user.id }).select().single();
  if (error) throw error;
  res.status(201).json({ data });
}));

// PATCH /api/casebook/improvements/:id (상태는 한 단계씩만 옮긴다)
router.patch('/:id', wrap(async (req, res) => {
  const current = await findOwn(req.params.id, req.user.id);
  if (!current) return notFound(res, '개선 항목');
  const fields = R.pickFields(req.body, SPEC, { partial: true });

  if ('source_case_id' in fields && !(await sourceCaseOk(fields.source_case_id, req.user.id))) return notFound(res);
  const nextStatus = fields.status || current.status;
  if (!R.canTransitionImprovement(current.status, nextStatus)) {
    return sendError(res, 409, 'INVALID_TRANSITION', `${current.status}에서 ${nextStatus}(으)로 바꿀 수 없습니다.`, {
      from: current.status, to: nextStatus, allowed: R.IMPROVEMENT_TRANSITIONS[current.status] || [],
    });
  }
  const nextVersion = 'applied_version' in fields ? fields.applied_version : current.applied_version;
  if (R.needsAppliedVersion(nextStatus) && !nextVersion) return appliedVersionError(res);

  const { data, error } = await supabase.from('cb_improvements').update(fields)
    .eq('id', current.id).eq('user_id', req.user.id).select().maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res, '개선 항목');
  res.json({ data });
}));

// DELETE /api/casebook/improvements/:id
router.delete('/:id', wrap(async (req, res) => {
  const current = await findOwn(req.params.id, req.user.id);
  if (!current) return notFound(res, '개선 항목');
  const { error } = await supabase.from('cb_improvements').delete().eq('id', current.id).eq('user_id', req.user.id);
  if (error) throw error;
  res.json({ success: true });
}));

module.exports = router;
