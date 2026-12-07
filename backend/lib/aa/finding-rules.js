// Sprint 12 Finding 규칙 (D-46, 05 "Sprint 12 계약"). Supabase를 부르지 않는 순수 함수 — 단위 테스트 대상.
// 상태 전이는 Validation 없는 Sprint 12판: in_validation으로 가는 전이는 아직 없다(Sprint 13에서 추가).

const AREAS = ['reliability', 'performance', 'scalability', 'security', 'operations', 'cost', 'quality'];
const SEVERITIES = ['high', 'medium', 'low'];
const STATUSES = ['open', 'accepted', 'rejected', 'in_validation', 'resolved'];
const OPEN_STATUSES = ['open', 'accepted'];           // 배지·리뷰 개수에 세는 상태
const LIMITS = { title: 120, text: 2000, excerpt: 4000, reason: 1000, components: 20, findings: 20 };

// from → 허용되는 to (Sprint 12)
const TRANSITIONS = {
  open: ['accepted', 'rejected'],
  accepted: ['rejected', 'resolved', 'open'],
  rejected: ['open'],
  in_validation: ['open'],                             // Sprint 12에는 생기지 않지만 재오픈 경로는 열어 둔다
  resolved: ['open'],
};

const canTransition = (from, to) => Boolean(TRANSITIONS[from]?.includes(to));
const allowedTransitions = (from) => [...(TRANSITIONS[from] ?? [])];

/** 사유: 앞뒤 공백(탭·줄바꿈 포함) 제거 후 1~1000자. 아니면 null */
function normalizeReason(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return s && s.length <= LIMITS.reason ? s : null;
}

const toLf = (s) => String(s).replace(/\r\n?/g, '\n');

/** 발췌가 답변 원문에 그대로 들어 있는가 (줄바꿈만 LF로 맞춘다) */
function excerptInAnswer(excerpt, answerMd) {
  const e = toLf(excerpt);
  return e.length > 0 && toLf(answerMd).includes(e);
}

/** 연결 ID가 1개 이상이고 그중 현재 Draft에 남은 것이 0개일 때만 true (프로젝트 범위는 항상 false) */
function isOrphaned(componentIds, draftComponents) {
  if (!Array.isArray(componentIds) || componentIds.length === 0) return false;
  const present = draftComponents ?? {};
  return componentIds.every((id) => !Object.hasOwn(present, id));
}

/**
 * Finding 만들기 요청 한 건 검사 → { value } | { error: { field, message } }
 * 참조(컴포넌트·답변·발췌 원문)는 라우트가 기준 모델·답변을 읽은 뒤 확인한다.
 */
function checkFindingInput(item, index) {
  const at = (f) => `findings[${index}].${f}`;
  const err = (f, message) => ({ error: { field: at(f), message } });
  if (!item || typeof item !== 'object' || Array.isArray(item)) return { error: { field: `findings[${index}]`, message: 'Finding 형식이 올바르지 않습니다.' } };
  if (item.requirementIds !== undefined) return err('requirementIds', 'NFR 연결은 아직 지원하지 않습니다 (Sprint 13).');

  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!title || title.length > LIMITS.title) return err('title', `제목은 1~${LIMITS.title}자여야 합니다.`);
  const area = item.area ?? 'reliability';
  if (!AREAS.includes(area)) return err('area', '영역 값이 올바르지 않습니다.');
  const severity = item.severity ?? 'medium';
  if (!SEVERITIES.includes(severity)) return err('severity', '심각도는 high·medium·low 중 하나입니다.');
  for (const f of ['rationale', 'recommendation']) {
    if (item[f] !== undefined && item[f] !== null && (typeof item[f] !== 'string' || item[f].length > LIMITS.text)) return err(f, `${LIMITS.text}자 이하 문자열이어야 합니다.`);
  }

  const componentIds = item.componentIds ?? [];
  if (!Array.isArray(componentIds) || componentIds.length > LIMITS.components
      || componentIds.some((c) => typeof c !== 'string' || !c || c.length > 100)
      || new Set(componentIds).size !== componentIds.length) {
    return err('componentIds', `대상 컴포넌트는 서로 다른 ID ${LIMITS.components}개 이하여야 합니다.`);
  }

  const answerId = item.answerId ?? null;
  const excerpt = item.excerpt ?? null;
  if (answerId !== null && typeof answerId !== 'string') return err('answerId', 'answerId 형식이 올바르지 않습니다.');
  if (excerpt !== null) {
    if (typeof excerpt !== 'string' || !excerpt.trim()) return err('excerpt', '발췌가 비어 있습니다.');
    if (excerpt.length > LIMITS.excerpt) return err('excerpt', `발췌는 ${LIMITS.excerpt}자 이하여야 합니다.`);
    if (answerId === null) return err('answerId', '발췌가 있으면 answerId가 필요합니다.');
  }

  return {
    value: {
      title, area, severity,
      rationale: item.rationale ?? '', recommendation: item.recommendation ?? '',
      componentIds, answerId: answerId ? answerId.toLowerCase() : null, excerpt: excerpt === null ? null : toLf(excerpt),
    },
  };
}

/** 상태 변경으로 바뀌는 컬럼 */
function statusPatch(to, reason, now = new Date()) {
  return {
    status: to,
    reject_reason: to === 'rejected' ? reason : null,
    resolve_reason: to === 'resolved' ? reason : null,
    status_changed_at: now.toISOString(),
  };
}

/** 리뷰 기준 표시: 버전 { type, versionId, label } 또는 Draft { type, revision } */
function reviewBasis(review, versions) {
  if (!review) return null;
  return review.version_id
    ? { type: 'version', versionId: review.version_id, label: versions?.get(review.version_id)?.label ?? null }
    : { type: 'draft', revision: review.draft_revision };
}

function serializeFinding(row, { draftComponents, review, versions } = {}) {
  return {
    id: row.id,
    code: row.code,
    reviewId: row.review_id,
    basis: reviewBasis(review, versions),
    area: row.area,
    severity: row.severity,
    title: row.title,
    rationale: row.rationale,
    recommendation: row.recommendation,
    origin: row.origin,
    excerpt: row.excerpt,
    answerId: row.answer_id,
    componentIds: row.component_ids,
    anchor: row.anchor,
    orphaned: isOrphaned(row.component_ids, draftComponents),
    status: row.status,
    allowedTransitions: allowedTransitions(row.status),
    rejectReason: row.reject_reason,
    resolveReason: row.resolve_reason,
    statusChangedAt: row.status_changed_at,
    createdAt: row.created_at,
  };
}

/** 열린 Finding의 심각도별 개수 */
function countOpenBySeverity(rows) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const r of rows) if (OPEN_STATUSES.includes(r.status) && Object.hasOwn(counts, r.severity)) counts[r.severity] += 1;
  return counts;
}

module.exports = {
  AREAS, SEVERITIES, STATUSES, OPEN_STATUSES, LIMITS, TRANSITIONS,
  canTransition, allowedTransitions, normalizeReason, excerptInAnswer, isOrphaned,
  checkFindingInput, statusPatch, reviewBasis, serializeFinding, countOpenBySeverity,
};
