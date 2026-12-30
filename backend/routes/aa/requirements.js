const express = require('express');
const db = require('../../lib/supabase');
const { sendError, wrap, UUID_RE } = require('../../lib/aa/errors');
const { scanForSecrets } = require('../../lib/aa/sensitive-scan');
const { inUse, references } = require('../../lib/aa/requirement-refs');
const { kinds, categories, statuses, parseRequirement: parse } = require('../../lib/aa/requirement-rules');

const router = express.Router({ mergeParams: true });
const fields = 'id, code, kind, category, title, description, target, metric, priority, status, sort_order, measurement, source';
const scope = (query, req) => query.eq('project_id', req.project.id).eq('user_id', req.user.id);
const serialize = ({ sort_order: sortOrder, measurement, source, ...row }) => ({ ...row, sortOrder, measurement: measurement ?? {}, source: source ?? {} });

/** 측정 기준 확인: NFR만, 키·토큰 금지, flowId는 새로 지정·변경할 때만 지금 Draft에 있는지 */
async function checkMeasurement(res, req, kind, measurement, previous) {
  if (!Object.keys(measurement).length) return true;
  if (kind !== 'nfr') { invalid(res, 'measurement'); return false; }
  const hits = scanForSecrets(measurement, 'measurement');
  if (hits.length) { sendError(res, 400, 'SENSITIVE_DATA_DETECTED', '측정 기준에 키·토큰으로 보이는 값이 있습니다.', hits); return false; }
  if (measurement.flowId && measurement.flowId !== previous?.flowId) {
    const { data: draft, error } = await scope(db.from('aa_architecture_drafts').select('model'), req).maybeSingle();
    if (error) throw error;
    if (!draft?.model?.flows?.[measurement.flowId]) { invalid(res, 'measurement.flowId'); return false; }
  }
  return true;
}
const invalid = (res, field) => sendError(res, 400, 'VALIDATION_FAILED', '요구사항 입력값을 확인해 주세요.', [{ field }]);
const missing = (res) => sendError(res, 404, 'NOT_FOUND', '요구사항을 찾을 수 없습니다.');

router.get('/', wrap(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  let query = scope(db.from('aa_requirements').select(fields, { count: 'exact' }), req);
  for (const [field, allowed] of [['kind', kinds], ['category', categories], ['status', statuses]]) {
    if (req.query[field] === undefined) continue;
    if (!allowed.has(req.query[field])) return invalid(res, field);
    query = query.eq(field, req.query[field]);
  }
  // 자료에서 등록한 항목의 구분 (설계에 영향 / 사업 수행)
  if (req.query.area !== undefined) {
    if (!['design', 'delivery'].includes(req.query.area)) return invalid(res, 'area');
    query = query.eq('source->>area', req.query.area);
  }
  const { data, count, error } = await query.order('sort_order').order('code').order('id').range(offset, offset + limit - 1);
  if (error) throw error;
  res.json({ data: data.map(serialize), total: count ?? data.length });
}));

// 후속 수정(Trace): 요구사항 하나. 목록 200건 한도와 무관하게 상세를 연다. 없거나 다른 사용자·프로젝트면 404
router.get('/:reqId', wrap(async (req, res) => {
  const id = req.params.reqId;
  if (!UUID_RE.test(id)) return missing(res);
  const { data, error } = await scope(db.from('aa_requirements').select(fields).eq('id', id), req).maybeSingle();
  if (error) throw error;
  if (!data) return missing(res);
  res.json({ data: serialize(data) });
}));

router.post('/', wrap(async (req, res) => {
  const { row, field } = parse(req.body, true);
  if (field) return invalid(res, field);
  if (row.measurement && !(await checkMeasurement(res, req, row.kind, row.measurement, null))) return;
  const { data: code, error: codeError } = await db.rpc('aa_next_code', {
    p_project: req.project.id, p_prefix: row.kind.toUpperCase(),
  });
  if (codeError) throw codeError;
  const { data, error } = await db.from('aa_requirements')
    .insert({ ...row, code, project_id: req.project.id, user_id: req.user.id }).select(fields).single();
  if (error) throw error;
  res.status(201).json({ data: serialize(data) });
}));

router.patch('/:reqId', wrap(async (req, res) => {
  const id = req.params.reqId;
  if (!UUID_RE.test(id)) return missing(res);
  const { row, field } = parse(req.body, false);
  if (field) return invalid(res, field);
  if (row.measurement) {
    const { data: current, error: lookupError } = await scope(db.from('aa_requirements').select('kind, measurement').eq('id', id), req).maybeSingle();
    if (lookupError) throw lookupError;
    if (!current) return missing(res);
    if (!(await checkMeasurement(res, req, current.kind, row.measurement, current.measurement))) return;
  }
  const { data, error } = await scope(db.from('aa_requirements').update(row).eq('id', id), req)
    .select(fields).maybeSingle();
  if (error) throw error;
  if (!data) return missing(res);
  res.json({ data: serialize(data) });
}));

router.delete('/:reqId', wrap(async (req, res) => {
  const id = req.params.reqId;
  if (!UUID_RE.test(id)) return missing(res);
  const { data: requirement, error: lookupError } = await scope(
    db.from('aa_requirements').select('id').eq('id', id), req,
  ).maybeSingle();
  if (lookupError) throw lookupError;
  if (!requirement) return missing(res);
  const { data: draft, error: draftError } = await scope(db.from('aa_architecture_drafts').select('model'), req).maybeSingle();
  if (draftError) throw draftError;
  const details = references(draft?.model, requirement.id);
  if (inUse(details)) {
    return sendError(res, 409, 'IN_USE', '설계에서 사용 중인 요구사항입니다.', details);
  }
  const { data, error } = await scope(db.from('aa_requirements').delete().eq('id', id), req).select('id').maybeSingle();
  if (error) throw error;
  if (!data) return missing(res);
  res.status(204).end();
}));

module.exports = router;
