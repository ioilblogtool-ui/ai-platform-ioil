// 관심 조건의 형식 검사와 단어 비교. 실제 값은 DB(recruit_settings)에만 있다 — 저장소가 공개라 예시도 코드에 넣지 않는다.
//   years     내 경력 연차
//   fields    상세를 읽을 직군 단어 (비어 있으면 판단하지 않고 목록만 보여 준다)
//   roles     [{ name, keywords, fit(0~100), core }]  core: 제목에 다른 직무 말이 섞여도 점수를 크게 깎지 않는다
//   others    [{ name, keywords }]  직무 방향이 다른 말
//   techs     [{ name, keywords, points }]
//   places    [{ name, keywords, fit(0~100) }]  위에서부터 먼저 맞는 것
//   avoid     { duties, titles, except }  피하고 싶은 업무, 그런 직무의 제목, 예외 단어
//   links     [{ name, url, why }]  자동 수집하지 않아 직접 볼 곳
// 단어: 띄어쓰기는 있어도 없어도 맞고, *는 8자까지 아무 글자. 영문은 단어 단위로 비교한다.
class CriteriaError extends Error {}

const DEFAULT_WEIGHTS = { role: 35, tech: 25, career: 15, place: 15, work: 10 };
const DEFAULT_THRESHOLDS = { recommend: 70, consider: 50 };
const MAX_KEYWORDS = 80;
const MAX_ROWS = 40;

const fail = (message) => { throw new CriteriaError(message); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function text(value, label, max, required = true) {
  if (value == null && !required) return '';
  if (typeof value !== 'string') fail(`${label}: 글자로 적어 주세요.`);
  const v = value.trim();
  if (required && !v) fail(`${label}: 비어 있습니다.`);
  if (v.length > max) fail(`${label}: ${max}자까지 적을 수 있습니다.`);
  return v;
}
function number(value, label, min, max, fallback) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback;
    fail(`${label}: 숫자를 적어 주세요.`);
  }
  if (!Number.isInteger(value) || value < min || value > max) fail(`${label}: ${min}부터 ${max} 사이의 정수로 적어 주세요.`);
  return value;
}
function list(value, label, max) {
  if (value == null) return [];
  if (!Array.isArray(value)) fail(`${label}: 목록이어야 합니다.`);
  if (value.length > max) fail(`${label}: ${max}개까지 넣을 수 있습니다.`);
  return value;
}
function keywords(value, label, required = false) {
  const out = [...new Set(list(value, label, MAX_KEYWORDS).map((k) => text(k, label, 40)))];
  for (const k of out) {
    if ((k.match(/\*/g) || []).length > 2) fail(`${label}: "${k}"에 *는 두 번까지 쓸 수 있습니다.`);
    if (!/[^\s*]/.test(k)) fail(`${label}: "${k}"에 비교할 글자가 없습니다.`);
  }
  if (required && !out.length) fail(`${label}: 단어를 하나 이상 넣어 주세요.`);
  return out;
}
function rows(value, label, extra) {
  return list(value, label, MAX_ROWS).map((r) => {
    if (!isObject(r)) fail(`${label}: 형식이 올바르지 않습니다.`);
    const name = text(r.name, `${label} 이름`, 40);
    return { name, keywords: keywords(r.keywords, `${label} "${name}"`, true), ...extra(r, `${label} "${name}"`) };
  });
}

/** 화면이나 파일에서 받은 조건을 검사해 저장할 형태로 바꾼다. 틀리면 CriteriaError */
function normalizeCriteria(input) {
  if (!isObject(input)) fail('관심 조건 형식이 올바르지 않습니다.');
  const section = (key) => {
    if (input[key] == null) return {};
    if (!isObject(input[key])) fail(`${key} 형식이 올바르지 않습니다.`);
    return input[key];
  };
  const avoid = section('avoid');
  const weights = section('weights');
  const thresholds = section('thresholds');
  const out = {
    years: input.years == null ? null : number(input.years, '경력 연차', 0, 50),
    fields: keywords(input.fields, '관심 직군'),
    roles: rows(input.roles, '관심 직무', (r, l) => ({ fit: number(r.fit, `${l} 점수`, 0, 100, 100), core: r.core === true })),
    others: rows(input.others, '다른 직무', () => ({})),
    techs: rows(input.techs, '기술', (r, l) => ({ points: number(r.points, `${l} 점수`, 1, 25, 5) })),
    places: rows(input.places, '지역', (r, l) => ({ fit: number(r.fit, `${l} 점수`, 0, 100, 100) })),
    avoid: {
      duties: keywords(avoid.duties, '피할 업무'),
      titles: keywords(avoid.titles, '피할 제목'),
      except: keywords(avoid.except, '피할 업무의 예외'),
    },
    weights: Object.fromEntries(Object.entries(DEFAULT_WEIGHTS).map(([k, d]) => [k, number(weights[k], '배점', 0, 100, d)])),
    thresholds: Object.fromEntries(Object.entries(DEFAULT_THRESHOLDS).map(([k, d]) => [k, number(thresholds[k], '기준 점수', 0, 100, d)])),
    links: list(input.links, '직접 볼 곳', MAX_ROWS).map((l) => {
      if (!isObject(l)) fail('직접 볼 곳: 형식이 올바르지 않습니다.');
      const url = text(l.url, '직접 볼 곳 주소', 300);
      if (!/^https:\/\/[^\s]+$/.test(url)) fail('직접 볼 곳: 주소는 https://로 시작해야 합니다.');
      return { name: text(l.name, '직접 볼 곳 이름', 40), url, why: text(l.why, '직접 볼 곳 이유', 100, false) };
    }),
  };
  if (out.weights.role < 1) fail('직무 배점은 1 이상이어야 합니다.');
  if (out.thresholds.consider > out.thresholds.recommend) fail('검토 기준은 추천 기준보다 높을 수 없습니다.');
  return out;
}

/** 단어 목록 → 정규식. 비어 있으면 아무것도 맞지 않는다 */
function toRegExp(words) {
  if (!words.length) return /(?!)/;
  return new RegExp(words.map((w) => {
    const body = w.trim().split(/\s+/).map((p) => p.replace(/[.+?^${}()|[\]\\/-]/g, '\\$&').replace(/\*/g, '.{0,8}')).join('\\s?');
    return `${/^[a-z0-9]/i.test(w) ? '(?<![a-z0-9])' : ''}${body}${/[a-z0-9]$/i.test(w) ? '(?![a-z0-9])' : ''}`;
  }).join('|'), 'i');
}

/** 저장된 조건을 비교용으로 바꾼다. 조건이 없으면 null (판단하지 않음) */
function compileCriteria(stored) {
  if (!stored?.fields?.length) return null;
  const c = normalizeCriteria(stored);
  const compiled = (rs) => rs.map((r) => ({ ...r, re: toRegExp(r.keywords) }));
  return {
    ...c,
    fields: toRegExp(c.fields),
    roles: compiled(c.roles), others: compiled(c.others), techs: compiled(c.techs), places: compiled(c.places),
    avoid: { duties: toRegExp(c.avoid.duties), titles: toRegExp(c.avoid.titles), except: toRegExp(c.avoid.except) },
  };
}

module.exports = { CriteriaError, normalizeCriteria, compileCriteria, toRegExp };
