// 등록 요청 검사 (순수 함수). 화면이 고친 값을 받되, 근거(원문 번호·문장·쪽)는 저장된 분석 결과에서 가져온다.
// 요구사항은 별칭(R12)으로 받고, 실제 id는 여기서 정해 모델의 연결까지 바꾼다.
const { randomUUID } = require('node:crypto');
const { validateModel } = require('./architecture-validator');
const { emptyModel } = require('./empty-model');
const { scanForSecrets } = require('./sensitive-scan');
const { lists } = require('./requirement-refs');
const { LIMITS, overviewMd } = require('./intake-check');

const KEY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const KINDS = ['fr', 'nfr'];
const CATEGORIES = ['availability', 'performance', 'scalability', 'security', 'operability', 'cost', 'other'];
const PRIORITIES = ['must', 'should', 'could'];
const AREAS = ['design', 'delivery'];
const NOTE_KINDS = ['question', 'decision', 'memo', 'todo'];
const MAX_REQUIREMENTS = 500;
const MAX_NOTES = 200;
const MAX_MD_BYTES = 65536;

class Invalid extends Error {
  constructor(field, message = '등록할 내용을 확인해 주세요.', extra = {}) {
    super(message);
    this.problem = { message, details: [{ field }], ...extra };
  }
}
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** 한 줄 값: 앞뒤 공백을 지우고, 비었으면 null. DB는 NUL 문자를 받지 않는다 */
function text(value, field, max, { required = false } = {}) {
  if ((value === undefined || value === null) && !required) return null;
  if (typeof value !== 'string' || value.includes('\0') || value.trim().length > max || (required && !value.trim())) throw new Invalid(field);
  return value.trim() || null;
}
function markdown(value, field) {
  if (typeof value !== 'string' || value.includes('\0') || Buffer.byteLength(value) > MAX_MD_BYTES) throw new Invalid(field);
  return value;
}
function oneOf(value, field, allowed) {
  if (!allowed.includes(value)) throw new Invalid(field);
  return value;
}
function list(value, field, max) {
  if (!Array.isArray(value) || value.length > max || !value.every(isObj)) throw new Invalid(field);
  return value;
}

/** 요구사항의 출처. 원문에서 찾지 못한 문장은 근거로 남기지 않는다 */
function sourceOf(intakeId, origin, area) {
  const source = { intakeId };
  if (area) source.area = area;
  if (origin?.externalId) source.externalIds = [origin.externalId];
  if (origin?.section) source.section = origin.section;
  if (origin?.evidence) {
    source.quote = [...origin.quote].slice(0, LIMITS.quote).join('');
    if (origin.evidence.page) source.page = origin.evidence.page;
  }
  return source;
}

function parse(body, row) {
  if (!isObj(body)) throw new Invalid('body');
  const found = new Map(row.result.extract.requirements.map((r) => [r.key, r]));
  const ids = new Map();

  const requirements = list(body.requirements, 'requirements', MAX_REQUIREMENTS).map((r, i) => {
    const at = (name) => `requirements[${i}].${name}`;
    if (typeof r.key !== 'string' || !KEY_RE.test(r.key) || ids.has(r.key)) throw new Invalid(at('key'));
    ids.set(r.key, randomUUID());
    const origin = found.get(r.key); // 화면에서 직접 더한 항목이면 없다
    return {
      id: ids.get(r.key),
      kind: oneOf(r.kind, at('kind'), KINDS),
      category: r.category == null ? null : oneOf(r.category, at('category'), CATEGORIES),
      priority: oneOf(r.priority, at('priority'), PRIORITIES),
      title: text(r.title, at('title'), LIMITS.title, { required: true }),
      description: text(r.description, at('description'), LIMITS.description),
      target: text(r.target, at('target'), LIMITS.target),
      source: sourceOf(row.id, origin, r.area === undefined ? origin?.area : oneOf(r.area, at('area'), AREAS)),
    };
  });

  const noteSource = [...`자료: ${row.source_name}`].slice(0, 200).join('');
  const notes = list(body.notes ?? [], 'notes', MAX_NOTES).map((n, i) => ({
    kind: oneOf(n.kind, `notes[${i}].kind`, NOTE_KINDS),
    title: text(n.title, `notes[${i}].title`, LIMITS.title, { required: true }),
    bodyMd: markdown(n.bodyMd ?? '', `notes[${i}].bodyMd`),
    source: noteSource,
  }));

  const value = {
    name: text(body.name, 'name', 120, { required: true }),
    description: text(body.description, 'description', 2000),
    readmeMd: markdown(body.readmeMd ?? overviewMd(row.result.extract.overview), 'readmeMd'),
    requirements, notes,
  };
  const issues = scanForSecrets(value);
  if (issues.length) {
    throw new Invalid('', '키·토큰으로 보이는 값이 있어 등록할 수 없습니다.',
      { status: 422, code: 'SENSITIVE_DATA_DETECTED', details: { issues, confirmable: false, scanId: null } });
  }
  return { ...value, model: parseModel(body.model, ids) };
}

/** 모델 없이 등록하면 빈 구성도로 시작한다 */
function parseModel(input, ids) {
  if (input === undefined || input === null) return emptyModel();
  if (!isObj(input)) throw new Invalid('model');
  const model = structuredClone(input);
  for (const { group, id, item } of lists(model)) {
    item.requirementIds = item.requirementIds.map((key) => {
      if (!ids.has(key)) throw new Invalid(`model.${group}.${id}.requirementIds`, '등록하지 않는 요구사항에 연결된 구성요소가 있습니다.');
      return ids.get(key);
    });
  }
  const { errors, tooLarge } = validateModel(model);
  if (tooLarge) throw new Invalid('model', '구성도가 너무 큽니다.', { status: 413, code: 'PAYLOAD_TOO_LARGE', details: tooLarge });
  if (errors.length) throw new Invalid('model', '구성도에 고칠 곳이 있습니다. 구성도를 빼고 등록할 수도 있습니다.', { details: errors });
  return model;
}

/** @returns {{ value } | { problem: { message, details, status?, code? } }} */
function parseRegistration(body, row) {
  try {
    return { value: parse(body, row) };
  } catch (err) {
    if (err instanceof Invalid) return { problem: err.problem };
    throw err;
  }
}

module.exports = { parseRegistration };
