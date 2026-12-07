// Sprint 12 Finding 목록·상태 변경 (05 "GET /findings"·"PATCH /findings/:id", D-46).
// 만들기는 리뷰 아래(POST /reviews/:reviewId/findings, reviews.js)에 있다.
// 배지·Inspector는 현재 Draft 기준이고(orphaned 계산), Finding의 기준은 리뷰의 기준(버전 또는 Draft revision)이다.
const express = require('express');
const supabase = require('../../lib/supabase');
const { sendError, wrap, UUID_RE } = require('../../lib/aa/errors');
const { scanForSecrets } = require('../../lib/aa/sensitive-scan');
const {
  STATUSES, SEVERITIES, canTransition, normalizeReason, statusPatch, serializeFinding,
} = require('../../lib/aa/finding-rules');

const router = express.Router({ mergeParams: true });

const invalid = (res, field, message) => sendError(res, 400, 'VALIDATION_FAILED', message, [{ field }]);
const notFound = (res) => sendError(res, 404, 'NOT_FOUND', 'Finding을 찾을 수 없습니다.');
const scope = (q, req) => q.eq('project_id', req.project.id).eq('user_id', req.user.id);

/** "open,accepted" → ['open','accepted']. 허용 값 밖이면 null */
function listParam(value, allowed) {
  if (value === undefined) return [];
  const items = String(value).split(',').map((s) => s.trim()).filter(Boolean);
  return items.every((s) => allowed.includes(s)) ? items : null;
}

/** 직렬화에 필요한 것: 현재 Draft 컴포넌트, 리뷰 기준, 버전 라벨 */
async function findingContext(req, reviewIds) {
  const [draft, versions, reviews] = await Promise.all([
    scope(supabase.from('aa_architecture_drafts').select('model'), req).maybeSingle(),
    scope(supabase.from('aa_architecture_versions').select('id, label'), req),
    reviewIds.length
      ? scope(supabase.from('aa_reviews').select('id, version_id, draft_revision'), req).in('id', reviewIds)
      : Promise.resolve({ data: [] }),
  ]);
  for (const r of [draft, versions, reviews]) if (r.error) throw r.error;
  return {
    draftComponents: draft.data?.model?.components ?? {},
    versions: new Map(versions.data.map((v) => [v.id, v])),
    reviews: new Map(reviews.data.map((r) => [r.id, r])),
  };
}

function serializeAll(rows, ctx) {
  return rows.map((row) => serializeFinding(row, { draftComponents: ctx.draftComponents, review: ctx.reviews.get(row.review_id), versions: ctx.versions }));
}

// ── 목록 ────────────────────────────────────────────────────────
router.get('/', wrap(async (req, res) => {
  const statuses = listParam(req.query.status, STATUSES);
  if (!statuses) return invalid(res, 'status', `status는 ${STATUSES.join('·')} 중에서 쉼표로 고릅니다.`);
  const severities = listParam(req.query.severity, SEVERITIES);
  if (!severities) return invalid(res, 'severity', 'severity는 high·medium·low 중에서 쉼표로 고릅니다.');
  const { reviewId, componentId } = req.query;
  if (reviewId !== undefined && !UUID_RE.test(String(reviewId))) return invalid(res, 'reviewId', 'reviewId 형식이 올바르지 않습니다.');
  if (componentId !== undefined && (typeof componentId !== 'string' || !componentId || componentId.length > 100)) return invalid(res, 'componentId', 'componentId 형식이 올바르지 않습니다.');

  let q = scope(supabase.from('aa_review_findings').select('*', { count: 'exact' }), req);
  if (statuses.length) q = q.in('status', statuses);
  if (severities.length) q = q.in('severity', severities);
  if (reviewId) q = q.eq('review_id', String(reviewId).toLowerCase());
  if (componentId) q = q.contains('component_ids', [componentId]);
  const { data, count, error } = await q.order('created_at').order('code').limit(500);
  if (error) throw error;

  const ctx = await findingContext(req, [...new Set(data.map((f) => f.review_id))]);
  res.json({ data: serializeAll(data, ctx), total: count ?? data.length });
}));

// ── 상태 변경 ───────────────────────────────────────────────────
router.patch('/:findingId', wrap(async (req, res) => {
  const id = req.params.findingId;
  if (!UUID_RE.test(id)) return notFound(res);
  const body = req.body || {};
  const { status: to, fromStatus } = body;
  if (!STATUSES.includes(to)) return invalid(res, 'status', '상태 값이 올바르지 않습니다.');
  if (!STATUSES.includes(fromStatus)) return invalid(res, 'fromStatus', '화면에서 읽은 현재 상태(fromStatus)가 필요합니다.');
  if (!canTransition(fromStatus, to)) {
    return sendError(res, 409, 'INVALID_TRANSITION', `${fromStatus} → ${to} 전환은 허용되지 않습니다.`, { from: fromStatus, to });
  }

  let reason = null;
  if (to === 'rejected' || to === 'resolved') {
    const field = to === 'rejected' ? 'rejectReason' : 'resolveReason';
    reason = normalizeReason(body[field]);
    if (!reason) return invalid(res, field, `${to === 'rejected' ? '제외' : '해결'} 사유는 공백을 뺀 1~1,000자여야 합니다.`);
    const hits = scanForSecrets({ [field]: reason });
    if (hits.length) return sendError(res, 400, 'SENSITIVE_DATA_DETECTED', '키·토큰으로 보이는 값이 있어 저장하지 않았습니다.', hits);
  }

  // 읽은 상태가 그대로일 때만 바꾼다 (동시 요청)
  const { data: updated, error } = await scope(supabase.from('aa_review_findings').update(statusPatch(to, reason)), req)
    .eq('id', id).eq('status', fromStatus).select('*');
  if (error) throw error;
  if (!updated.length) {
    const { data: current, error: readError } = await scope(supabase.from('aa_review_findings').select('status'), req).eq('id', id).maybeSingle();
    if (readError) throw readError;
    if (!current) return notFound(res);
    return sendError(res, 409, 'STATUS_CHANGED', '다른 곳에서 상태가 바뀌었습니다. 새로 고친 뒤 다시 시도하세요.', { status: current.status });
  }
  const ctx = await findingContext(req, [updated[0].review_id]);
  res.json({ data: serializeAll(updated, ctx)[0] });
}));

module.exports = router;
module.exports.findingContext = findingContext;
module.exports.serializeAll = serializeAll;
