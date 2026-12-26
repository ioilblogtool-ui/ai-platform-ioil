// 결정 기록(ADR). 내용은 '제안'일 때만 고치고 지운다. 채택·채택 취소는 RPC가 이전 결정의 상태와 함께 바꾼다.
// 컴포넌트 연결은 설계 모델의 decisionIds라 여기서 받지 않는다.
const express = require('express');
const db = require('../../lib/supabase');
const { readAll } = require('../../lib/readAll');
const { sendError, wrap, UUID_RE } = require('../../lib/aa/errors');
const { scanForSecrets } = require('../../lib/aa/sensitive-scan');
const { STATUSES, parseDecision, serializeDecision, linkedComponents } = require('../../lib/aa/decision-rules');

const router = express.Router({ mergeParams: true });
const scope = (query, req) => query.eq('project_id', req.project.id).eq('user_id', req.user.id);
const missing = (res) => sendError(res, 404, 'NOT_FOUND', '결정 기록을 찾을 수 없습니다.');
const invalid = (res, error) => sendError(res, 400, 'VALIDATION_FAILED', error.message, [error]);
const LOCKED = '채택했거나 대체된 결정은 고치거나 지울 수 없습니다. 채택을 취소한 뒤 다시 시도하세요.';

async function find(req, id) {
  if (!UUID_RE.test(id)) return null;
  const { data, error } = await scope(db.from('aa_decisions').select('*').eq('id', id), req).maybeSingle();
  if (error) throw error;
  return data;
}

/** 입력 검사. 통과하면 저장할 row, 아니면 응답을 보내고 null */
async function check(req, res, current) {
  const { row, error } = parseDecision(req.body, !current);
  if (error) { invalid(res, error); return null; }
  const hits = scanForSecrets(row);
  if (hits.length) { sendError(res, 400, 'SENSITIVE_DATA_DETECTED', '키·토큰으로 보이는 값이 있어 저장하지 않았습니다.', hits); return null; }
  // 고른 뒤에 상대가 바뀌었을 수 있다. 다른 칸을 고치는 것까지 막지 않고 채택할 때 다시 본다
  if (row.supersedes_id && row.supersedes_id !== current?.supersedes_id) {
    const previous = row.supersedes_id === current?.id ? null : await find(req, row.supersedes_id);
    if (previous?.status !== 'accepted') { invalid(res, { field: 'supersedesId', message: '채택된 결정만 대체할 수 있습니다.' }); return null; }
  }
  return row;
}

router.get('/', wrap(async (req, res) => {
  const rows = await readAll(() => scope(db.from('aa_decisions').select('*'), req));
  rows.sort((a, b) => b.code.localeCompare(a.code, 'en', { numeric: true }));
  res.json({ data: rows.map(serializeDecision), total: rows.length });
}));

router.get('/:decisionId', wrap(async (req, res) => {
  const row = await find(req, req.params.decisionId);
  if (!row) return missing(res);
  res.json({ data: serializeDecision(row) });
}));

router.post('/', wrap(async (req, res) => {
  const row = await check(req, res, null);
  if (!row) return;
  const { data: code, error: codeError } = await db.rpc('aa_next_code', { p_project: req.project.id, p_prefix: 'ADR' });
  if (codeError) throw codeError;
  const { data, error } = await db.from('aa_decisions').insert({ ...row, code, project_id: req.project.id, user_id: req.user.id }).select('*').single();
  if (error) throw error;
  res.status(201).json({ data: serializeDecision(data) });
}));

// { updatedAt, ...바꿀 값 } — updatedAt은 화면이 읽은 값. 다른 탭에서 먼저 고쳤으면 409
router.patch('/:decisionId', wrap(async (req, res) => {
  const { decisionId: id } = req.params;
  const current = await find(req, id);
  if (!current) return missing(res);
  const { updatedAt } = req.body || {};
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return invalid(res, { field: 'updatedAt', message: '화면에서 읽은 수정 시각(updatedAt)이 필요합니다.' });
  if (current.status !== 'proposed') return sendError(res, 409, 'DECISION_LOCKED', LOCKED);
  const row = await check(req, res, current);
  if (!row) return;
  const { data, error } = await scope(db.from('aa_decisions').update(row).eq('id', id), req)
    .eq('status', 'proposed').eq('updated_at', updatedAt).select('*').maybeSingle();
  if (error) throw error;
  if (!data) return sendError(res, 409, 'DECISION_CHANGED', '다른 곳에서 먼저 바뀌었습니다. 새로 불러온 뒤 다시 시도하세요.');
  res.json({ data: serializeDecision(data) });
}));

// { status: 'accepted' | 'proposed', fromStatus }
router.post('/:decisionId/status', wrap(async (req, res) => {
  const { status, fromStatus } = req.body || {};
  if (!STATUSES.includes(status) || !STATUSES.includes(fromStatus)) return invalid(res, { field: 'status', message: '상태 값이 올바르지 않습니다.' });
  const current = await find(req, req.params.decisionId);
  if (!current) return missing(res);
  if (!(fromStatus === 'proposed' && status === 'accepted') && !(fromStatus === 'accepted' && status === 'proposed')) {
    return sendError(res, 409, 'INVALID_TRANSITION', '이 상태로는 바꿀 수 없습니다.', { from: fromStatus, to: status });
  }
  if (status === 'accepted' && !current.decision.trim()) return invalid(res, { field: 'decision', message: '채택하려면 결정 내용을 적어야 합니다.' });
  const { data, error } = await db.rpc('aa_set_decision_status', {
    p_project: req.project.id, p_user: req.user.id, p_decision: current.id, p_from: fromStatus, p_to: status,
  });
  if (error) throw error;
  if (data.status === 'not_found') return missing(res);
  if (data.status === 'changed') return sendError(res, 409, 'STATUS_CHANGED', '다른 곳에서 상태가 바뀌었습니다. 새로 불러온 뒤 다시 시도하세요.', { status: data.current });
  if (data.status === 'supersede_blocked') return sendError(res, 409, 'SUPERSEDE_BLOCKED', '대체할 결정이 지금은 채택 상태가 아닙니다. 대체할 결정을 다시 골라 주세요.');
  res.json({ data: serializeDecision(await find(req, current.id)) });
}));

router.delete('/:decisionId', wrap(async (req, res) => {
  const current = await find(req, req.params.decisionId);
  if (!current) return missing(res);
  if (current.status !== 'proposed') return sendError(res, 409, 'DECISION_LOCKED', LOCKED);
  const { data: draft, error: draftError } = await scope(db.from('aa_architecture_drafts').select('model'), req).maybeSingle();
  if (draftError) throw draftError;
  const components = linkedComponents(draft?.model, current.id);
  if (components.length) return sendError(res, 409, 'IN_USE', `컴포넌트 ${components.length}개에 연결된 결정입니다. Studio에서 연결을 먼저 해제하세요.`, { components });
  const { data, error } = await scope(db.from('aa_decisions').delete().eq('id', current.id), req).eq('status', 'proposed').select('id').maybeSingle();
  if (error) throw error;
  if (!data) return sendError(res, 409, 'DECISION_LOCKED', LOCKED);
  res.status(204).end();
}));

module.exports = router;
