// 지원 종료일 확인 기록의 입력 규칙과 응답 모양, endoflife.date 응답 읽기. 네트워크와 Supabase를 부르지 않는 순수 함수.
const { CHECK_IDS } = require('./tech-stack');

const STATUSES = ['check', 'review', 'done'];
const LIMITS = { key: 160, version: 40, url: 500, note: 2000, evidence: 300 };
const DAY = 86400000;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
function httpUrl(v) {
  try { return ['http:', 'https:'].includes(new URL(v).protocol) && /^https?:\/\//.test(v); } catch { return false; }
}

/** 저장 요청 → { row } | { error: { field, message } } */
function parseLifecycle(body, now = Date.now()) {
  const bad = (field, message) => ({ error: { field, message } });
  if (!isObject(body)) return bad('body', '요청 형식이 올바르지 않습니다.');
  const row = {};
  for (const [field, column, limit] of [['productKey', 'product_key', LIMITS.key], ['productName', 'product_name', LIMITS.key], ['version', 'version', LIMITS.version]]) {
    const v = typeof body[field] === 'string' ? body[field].trim() : '';
    if (!v || v.length > limit) return bad(field, `1~${limit}자여야 합니다.`);
    row[column] = v;
  }
  for (const [field, column] of [['supportEnd', 'support_end'], ['extendedEnd', 'extended_end'], ['checkedAt', 'checked_at']]) {
    const v = body[field] || null;
    if (v !== null && !isDate(v)) return bad(field, '날짜는 YYYY-MM-DD 형식이어야 합니다.');
    row[column] = v;
  }
  if (row.support_end && row.extended_end && row.extended_end < row.support_end) return bad('extendedEnd', '연장 지원 종료일이 기본 지원 종료일보다 빠릅니다.');
  // 서버는 UTC라 한국 날짜가 하루 앞설 수 있다
  if (row.checked_at && Date.parse(row.checked_at) > now + DAY) return bad('checkedAt', '확인한 날은 오늘보다 뒤일 수 없습니다.');
  const url = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';
  if (url && (url.length > LIMITS.url || !httpUrl(url))) return bad('sourceUrl', `출처는 http(s)로 시작하는 ${LIMITS.url}자 이하 주소여야 합니다.`);
  row.source_url = url || null;
  const status = body.status ?? 'check';
  if (!STATUSES.includes(status)) return bad('status', '판단 값이 올바르지 않습니다.');
  if (status !== 'check' && !(row.source_url && row.checked_at)) return bad('status', '출처와 확인한 날을 적어야 판단을 남길 수 있습니다.');
  row.status = status;
  const note = body.note ?? '';
  if (typeof note !== 'string' || note.length > LIMITS.note) return bad('note', `${LIMITS.note.toLocaleString()}자 이하여야 합니다.`);
  row.note = note.trim();
  const evidence = body.evidence ?? {};
  if (!isObject(evidence)) return bad('evidence', '확인 근거의 형식이 올바르지 않습니다.');
  row.evidence = {};
  for (const [id, text] of Object.entries(evidence)) {
    if (!CHECK_IDS.has(id) || typeof text !== 'string' || text.length > LIMITS.evidence) return bad('evidence', `확인 근거는 항목마다 ${LIMITS.evidence}자 이하여야 합니다.`);
    if (text.trim()) row.evidence[id] = text.trim();
  }
  return { row };
}

const serializeLifecycle = (row) => ({
  id: row.id, productKey: row.product_key, productName: row.product_name, version: row.version,
  supportEnd: row.support_end, extendedEnd: row.extended_end, sourceUrl: row.source_url, checkedAt: row.checked_at,
  status: row.status, note: row.note, evidence: row.evidence, updatedAt: row.updated_at,
});

/** endoflife.date 제품 응답에서 쓰는 값만 고른다. 모양이 다르면 null */
function readReleases(body, slug) {
  const r = body?.result;
  if (r?.name !== slug || !Array.isArray(r.releases)) return null;
  const text = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : null);
  const date = (v) => (isDate(v) ? v : null);
  const policy = r.links?.releasePolicy;
  return {
    source: slug, label: text(r.label) ?? slug, pageUrl: `https://endoflife.date/${slug}`,
    policyUrl: typeof policy === 'string' && policy.length <= LIMITS.url && httpUrl(policy) ? policy : null,
    supportLabel: text(r.labels?.eol), extendedLabel: text(r.labels?.eoes),
    releases: r.releases.filter((x) => typeof x?.name === 'string').slice(0, 200).map((x) => ({
      name: x.name.slice(0, 40), label: text(x.label) ?? x.name.slice(0, 40),
      supportEnd: date(x.eolFrom), extendedEnd: date(x.eoesFrom), ended: x.isEol === true,
    })),
  };
}

module.exports = { STATUSES, LIMITS, parseLifecycle, serializeLifecycle, readReleases };
