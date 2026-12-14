// Casebook 입력 규칙 (순수 함수, Supabase를 불러오지 않는다 → test/casebookRules.test.js)
//
// 원칙: 원문·개인정보는 저장하지 않는다. 코드·숫자·월 단위 날짜와 짧은 메모만 받는다.
//  - 메모: 300자 이하, 이메일·전화번호 형태가 있으면 거부
//  - 코드: 사용자 설정(cb_settings.codes)의 목록에 있어야 한다. 값은 코드에 하드코딩하지 않는다

const NOTE_MAX = 300;
const LABEL_MAX = 40;
const CODE_RE = /^[A-Za-z0-9_.-]{1,40}$/;
const VERSION_RE = /^[A-Za-z0-9_.+-]{1,40}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const KINDS = ['real', 'pilot', 'test'];
const TARGET_TYPES = ['rubric', 'pattern', 'command', 'template'];
const IMPROVEMENT_STATUSES = ['proposed', 'approved', 'applied', 'verified'];

/** 설정 코드 목록 키 → 이 목록을 쓰는 입력 칸 */
const CODE_LISTS = ['package', 'stage', 'step', 'career_band', 'role_group', 'result'];
const MAX_CODES_PER_LIST = 100;

// 개선 항목 상태 전이: 한 단계 앞으로, 또는 한 단계 뒤로(되돌리기)
const IMPROVEMENT_TRANSITIONS = {
  proposed: ['approved'],
  approved: ['applied', 'proposed'],
  applied: ['verified', 'approved'],
  verified: ['applied'],
};

class RuleError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

// ── 개인정보 형태 검사 ──
const EMAIL_RE = /[A-Za-z0-9._%+-]+\s*(?:@|\(at\)|\[at\])\s*[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/i;
// 날짜(2026-12-14, 2026.12.14)와 시각(10:30)은 숫자 연속 검사에서 뺀다
const DATE_LIKE_RE = /\b\d{4}[-./]\d{1,2}[-./]\d{1,2}\b|\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const DIGIT_RUN_RE = /\+?\(?\d[\d\s().-]*\d/g;
const PHONE_MIN_DIGITS = 9; // 02-123-4567(9자리)부터 전화번호로 본다

/** 이메일·전화번호처럼 보이는 문자열이 있으면 그 종류('email'|'phone'), 없으면 null */
function findPersonalPattern(text) {
  const s = String(text);
  if (EMAIL_RE.test(s)) return 'email';
  const stripped = s.replace(DATE_LIKE_RE, ' ');
  for (const m of stripped.matchAll(DIGIT_RUN_RE)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length >= PHONE_MIN_DIGITS) return 'phone';
  }
  return null;
}

/**
 * 짧은 메모 검사. 빈 값은 null. 문자열이 아니거나, 너무 길거나, 이메일·전화번호 형태면 RuleError.
 * @returns {string|null}
 */
function checkNote(value, field, { required = false, max = NOTE_MAX } = {}) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) throw new RuleError(field, `${field}은(는) 필수입니다.`);
    return null;
  }
  if (typeof value !== 'string') throw new RuleError(field, `${field}은(는) 문자열이어야 합니다.`);
  const text = value.trim();
  if (text.length > max) throw new RuleError(field, `${field}은(는) ${max}자 이하로 적어 주세요.`);
  const found = findPersonalPattern(text);
  if (found === 'email') throw new RuleError(field, `${field}에 이메일 주소 형태는 적을 수 없습니다.`);
  if (found === 'phone') throw new RuleError(field, `${field}에 전화번호 형태(9자리 이상 숫자)는 적을 수 없습니다.`);
  return text;
}

// ── 설정 코드 목록 ──

/**
 * cb_settings.codes 정규화. 형식이 틀리면 RuleError.
 * @returns {{ [list: string]: Array<{ code: string, label: string }> }}
 */
function normalizeCodes(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RuleError('codes', 'codes는 객체여야 합니다.');
  }
  const unknown = Object.keys(input).filter(k => !CODE_LISTS.includes(k));
  if (unknown.length) throw new RuleError('codes', `알 수 없는 코드 목록: ${unknown.join(', ')}`);

  const out = {};
  for (const key of CODE_LISTS) {
    const list = input[key];
    if (list === undefined || list === null) { out[key] = []; continue; }
    if (!Array.isArray(list)) throw new RuleError(`codes.${key}`, `codes.${key}는 배열이어야 합니다.`);
    if (list.length > MAX_CODES_PER_LIST) throw new RuleError(`codes.${key}`, `codes.${key}는 ${MAX_CODES_PER_LIST}개 이하여야 합니다.`);
    const seen = new Set();
    out[key] = list.map((item, i) => {
      const where = `codes.${key}[${i}]`;
      if (!item || typeof item !== 'object') throw new RuleError(where, `${where}는 { code, label } 객체여야 합니다.`);
      const code = typeof item.code === 'string' ? item.code.trim() : '';
      if (!CODE_RE.test(code)) throw new RuleError(where, `${where}.code는 영문·숫자·_.- 1~40자여야 합니다.`);
      if (seen.has(code)) throw new RuleError(where, `${where}.code가 중복됩니다: ${code}`);
      seen.add(code);
      const label = checkNote(item.label ?? code, `${where}.label`, { required: true, max: LABEL_MAX });
      return { code, label };
    });
  }
  return out;
}

/** 저장된 codes(형식이 어긋나도)를 목록별 코드 Set으로 */
function codeSets(codes) {
  const sets = {};
  for (const key of CODE_LISTS) {
    const list = codes && Array.isArray(codes[key]) ? codes[key] : [];
    sets[key] = new Set(list.map(i => i && i.code).filter(Boolean));
  }
  return sets;
}

/** 코드 칸 검사: 설정 목록에 있어야 한다. 빈 값은 null (required면 오류) */
function checkCode(value, field, list, sets, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new RuleError(field, `${field}은(는) 필수입니다.`);
    return null;
  }
  if (typeof value !== 'string' || !CODE_RE.test(value)) throw new RuleError(field, `${field} 형식이 올바르지 않습니다.`);
  if (!sets[list] || !sets[list].has(value)) {
    throw new RuleError(field, `${field} '${value}'가 설정의 ${list} 코드 목록에 없습니다. 설정에서 먼저 추가해 주세요.`);
  }
  return value;
}

// ── 기타 칸 ──
function checkEnum(value, field, allowed, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new RuleError(field, `${field}은(는) 필수입니다.`);
    return null;
  }
  if (!allowed.includes(value)) throw new RuleError(field, `${field}은(는) ${allowed.join('/')} 중 하나여야 합니다.`);
  return value;
}

function checkPattern(value, field, re, label, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new RuleError(field, `${field}은(는) 필수입니다.`);
    return null;
  }
  if (typeof value !== 'string' || !re.test(value)) throw new RuleError(field, `${field}은(는) ${label} 형식이어야 합니다.`);
  return value;
}

const checkMonth = (v, f, o) => checkPattern(v, f, MONTH_RE, 'YYYY-MM', o);
const checkDate = (v, f, o) => checkPattern(v, f, DATE_RE, 'YYYY-MM-DD', o);
const checkVersion = (v, f, o) => checkPattern(v, f, VERSION_RE, '영문·숫자·_.+- 1~40자', o);

function checkBool(value, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new RuleError(field, `${field}은(는) true/false여야 합니다.`);
  return value;
}

function checkInt(value, field, { min = 0, max = 10000 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) throw new RuleError(field, `${field}은(는) ${min}~${max} 정수여야 합니다.`);
  return n;
}

function checkNumber(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e9) throw new RuleError(field, `${field}은(는) 숫자여야 합니다.`);
  return n;
}

function checkTimestamp(value, field, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new RuleError(field, `${field}은(는) 필수입니다.`);
    return null;
  }
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw new RuleError(field, `${field}은(는) 날짜·시각 형식이어야 합니다.`);
  return new Date(value).toISOString();
}

/** 개선 항목 상태 전이 가능 여부 (같은 상태 유지는 허용) */
function canTransitionImprovement(from, to) {
  if (from === to) return true;
  return (IMPROVEMENT_TRANSITIONS[from] || []).includes(to);
}

/** 반영·검증 상태는 반영 버전이 있어야 한다 (DB CHECK와 같은 규칙) */
function needsAppliedVersion(status) {
  return status === 'applied' || status === 'verified';
}

/**
 * 객체에서 정해진 칸만 검사해 뽑는다. partial이면 들어온 칸만 검사한다(PATCH).
 * spec: { 칸이름: (value) => 정규화 값 }
 */
function pickFields(body, spec, { partial = false } = {}) {
  const src = body && typeof body === 'object' ? body : {};
  const out = {};
  for (const [field, check] of Object.entries(spec)) {
    if (partial && !Object.prototype.hasOwnProperty.call(src, field)) continue;
    const v = check(src[field]);
    if (v !== undefined) out[field] = v;
  }
  return out;
}

module.exports = {
  NOTE_MAX, LABEL_MAX, KINDS, TARGET_TYPES, IMPROVEMENT_STATUSES, CODE_LISTS, IMPROVEMENT_TRANSITIONS,
  UUID_RE, RuleError,
  findPersonalPattern, checkNote, normalizeCodes, codeSets, checkCode, checkEnum,
  checkMonth, checkDate, checkVersion, checkBool, checkInt, checkNumber, checkTimestamp,
  canTransitionImprovement, needsAppliedVersion, pickFields,
};
