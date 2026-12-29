// 커리어 이력의 입력 규칙 (순수 함수). DB 제약(supabase/migrations/*_my_ai_career*.sql)과 같은 한도를 쓴다
const { AREA_KEYS } = require('./careerSkills');

class CareerError extends Error {}
const fail = (message) => { throw new CareerError(message); };

const MONTH_RE = /^(19|20)\d{2}-(0[1-9]|1[0-2])$/;
const BASES = ['proof', 'self', 'guess', 'check'];
const GOAL_STATUSES = ['planned', 'doing', 'done'];
const CREDENTIAL_KINDS = ['education', 'certificate', 'training', 'award'];
const MAX_LINES = 40;
const MAX_ITEMS = 20;
const MAX_IMPORT = { employments: 40, projects: 200, credentials: 100 };

// 밖에 보내거나 남기면 안 되는 것. 회사와 고객 이름은 여기서 알 수 없어 화면에서 안내한다
const SECRETS = [
  ['인터넷 주소', /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:internal|local|corp|intra)\b/i],
  ['이메일 주소', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/],
  ['전화번호', /(?<!\d)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/],
  ['서버 IP', /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/],
  ['비밀번호나 키', /(?:비밀번호|패스워드|password|passwd|secret|api[ _-]?key)\s*[:=]\s*\S+|\b(?:sk-|ghp_|AKIA|eyJ)[\w-]{12,}/i],
];
const secretsIn = (text) => SECRETS.filter(([, re]) => re.test(text)).map(([label]) => label);
const isSafe = (text) => !secretsIn(text).length;
function refuseSecrets(values) {
  const found = secretsIn(values.join('\n'));
  if (found.length) fail(`${found.join(', ')}(으)로 보이는 내용이 있습니다. 지우고 다시 해 주세요.`);
}

const text = (label, max, required = false) => (value) => {
  if (typeof value !== 'string') fail(`${label}: 글자로 적어 주세요.`);
  const v = value.trim();
  if (required && !v) fail(`${label}: 비어 있습니다.`);
  if (v.length > max) fail(`${label}: ${max}자까지 적을 수 있습니다.`);
  return v;
};
const month = (label, required = false) => (value) => {
  if (value === null || value === '') return required ? fail(`${label}: 비어 있습니다.`) : null;
  if (typeof value !== 'string' || !MONTH_RE.test(value)) fail(`${label}: 연도와 달을 확인해 주세요.`);
  return value;
};
const oneOf = (label, list) => (value) => (list.includes(value) ? value : fail(`${label}: 고를 수 없는 값입니다.`));
const number = (label, max) => (value) => {
  if (value === null) return null;
  return Number.isInteger(value) && value >= 1 && value <= max ? value : fail(`${label}: 1부터 ${max.toLocaleString()} 사이의 정수로 적어 주세요.`);
};
const lines = (label, max) => (value) => {
  if (!Array.isArray(value)) fail(`${label}: 목록이어야 합니다.`);
  const out = value.map(text(label, max)).filter(Boolean);
  if (out.length > MAX_LINES) fail(`${label}: ${MAX_LINES}줄까지 적을 수 있습니다.`);
  return out;
};

/** 여러 칸으로 된 항목의 목록. 첫 칸은 꼭 있어야 하고, 모두 빈 항목은 버린다 */
const items = (label, parts) => (value) => {
  if (!Array.isArray(value)) fail(`${label}: 목록이어야 합니다.`);
  const first = Object.keys(parts)[0];
  const out = value.map((item) => {
    if (item === null || typeof item !== 'object') fail(`${label}: 형식이 올바르지 않습니다.`);
    return Object.fromEntries(Object.entries(parts).map(([key, [name, max]]) => [key, text(`${label} ${name}`, max)(item[key] ?? '')]));
  }).filter((item) => Object.values(item).some(Boolean));
  if (out.some((item) => !item[first])) fail(`${label}: '${parts[first][0]}' 칸이 비어 있는 항목이 있습니다.`);
  if (out.length > MAX_ITEMS) fail(`${label}: ${MAX_ITEMS}개까지 적을 수 있습니다.`);
  return out;
};
/** 내부 주소나 비밀값이 섞이기 쉬운 칸 */
const safe = (read) => (value) => {
  const out = read(value);
  refuseSecrets(Array.isArray(out) ? out.flatMap((v) => (typeof v === 'string' ? v : Object.values(v))) : [out]);
  return out;
};

const FIELDS = {
  profile: { headline: text('한 줄 소개', 200), goal: text('목표', 1000), stages: lines('커리어 경로', 60), stage: text('지금 단계', 60) },
  employment: {
    company: text('회사', 100, true), department: text('부서', 100), position: text('직급', 100), job: text('직무', 100),
    start_month: month('입사 월', true), end_month: month('퇴사 월'), summary: text('설명', 2000), basis: oneOf('확인 상태', BASES),
  },
  project: {
    name: text('프로젝트 이름', 200, true), public_name: text('공개용 이름', 200), role: text('역할', 200),
    start_month: month('시작 월', true), end_month: month('종료 월'), overview: text('개요', 2000),
    duties: lines('한 일', 500), outcomes: lines('성과', 500), techs: lines('기술', 60), basis: oneOf('확인 상태', BASES),
    category: safe(text('사업 유형', 50)), scope: safe(text('담당 범위', 500)), own_techs: safe(lines('직접 설계한 기술', 60)),
    decisions: safe(items('의사결정', { title: ['정한 것', 200], options: ['검토한 대안', 500], choice: ['선택', 500], reason: ['이유', 1000], result: ['결과', 500] })),
    problems: safe(items('문제 해결', { title: ['문제', 500], action: ['한 일', 1000], result: ['결과', 500] })),
    evidence: safe(lines('근거', 300)), retro: safe(text('회고', 2000)),
    interview: safe(items('면접', { question: ['질문', 300], answer: ['답변', 2000] })),
  },
  credential: {
    kind: oneOf('종류', CREDENTIAL_KINDS), name: text('이름', 200, true), issuer: text('기관', 100),
    start_month: month('시작 월'), end_month: month('종료 월'), note: text('메모', 500),
  },
  goal: {
    title: safe(text('목표', 200, true)), due_month: month('기한'), status: oneOf('상태', GOAL_STATUSES), note: safe(text('메모', 500)),
    area: oneOf('역량', ['', ...AREA_KEYS]), subject: safe(text('학습 과목', 100)), study_hours: number('목표 공부 시간', 5000),
  },
  skill: { level: number('지금 수준', 5), target: number('목표 수준', 5), note: safe(text('메모', 1000)) },
};
const REQUIRED = { profile: [], employment: ['company', 'start_month'], project: ['name', 'start_month'], credential: ['kind', 'name'], goal: ['title'], skill: [] };

/** 정해진 칸만 골라 검사한다. partial이면 보낸 칸만 본다 (수정) */
function readFields(type, body, { partial = false, allowEmpty = false } = {}) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) fail('형식이 올바르지 않습니다.');
  const out = {};
  for (const [key, read] of Object.entries(FIELDS[type])) {
    if (body[key] !== undefined) out[key] = read(body[key]);
    else if (!partial && REQUIRED[type].includes(key)) read('');
  }
  if (partial && !allowEmpty && !Object.keys(out).length) fail('바꿀 내용이 없습니다.');
  checkPeriod(out);
  return out;
}
function checkPeriod({ start_month: from, end_month: to }) {
  if (from && to && to < from) fail('끝난 달이 시작한 달보다 빠릅니다.');
}

/** 일괄 등록: { employments: [{ id? | 회사 칸, projects: [...] }], credentials: [...] }. id가 있으면 이미 있는 회사에 프로젝트만 더한다 */
function readImport(body) {
  const list = (value, label, max) => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) fail(`${label}: 목록이어야 합니다.`);
    if (value.length > max) fail(`${label}: 한 번에 ${max}개까지 넣을 수 있습니다.`);
    return value;
  };
  const named = (name, read) => {
    try { return read(); } catch (err) {
      if (err instanceof CareerError) fail(`${typeof name === 'string' && name ? name.slice(0, 60) : '이름 없는 항목'} — ${err.message}`);
      throw err;
    }
  };
  const employments = list(body?.employments, '회사', MAX_IMPORT.employments).map((e) => ({
    id: e?.id ?? null,
    fields: e?.id ? null : named(e?.company, () => readFields('employment', e)),
    projects: list(e?.projects, '프로젝트', MAX_IMPORT.projects).map((p) => named(p?.name, () => readFields('project', p))),
  }));
  if (employments.reduce((n, e) => n + e.projects.length, 0) > MAX_IMPORT.projects) fail(`프로젝트: 한 번에 ${MAX_IMPORT.projects}개까지 넣을 수 있습니다.`);
  const credentials = list(body?.credentials, '학력·자격증', MAX_IMPORT.credentials).map((c) => named(c?.name, () => readFields('credential', c)));
  if (!credentials.length && !employments.some((e) => e.fields || e.projects.length)) fail('등록할 내용이 없습니다.');
  return { employments, credentials };
}

module.exports = { CareerError, FIELDS, BASES, CREDENTIAL_KINDS, GOAL_STATUSES, refuseSecrets, isSafe, MAX_IMPORT, readFields, checkPeriod, readImport };
