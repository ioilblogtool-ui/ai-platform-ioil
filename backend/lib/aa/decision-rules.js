// 결정 기록(ADR) 입력 규칙과 응답 모양. Supabase를 부르지 않는 순수 함수.
// 대안의 비교 값(facts)은 화면이 설계에서 계산해 보낸 글자를 그대로 남긴다. 나중에 설계가 바뀌어도 판단 근거는 바뀌지 않는다.
const { UUID_RE } = require('./errors');

const STATUSES = ['proposed', 'accepted', 'superseded'];
const EFFORTS = ['low', 'medium', 'high'];
const LIMITS = { title: 120, text: 3000, options: 3, name: 80, cost: 200, note: 1000, facts: 12, factLabel: 40, factValue: 400 };
const VIEW_ID_RE = /^view_[A-Za-z0-9_-]{1,64}$/;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function checkOption(raw, at) {
  const bad = (field, message) => ({ error: { field: `${at}.${field}`, message } });
  if (!isObject(raw)) return { error: { field: at, message: '대안 형식이 올바르지 않습니다.' } };
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > LIMITS.name) return bad('name', `대안 이름은 1~${LIMITS.name}자여야 합니다.`);
  const viewId = raw.viewId ?? null;
  if (viewId !== null && !(typeof viewId === 'string' && VIEW_ID_RE.test(viewId))) return bad('viewId', '배치안 ID가 올바르지 않습니다.');
  if (raw.chosen !== undefined && typeof raw.chosen !== 'boolean') return bad('chosen', '고른 안 표시는 true·false여야 합니다.');
  const effort = raw.effort ?? null;
  if (effort !== null && !EFFORTS.includes(effort)) return bad('effort', '전환 난이도 값이 올바르지 않습니다.');
  const value = { name, viewId, chosen: raw.chosen === true, effort };
  for (const [field, limit] of [['cost', LIMITS.cost], ['pros', LIMITS.note], ['cons', LIMITS.note]]) {
    const text = raw[field] ?? '';
    if (typeof text !== 'string' || text.length > limit) return bad(field, `${limit.toLocaleString()}자 이하여야 합니다.`);
    value[field] = text.trim();
  }
  const facts = raw.facts ?? [];
  if (!Array.isArray(facts) || facts.length > LIMITS.facts || facts.some((f) => !isObject(f)
    || typeof f.label !== 'string' || !f.label.trim() || f.label.length > LIMITS.factLabel
    || typeof f.value !== 'string' || f.value.length > LIMITS.factValue)) return bad('facts', '비교 값의 형식이 올바르지 않습니다.');
  value.facts = facts.map(({ label, value: text }) => ({ label, value: text }));
  return { value };
}

/** 만들기(creating)·고치기 요청 → { row } | { error: { field, message } } */
function parseDecision(body, creating) {
  const bad = (field, message) => ({ error: { field, message } });
  if (!isObject(body)) return bad('body', '요청 형식이 올바르지 않습니다.');
  const row = {};
  if (creating || body.title !== undefined) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > LIMITS.title) return bad('title', `제목은 1~${LIMITS.title}자여야 합니다.`);
    row.title = title;
  }
  for (const field of ['context', 'decision', 'consequences']) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string' || body[field].length > LIMITS.text) return bad(field, `${LIMITS.text.toLocaleString()}자 이하여야 합니다.`);
    row[field] = body[field].trim();
  }
  if (body.options !== undefined) {
    if (!Array.isArray(body.options) || body.options.length > LIMITS.options) return bad('options', `대안은 ${LIMITS.options}개까지 넣을 수 있습니다.`);
    row.options = [];
    for (const [i, raw] of body.options.entries()) {
      const { value, error } = checkOption(raw, `options[${i}]`);
      if (error) return { error };
      row.options.push(value);
    }
    if (row.options.filter((o) => o.chosen).length > 1) return bad('options', '고른 안은 하나여야 합니다.');
  }
  if (body.basisRevision !== undefined) {
    if (body.basisRevision !== null && !(Number.isInteger(body.basisRevision) && body.basisRevision >= 1 && body.basisRevision <= 2147483647)) return bad('basisRevision', '비교 기준 revision이 올바르지 않습니다.');
    row.basis_revision = body.basisRevision;
  }
  if (body.supersedesId !== undefined) {
    if (body.supersedesId !== null && !(typeof body.supersedesId === 'string' && UUID_RE.test(body.supersedesId))) return bad('supersedesId', '대체할 결정이 올바르지 않습니다.');
    row.supersedes_id = body.supersedesId?.toLowerCase() ?? null;
  }
  return Object.keys(row).length ? { row } : bad('body', '바꿀 내용이 없습니다.');
}

const serializeDecision = (row) => ({
  id: row.id, code: row.code, title: row.title, status: row.status,
  context: row.context, options: row.options, basisRevision: row.basis_revision,
  decision: row.decision, consequences: row.consequences, supersedesId: row.supersedes_id,
  decidedAt: row.decided_at, createdAt: row.created_at, updatedAt: row.updated_at,
});

/** 이 결정을 연결한 컴포넌트 */
const linkedComponents = (model, id) => Object.values(model?.components ?? {})
  .filter((c) => Array.isArray(c?.decisionIds) && c.decisionIds.some((v) => String(v).toLowerCase() === id))
  .map((c) => ({ id: c.id, name: c.name }));

module.exports = { STATUSES, EFFORTS, LIMITS, parseDecision, serializeDecision, linkedComponents };
