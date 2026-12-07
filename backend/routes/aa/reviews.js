// 외부 AI 수동 리뷰 (Sprint 5 Step 3 · 05 §5 · REV-M1~M3·M7·REV-13 · Q4·Q7·Q11·Q13).
// Sprint 6 Step 5: 기준은 Draft revision 또는 발행 버전(Q9). 저장은 RPC aa_create_manual_review_at.
// 목록·상세는 원래 기준(target)과 지금 기준(current)을 나눠 주고, 낡은 기준이면 staleBasis (REV-M6, Q13).
// Workbench는 AI API를 호출하지 않는다. 사용자가 외부 AI에서 받은 답변을 기준(번들 또는 현재 Draft)과 함께 저장한다.
// 저장되는 값은 외부로 나가지 않으므로 차단 규칙(V12, 키·토큰·PEM)만 적용한다. 걸리면 400, 아무것도 저장하지 않는다.
// Sprint 12: 답변 문단에서 Finding 만들기(POST /:reviewId/findings, REV-M4·D-46), 목록·상세에 Finding 개수·목록.
const express = require('express');
const supabase = require('../../lib/supabase');
const { sendError, wrap, UUID_RE } = require('../../lib/aa/errors');
const { scanForSecrets } = require('../../lib/aa/sensitive-scan');
const { TEMPLATES } = require('../../lib/aa/export-builder');
const { LIMITS: FINDING_LIMITS, checkFindingInput, excerptInAnswer, countOpenBySeverity } = require('../../lib/aa/finding-rules');
const { findingContext, serializeAll: serializeFindings } = require('./findings');

const router = express.Router({ mergeParams: true });

const LIMITS = { answerBytes: 256 * 1024, bundleBytes: 512 * 1024, question: 2000, followUp: 2000, scopeLabel: 200, scopeJson: 4096 };
const BUNDLE_ID_RE = /^bx_[A-Za-z0-9]{10}$/;
const BUNDLE_FORMATS = new Set(['ai-md', 'ai-json']);
const bytes = (s) => Buffer.byteLength(String(s), 'utf8');
const invalid = (res, field, message) => sendError(res, 400, 'VALIDATION_FAILED', message, [{ field }]);
const notFound = (res) => sendError(res, 404, 'NOT_FOUND', '리뷰를 찾을 수 없습니다.');

function checkAnswer(body, prefix = '') {
  const tool = typeof body.tool === 'string' ? body.tool.trim() : '';
  if (!tool || tool.length > 60) return { field: `${prefix}tool`, message: '도구 이름은 1~60자여야 합니다.' };
  if (typeof body.answerMd !== 'string' || !body.answerMd.trim()) return { field: `${prefix}answerMd`, message: '답변이 비어 있습니다.' };
  if (bytes(body.answerMd) > LIMITS.answerBytes) return { field: `${prefix}answerMd`, message: '답변은 UTF-8 기준 256KiB 이하여야 합니다.' };
  return null;
}

function checkClientRequestId(value) {
  return value === undefined || value === null || (typeof value === 'string' && UUID_RE.test(value));
}

// 차단 규칙 검사. 원문은 돌려주지 않고 위치·마스킹 샘플만
function blocked(res, values) {
  const hits = scanForSecrets(values);
  if (!hits.length) return false;
  sendError(res, 400, 'SENSITIVE_DATA_DETECTED', '키·토큰으로 보이는 값이 있어 저장하지 않았습니다. 해당 값을 지운 뒤 다시 저장하세요.', hits);
  return true;
}

async function currentRevision(req) {
  const { data, error } = await supabase.from('aa_architecture_drafts').select('revision')
    .eq('project_id', req.project.id).eq('user_id', req.user.id).maybeSingle();
  if (error) throw error;
  return data?.revision ?? null;
}

/** 지금 기준: 현재 Draft revision + 버전 라벨 목록(최신 먼저) — 목록·상세·검증이 같이 쓴다 */
async function basisContext(req) {
  const [revision, versions] = await Promise.all([
    currentRevision(req),
    supabase.from('aa_architecture_versions').select('id, label, version_no')
      .eq('project_id', req.project.id).eq('user_id', req.user.id).order('version_no', { ascending: false }),
  ]);
  if (versions.error) throw versions.error;
  return { revision, versions: new Map(versions.data.map((v) => [v.id, v])), latest: versions.data[0] ?? null };
}

/** 요청의 기준 → { draftRevision } | { versionId } | { error } */
function parseBasis(basis, ctx, { field, requireRevision }) {
  if (basis?.source === 'version') {
    const id = basis.versionId;
    if (typeof id !== 'string' || !UUID_RE.test(id) || !ctx.versions.has(id.toLowerCase())) {
      return { error: { field: `${field}.versionId`, message: '이 프로젝트의 발행 버전이 아닙니다.' } };
    }
    return { versionId: id.toLowerCase() };
  }
  if (basis === undefined || basis === null || basis.source === 'draft' || (requireRevision && basis.source === undefined)) {
    if (!requireRevision) return { draftRevision: ctx.revision };        // 번들 미연결 + Draft(기본): 저장 시점 Draft (Q13)
    const rev = basis?.revision;
    if (!Number.isInteger(rev) || rev < 1 || rev > ctx.revision) return { error: { field: `${field}.revision`, message: '번들 기준 revision이 올바르지 않습니다.' } };
    return { draftRevision: rev };
  }
  return { error: { field, message: '기준은 { source: "draft" } 또는 { source: "version", versionId }여야 합니다.' } };
}

async function findReview(req, id) {
  if (!UUID_RE.test(id)) return null;
  const { data, error } = await supabase.from('aa_reviews').select('*')
    .eq('id', id).eq('project_id', req.project.id).eq('user_id', req.user.id).maybeSingle();
  if (error) throw error;
  return data;
}

function serializeAnswer(a) {
  return { id: a.id, tool: a.tool, answerMd: a.answer_md, followUpOf: a.follow_up_of, followUpQuestion: a.follow_up_question, createdAt: a.created_at };
}

function serializeReview(r, answers, ctx) {
  const v = r.version_id ? ctx.versions.get(r.version_id) : null;
  const current = ctx.latest ? { type: 'version', id: ctx.latest.id, label: ctx.latest.label } : { type: 'draft', revision: ctx.revision };
  const staleBasis = r.version_id
    ? Boolean(ctx.latest && ctx.latest.id !== r.version_id)
    : Number.isInteger(r.draft_revision) && Number.isInteger(ctx.revision) && r.draft_revision < ctx.revision;
  const scope = r.bundle_scope ?? {};
  const tools = [...new Set(answers.map((a) => a.tool))];
  return {
    id: r.id,
    mode: r.mode,
    source: r.mode === 'api' ? 'api' : `external_ai:${tools[0] ?? ''}`,
    tools,
    target: r.version_id ? { type: 'version', versionId: r.version_id, label: v?.label ?? null } : { type: 'draft', revision: r.draft_revision },
    current: r.version_id ? current : { type: 'draft', revision: ctx.revision },
    bundleLinked: Boolean(r.bundle_id),
    bundleId: r.bundle_id,
    format: scope.format ?? null,
    scopeLabel: scope.scopeLabel ?? null,
    template: scope.template ?? null,
    question: scope.question ?? null,
    status: r.status,
    answerCount: answers.length,
    staleBasis,
    // Q16: 당시 요구사항을 어디서 볼 수 있나 — 버전 스냅샷 / 번들 원문 / 기록 없음
    requirementsRecord: r.version_id ? 'version' : r.bundle_id ? 'bundle' : 'none',
    createdAt: r.created_at,
    finishedAt: r.finished_at,
  };
}

// ── 수동 리뷰 저장 (리뷰 + 첫 답변, RPC 한 번) ────────────────────
router.post('/manual', wrap(async (req, res) => {
  const body = req.body || {};
  const { bundle, answer, clientRequestId } = body;
  if (!checkClientRequestId(clientRequestId)) return invalid(res, 'clientRequestId', 'clientRequestId는 UUID여야 합니다.');
  if (!answer || typeof answer !== 'object') return invalid(res, 'answer', '답변이 필요합니다.');
  const answerProblem = checkAnswer(answer, 'answer.');
  if (answerProblem) return invalid(res, answerProblem.field, answerProblem.message);

  const ctx = await basisContext(req);
  if (ctx.revision === null) return sendError(res, 404, 'NOT_FOUND', 'Draft를 찾을 수 없습니다.');

  // 번들 미연결이면 본문 basis(생략 = 저장 시점 현재 Draft, REV-M3·Q13)
  let parsed = parseBasis(body.basis, ctx, { field: 'basis', requireRevision: false });
  let bundleScope = null, bundleMd = null, bundleId = null;
  if (bundle !== null && bundle !== undefined) {
    if (typeof bundle !== 'object') return invalid(res, 'bundle', 'bundle 형식이 올바르지 않습니다.');
    if (!BUNDLE_ID_RE.test(String(bundle.bundleId ?? ''))) return invalid(res, 'bundle.bundleId', 'bundleId 형식이 올바르지 않습니다.');
    if (!BUNDLE_FORMATS.has(bundle.format)) return invalid(res, 'bundle.format', '번들 형식은 ai-md 또는 ai-json이어야 합니다.');
    if (typeof bundle.bundleMd !== 'string' || !bundle.bundleMd.trim()) return invalid(res, 'bundle.bundleMd', '번들 원문이 비어 있습니다.');
    if (bytes(bundle.bundleMd) > LIMITS.bundleBytes) return invalid(res, 'bundle.bundleMd', '번들 원문은 UTF-8 기준 512KiB 이하여야 합니다.');
    parsed = parseBasis(bundle.basis, ctx, { field: 'bundle.basis', requireRevision: true });
    if (bundle.template !== undefined && !(typeof bundle.template === 'string' && Object.hasOwn(TEMPLATES, bundle.template))) {
      return invalid(res, 'bundle.template', '지원하지 않는 템플릿입니다.');
    }
    if (bundle.question !== undefined && bundle.question !== null && (typeof bundle.question !== 'string' || bundle.question.length > LIMITS.question)) {
      return invalid(res, 'bundle.question', '질문은 2,000자 이하여야 합니다.');
    }
    if (bundle.scopeLabel !== undefined && (typeof bundle.scopeLabel !== 'string' || bundle.scopeLabel.length > LIMITS.scopeLabel)) {
      return invalid(res, 'bundle.scopeLabel', '범위 설명은 200자 이하여야 합니다.');
    }
    if (bundle.scope !== undefined && (typeof bundle.scope !== 'object' || bundle.scope === null || JSON.stringify(bundle.scope).length > LIMITS.scopeJson)) {
      return invalid(res, 'bundle.scope', '범위 정보가 올바르지 않습니다.');
    }
    bundleId = bundle.bundleId;
    bundleMd = bundle.bundleMd;
    bundleScope = {
      format: bundle.format,
      scopeLabel: bundle.scopeLabel ?? null,
      scope: bundle.scope ?? null,
      template: bundle.template ?? null,
      question: bundle.question ?? null,
    };
  }

  if (parsed.error) return invalid(res, parsed.error.field, parsed.error.message);

  // 저장되는 모든 문자열에 차단 규칙 (Q7: 질문·범위 설명 같은 메타데이터 포함)
  if (blocked(res, { answer: { tool: answer.tool, answerMd: answer.answerMd }, bundle: bundleScope ? { ...bundleScope, bundleMd } : null })) return;

  const { data, error } = await supabase.rpc('aa_create_manual_review_at', {
    p_project: req.project.id, p_user: req.user.id,
    p_draft_revision: parsed.versionId ? null : parsed.draftRevision, p_version: parsed.versionId ?? null,
    p_bundle_id: bundleId, p_bundle_scope: bundleScope, p_bundle_md: bundleMd,
    p_tool: answer.tool.trim(), p_answer_md: answer.answerMd, p_client_request_id: clientRequestId ?? null,
  });
  if (error) throw error;
  if (data?.status === 'version_not_found') return invalid(res, 'basis.versionId', '이 프로젝트의 발행 버전이 아닙니다.');
  res.status(data.existing ? 200 : 201).json({ data: { id: data.review_id, answerId: data.answer_id, existing: Boolean(data.existing) } });
}));

// ── 같은 리뷰에 답변 추가 (REV-M7) ─────────────────────────────
router.post('/:reviewId/answers', wrap(async (req, res) => {
  const body = req.body || {};
  if (!checkClientRequestId(body.clientRequestId)) return invalid(res, 'clientRequestId', 'clientRequestId는 UUID여야 합니다.');
  const review = await findReview(req, req.params.reviewId);
  if (!review) return notFound(res);
  if (review.mode !== 'manual') return sendError(res, 409, 'NOT_MANUAL_REVIEW', '외부 AI 수동 리뷰에만 답변을 추가할 수 있습니다.');
  const problem = checkAnswer(body);
  if (problem) return invalid(res, problem.field, problem.message);
  const followUpOf = body.followUpOf ?? null;
  const followUpQuestion = body.followUpQuestion ?? null;
  if (followUpQuestion !== null && (typeof followUpQuestion !== 'string' || followUpQuestion.length > LIMITS.followUp)) {
    return invalid(res, 'followUpQuestion', '추가 질문은 2,000자 이하여야 합니다.');
  }
  if (followUpOf !== null) {
    if (typeof followUpOf !== 'string' || !UUID_RE.test(followUpOf)) return invalid(res, 'followUpOf', 'followUpOf는 이 리뷰의 답변 ID여야 합니다.');
    const { data, error } = await supabase.from('aa_review_answers').select('id')
      .eq('id', followUpOf).eq('review_id', review.id).eq('project_id', req.project.id).maybeSingle();
    if (error) throw error;
    if (!data) return invalid(res, 'followUpOf', 'followUpOf는 이 리뷰의 답변 ID여야 합니다.');
  }
  if (blocked(res, { tool: body.tool, answerMd: body.answerMd, followUpQuestion })) return;

  const findExisting = async () => {
    const { data, error } = await supabase.from('aa_review_answers').select('id')
      .eq('project_id', req.project.id).eq('user_id', req.user.id).eq('client_request_id', body.clientRequestId).maybeSingle();
    if (error) throw error;
    return data;
  };
  if (body.clientRequestId) {
    const existing = await findExisting();
    if (existing) return res.status(200).json({ data: { id: existing.id, existing: true } });
  }
  const { data, error } = await supabase.from('aa_review_answers').insert({
    review_id: review.id, project_id: req.project.id, user_id: req.user.id,
    tool: body.tool.trim(), answer_md: body.answerMd, follow_up_of: followUpOf, follow_up_question: followUpQuestion,
    client_request_id: body.clientRequestId ?? null,
  }).select('id').single();
  if (error) {
    if (error.code === '23505' && body.clientRequestId) {
      const existing = await findExisting();
      if (existing) return res.status(200).json({ data: { id: existing.id, existing: true } });
    }
    throw error;
  }
  res.status(201).json({ data: { id: data.id, existing: false } });
}));

// ── 답변 문단에서 Finding 만들기 (REV-M4, D-46) ───────────────────
// 기준: 버전 리뷰는 그 버전 스냅샷, Draft 리뷰는 revision이 지금과 같을 때만 컴포넌트를 연결한다(아니면 409 STALE_BASIS).
// 여러 건은 RPC 한 번 — 하나라도 틀리면 하나도 저장하지 않는다.
const RPC_ERRORS = {
  ANSWER_NOT_IN_REVIEW: [400, '이 리뷰의 답변이 아닙니다.'],
  EXCERPT_REQUIRES_ANSWER: [400, '발췌가 있으면 answerId가 필요합니다.'],
  PROJECT_NOT_FOUND: [404, '프로젝트를 찾을 수 없습니다.'],
  REVIEW_NOT_FOUND: [404, '리뷰를 찾을 수 없습니다.'],
};

router.post('/:reviewId/findings', wrap(async (req, res) => {
  const review = await findReview(req, req.params.reviewId);
  if (!review) return notFound(res);
  if (review.mode !== 'manual') return sendError(res, 409, 'NOT_MANUAL_REVIEW', '외부 AI 수동 리뷰에서만 Finding을 만들 수 있습니다.');
  const list = req.body?.findings;
  if (!Array.isArray(list) || list.length === 0 || list.length > FINDING_LIMITS.findings) {
    return invalid(res, 'findings', `Finding은 1~${FINDING_LIMITS.findings}개를 보냅니다.`);
  }
  const items = [];
  for (const [i, raw] of list.entries()) {
    const { value, error } = checkFindingInput(raw, i);
    if (error) return invalid(res, error.field, error.message);
    items.push(value);
  }

  // 기준 모델
  const linksComponents = items.some((it) => it.componentIds.length > 0);
  let components = null;
  if (linksComponents) {
    if (review.version_id) {
      const { data, error } = await supabase.from('aa_architecture_versions').select('model')
        .eq('id', review.version_id).eq('project_id', req.project.id).eq('user_id', req.user.id).maybeSingle();
      if (error) throw error;
      components = data?.model?.components ?? {};
    } else {
      const { data, error } = await supabase.from('aa_architecture_drafts').select('model, revision')
        .eq('project_id', req.project.id).eq('user_id', req.user.id).maybeSingle();
      if (error) throw error;
      if (!data || data.revision !== review.draft_revision) {
        return sendError(res, 409, 'STALE_BASIS', '리뷰 이후 Draft가 바뀌어 컴포넌트를 연결할 수 없습니다. 프로젝트 전체 Finding으로 만들거나, 발행 버전 기준으로 다시 검토하세요.',
          { reviewRevision: review.draft_revision, currentRevision: data?.revision ?? null });
      }
      components = data.model?.components ?? {};
    }
    for (const [i, it] of items.entries()) {
      const missing = it.componentIds.filter((id) => !Object.hasOwn(components, id));
      if (missing.length) {
        return sendError(res, 400, 'UNKNOWN_COMPONENT', '리뷰 기준 모델에 없는 컴포넌트입니다.', missing.map((componentId) => ({ field: `findings[${i}].componentIds`, componentId })));
      }
    }
  }

  // 답변·발췌: 같은 리뷰의 답변이고, 발췌가 원문에 그대로 있어야 한다
  const answerIds = [...new Set(items.map((it) => it.answerId).filter(Boolean))];
  if (answerIds.length) {
    if (answerIds.some((id) => !UUID_RE.test(id))) {
      const i = items.findIndex((it) => it.answerId && !UUID_RE.test(it.answerId));
      return sendError(res, 400, 'ANSWER_NOT_IN_REVIEW', '이 리뷰의 답변이 아닙니다.', [{ field: `findings[${i}].answerId` }]);
    }
    const { data, error } = await supabase.from('aa_review_answers').select('id, answer_md')
      .eq('project_id', req.project.id).eq('review_id', review.id).in('id', answerIds);
    if (error) throw error;
    const byId = new Map(data.map((a) => [a.id, a.answer_md]));
    for (const [i, it] of items.entries()) {
      if (!it.answerId) continue;
      if (!byId.has(it.answerId)) return sendError(res, 400, 'ANSWER_NOT_IN_REVIEW', '이 리뷰의 답변이 아닙니다.', [{ field: `findings[${i}].answerId` }]);
      if (it.excerpt !== null && !excerptInAnswer(it.excerpt, byId.get(it.answerId))) {
        return sendError(res, 400, 'EXCERPT_NOT_IN_ANSWER', '발췌가 답변 원문과 다릅니다. 답변에서 문단을 다시 고르세요.', [{ field: `findings[${i}].excerpt` }]);
      }
    }
  }

  if (blocked(res, items.map(({ title, rationale, recommendation, excerpt }) => ({ title, rationale, recommendation, excerpt })))) return;

  const { data, error } = await supabase.rpc('aa_create_findings', {
    p_project: req.project.id, p_user: req.user.id, p_review: review.id, p_findings: items,
  });
  if (error) {
    const known = Object.keys(RPC_ERRORS).find((k) => String(error.message).includes(k));
    if (known) {
      const [status, message] = RPC_ERRORS[known];
      return sendError(res, status, status === 404 ? 'NOT_FOUND' : known, message);
    }
    throw error;
  }
  res.status(201).json({ data });
}));

// ── 목록 (수동·자동 한 목록, REV-13) ───────────────────────────
router.get('/', wrap(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const { data: reviews, count, error } = await supabase.from('aa_reviews')
    .select('id, mode, version_id, draft_revision, bundle_id, bundle_scope, status, created_at, finished_at', { count: 'exact' })
    .eq('project_id', req.project.id).eq('user_id', req.user.id)
    .order('created_at', { ascending: false }).order('id').range(offset, offset + limit - 1);
  if (error) throw error;
  const ids = reviews.map((r) => r.id);
  let answers = [];
  if (ids.length) {
    const r = await supabase.from('aa_review_answers').select('review_id, tool, created_at')
      .eq('project_id', req.project.id).in('review_id', ids).order('created_at');
    if (r.error) throw r.error;
    answers = r.data;
  }
  let findings = [];
  if (ids.length) {
    const r = await supabase.from('aa_review_findings').select('review_id, status, severity')
      .eq('project_id', req.project.id).eq('user_id', req.user.id).in('review_id', ids);
    if (r.error) throw r.error;
    findings = r.data;
  }
  const ctx = await basisContext(req);
  res.json({
    data: reviews.map((rv) => ({
      ...serializeReview(rv, answers.filter((a) => a.review_id === rv.id), ctx),
      findingCounts: countOpenBySeverity(findings.filter((f) => f.review_id === rv.id)),   // 열린 것(open·accepted)만
    })),
    total: count ?? reviews.length,
  });
}));

// ── 상세 (번들 원문·답변 포함) ─────────────────────────────────
router.get('/:reviewId', wrap(async (req, res) => {
  const review = await findReview(req, req.params.reviewId);
  if (!review) return notFound(res);
  const { data: answers, error } = await supabase.from('aa_review_answers')
    .select('id, tool, answer_md, follow_up_of, follow_up_question, created_at')
    .eq('project_id', req.project.id).eq('review_id', review.id).order('created_at').order('id');
  if (error) throw error;
  const found = await supabase.from('aa_review_findings').select('*')
    .eq('project_id', req.project.id).eq('user_id', req.user.id).eq('review_id', review.id).order('created_at').order('code');
  if (found.error) throw found.error;
  const fctx = await findingContext(req, [review.id]);
  res.json({
    data: {
      ...serializeReview(review, answers, await basisContext(req)),
      bundleMd: review.bundle_md,
      scope: review.bundle_scope?.scope ?? null,
      summary: review.summary,
      answers: answers.map(serializeAnswer),
      findings: serializeFindings(found.data, fctx),
    },
  });
}));

module.exports = router;
