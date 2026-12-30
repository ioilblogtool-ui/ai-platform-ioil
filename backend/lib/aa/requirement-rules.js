// 요구사항 입력 규칙. Supabase를 부르지 않는 순수 함수. 요구사항 API와 프로젝트 파일 가져오기가 함께 쓴다.
const { scanForSecrets } = require('./sensitive-scan');

const kinds = new Set(['fr', 'nfr']);
const categories = new Set(['availability', 'performance', 'scalability', 'security', 'operability', 'cost', 'other']);
const priorities = new Set(['must', 'should', 'could']);
const statuses = new Set(['active', 'deprecated']);

// Sprint 8 (REQ-06): NFR 측정 기준. 각 문자열 1~200자, 빈 값은 그 키 없음, {}·null = 없음 (05 §3)
const MEASUREMENT_KEYS = ['flowId', 'endpoint', 'environment', 'load', 'method'];
const MEASUREMENT_MAX = 200;
const FLOW_ID_RE = /^flw_[A-Za-z0-9]{10}$/;
function parseMeasurement(value) {
  if (value === null) return { value: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'measurement' };
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (!MEASUREMENT_KEYS.includes(k)) return { error: `measurement.${k}` };
    if (v === null || v === undefined) continue;
    if (typeof v !== 'string') return { error: `measurement.${k}` };
    const t = v.trim();
    if (!t) continue;
    if (t.length > MEASUREMENT_MAX) return { error: `measurement.${k}` };
    if (k === 'flowId' && !FLOW_ID_RE.test(t)) return { error: 'measurement.flowId' };
    out[k] = t;
  }
  return { value: out };
}

/** 만들기(creating)·고치기 요청 → { row } | { field } */
function parseRequirement(body, creating) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { field: 'body' };
  if (body.code !== undefined) return { field: 'code' };
  if (creating ? !kinds.has(body.kind) : body.kind !== undefined) return { field: 'kind' };
  const row = {};
  if (creating) row.kind = body.kind;
  for (const [field, allowed] of [['category', categories], ['priority', priorities], ['status', statuses]]) {
    if (body[field] === undefined) continue;
    if (!(field === 'category' && body[field] === null) && !allowed.has(body[field])) return { field };
    row[field] = body[field];
  }
  if (creating || body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 120) return { field: 'title' };
    row.title = body.title.trim();
  }
  for (const [field, limit] of [['description', 5000], ['target', 500], ['metric', 500]]) {
    const value = body[field];
    if (value === undefined) continue;
    if (value !== null && (typeof value !== 'string' || value.length > limit)) return { field };
    row[field] = value;
  }
  if (body.measurement !== undefined) {
    const m = parseMeasurement(body.measurement);
    if (m.error) return { field: m.error };
    row.measurement = m.value;
  }
  const order = body.sortOrder;
  if (order !== undefined) {
    if (!Number.isInteger(order) || order < -2147483648 || order > 2147483647) return { field: 'sortOrder' };
    row.sort_order = order;
  }
  const { measurement: _m, ...plain } = row;   // eslint-disable-line no-unused-vars
  const hit = scanForSecrets(plain)[0];
  if (hit) return { field: hit.path };
  return Object.keys(row).length ? { row } : { field: 'body' };
}

module.exports = { kinds, categories, statuses, parseRequirement };
