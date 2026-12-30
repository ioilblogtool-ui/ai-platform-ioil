// 프로젝트 파일: 개요 + 설계 + 요구사항 + 결정 기록을 JSON 하나로 내보내고, 새 프로젝트로 가져온다. Supabase를 부르지 않는 순수 함수.
// 파일 안에서는 요구사항·결정을 코드(FR-001, ADR-001)로 잇고, 가져올 때 새 ID로 바꾼다. 컴포넌트·관계·View ID는 설계 안에서만 쓰여 그대로 둔다.
// 넣지 않는 것: 발행한 버전, 리뷰, 노트, 원본 자료(Intake), 커리어 연결.
const { randomUUID } = require('node:crypto');
const { validateModel, placementWarnings } = require('./architecture-validator');
const { lists } = require('./requirement-refs');
const { parseRequirement, statuses } = require('./requirement-rules');
const { STATUSES: DECISION_STATUSES, parseDecision } = require('./decision-rules');
const { scanForSecrets, scanForExport } = require('./sensitive-scan');

const FORMAT = 'aa-project';
const VERSION = 1;
const LIMITS = { requirements: 1000, decisions: 200, description: 2000, readmeBytes: 64 * 1024 };
const REQUIREMENT_FIELDS = ['kind', 'category', 'title', 'description', 'target', 'metric', 'priority', 'status', 'measurement'];
const CODE_RE = { fr: /^FR-\d{3,6}$/, nfr: /^NFR-\d{3,6}$/, adr: /^ADR-\d{3,6}$/ };
const MAX_ERRORS = 50;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const byCode = (a, b) => a.code.localeCompare(b.code, 'en', { numeric: true });
const decisionHolders = (model) => Object.entries(isObject(model?.components) ? model.components : {}).filter(([, c]) => Array.isArray(c?.decisionIds));

/** 요구사항·결정 연결을 바꾼 새 모델. 못 찾은 연결은 빼고 missing에 모은다 */
function relink(source, requirement, decision) {
  const model = structuredClone(source), missing = [];
  const swap = (values, find, path) => values.flatMap((value) => {
    const next = typeof value === 'string' ? find(value) : undefined;
    if (!next) missing.push({ path, value: String(value).slice(0, 60) });
    return next ? [next] : [];
  });
  for (const { group, id, item } of lists(model)) item.requirementIds = swap(item.requirementIds, requirement, `${group}.${id}.requirementIds`);
  for (const [id, c] of decisionHolders(model)) c.decisionIds = swap(c.decisionIds, decision, `components.${id}.decisionIds`);
  return { model, missing };
}

/** DB 행 → 파일 내용 */
function buildProjectFile({ project, model, requirements, decisions }) {
  const requirementCode = new Map(requirements.map((r) => [r.id, r.code])), decisionCode = new Map(decisions.map((d) => [d.id, d.code]));
  return {
    format: FORMAT, version: VERSION,
    project: { name: project.name, description: project.description ?? null, readmeMd: project.readme_md ?? '' },
    model: relink(model, (id) => requirementCode.get(id.toLowerCase()), (id) => decisionCode.get(id.toLowerCase())).model,
    requirements: [...requirements].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || byCode(a, b))
      .map((r) => ({ code: r.code, ...Object.fromEntries(REQUIREMENT_FIELDS.map((k) => [k, r[k] ?? (k === 'measurement' ? {} : null)])) })),
    decisions: [...decisions].sort(byCode).map((d) => ({
      code: d.code, title: d.title, status: d.status, context: d.context, options: d.options, decision: d.decision, consequences: d.consequences,
      supersedes: decisionCode.get(d.supersedes_id) ?? null, decidedAt: d.decided_at ? new Date(d.decided_at).toISOString() : null,   // DB는 +00:00으로 돌려준다
    })),
  };
}

function readList(raw, name, limit, read, errors) {
  if (!Array.isArray(raw)) { errors.push({ path: name, message: `${name}는 배열이어야 합니다.` }); return []; }
  if (raw.length > limit) { errors.push({ path: name, message: `${name}는 ${limit.toLocaleString()}개까지 넣을 수 있습니다.` }); return []; }
  const seen = new Set();
  return raw.flatMap((item, i) => {
    const path = `${name}[${i}]`;
    if (!isObject(item)) { errors.push({ path, message: '형식이 올바르지 않습니다.' }); return []; }
    const row = read(item, path);
    if (!row) return [];
    if (seen.has(row.code)) { errors.push({ path: `${path}.code`, message: `코드가 겹칩니다: ${row.code}` }); return []; }
    seen.add(row.code);
    return [row];
  });
}

/**
 * 파일 검사 + 새 ID 만들기.
 * @returns {{ errors: {path,message}[] } | { project, model, requirements, decisions, counters, warnings, sensitive }}
 *   requirements·decisions는 project_id·user_id만 더하면 넣을 수 있는 행이다
 */
function readProjectFile(file) {
  const errors = [];
  const fail = (path, message) => { errors.push({ path, message }); };
  const done = () => ({ errors: errors.slice(0, MAX_ERRORS) });
  if (!isObject(file) || file.format !== FORMAT) { fail('format', 'AA Workbench에서 내보낸 프로젝트 파일이 아닙니다.'); return done(); }
  if (file.version !== VERSION) { fail('version', `지원하지 않는 파일 버전입니다: ${String(file.version).slice(0, 20)}`); return done(); }
  if (!isObject(file.project)) { fail('project', '프로젝트 정보가 없습니다.'); return done(); }
  if (!isObject(file.model)) { fail('model', '설계가 없습니다.'); return done(); }

  const { name, description = null, readmeMd = '' } = file.project;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) fail('project.name', '이름은 1~120자여야 합니다.');
  if (description !== null && (typeof description !== 'string' || description.length > LIMITS.description)) fail('project.description', `설명은 ${LIMITS.description.toLocaleString()}자 이하여야 합니다.`);
  if (typeof readmeMd !== 'string' || Buffer.byteLength(readmeMd, 'utf8') > LIMITS.readmeBytes) fail('project.readmeMd', '개요는 64KB 이하여야 합니다.');

  const requirements = readList(file.requirements ?? [], 'requirements', LIMITS.requirements, (item, path) => {
    const { row, field } = parseRequirement(Object.fromEntries(REQUIREMENT_FIELDS.filter((k) => item[k] !== undefined).map((k) => [k, item[k]])), true);
    if (field) { fail(`${path}.${field}`, '요구사항 값이 올바르지 않습니다.'); return null; }
    if (typeof item.code !== 'string' || !CODE_RE[row.kind].test(item.code)) { fail(`${path}.code`, `코드는 ${row.kind.toUpperCase()}-001 모양이어야 합니다.`); return null; }
    if (row.kind !== 'nfr' && Object.keys(row.measurement ?? {}).length) { fail(`${path}.measurement`, '측정 기준은 비기능 요구사항에만 둘 수 있습니다.'); return null; }
    // 여러 행을 한 번에 넣으면 빠진 칸이 NULL로 채워진다. NOT NULL인 칸은 기본값을 적는다
    return { category: null, description: null, target: null, metric: null, priority: 'should', status: [...statuses][0], measurement: {}, ...row, id: randomUUID(), code: item.code };
  }, errors);
  requirements.forEach((r, i) => { r.sort_order = i; });

  const supersedes = new Map();
  const decisions = readList(file.decisions ?? [], 'decisions', LIMITS.decisions, (item, path) => {
    const { row, error } = parseDecision({ title: item.title, context: item.context ?? '', options: item.options ?? [], decision: item.decision ?? '', consequences: item.consequences ?? '' }, true);
    if (error) { fail(`${path}.${error.field}`, error.message); return null; }
    if (typeof item.code !== 'string' || !CODE_RE.adr.test(item.code)) { fail(`${path}.code`, '코드는 ADR-001 모양이어야 합니다.'); return null; }
    if (!DECISION_STATUSES.includes(item.status)) { fail(`${path}.status`, '결정 상태가 올바르지 않습니다.'); return null; }
    const decided = item.status !== 'proposed';
    const at = decided && typeof item.decidedAt === 'string' ? new Date(item.decidedAt) : null;
    if (decided && (!row.decision || !at || Number.isNaN(at.getTime()))) { fail(path, '채택했거나 대체된 결정에는 결정 내용과 결정한 날이 있어야 합니다.'); return null; }
    if (item.supersedes != null) supersedes.set(item.code, { code: item.supersedes, path: `${path}.supersedes` });
    return { ...row, id: randomUUID(), code: item.code, status: item.status, decided_at: at?.toISOString() ?? null, supersedes_id: null };
  }, errors);

  const requirementIds = new Map(requirements.map((r) => [r.code, r.id])), decisionIds = new Map(decisions.map((d) => [d.code, d.id]));
  for (const d of decisions) {
    const target = supersedes.get(d.code);
    if (!target) continue;
    if (target.code === d.code || !decisionIds.has(target.code)) fail(target.path, '대체한 결정을 파일에서 찾을 수 없습니다.');
    else d.supersedes_id = decisionIds.get(target.code);
  }
  for (const [id, c] of Object.entries(isObject(file.model.components) ? file.model.components : {})) {
    if (c?.decisionIds !== undefined && !Array.isArray(c.decisionIds)) fail(`model.components.${id}.decisionIds`, 'decisionIds는 배열이어야 합니다.');
  }
  const { model, missing } = relink(file.model, (code) => requirementIds.get(code), (code) => decisionIds.get(code));
  for (const { path, value } of missing) fail(`model.${path}`, `파일에 없는 코드를 가리킵니다: ${value}`);

  const checked = validateModel(model);
  if (checked.tooLarge) fail('model', '설계 모델이 너무 큽니다. (최대 1MB, 컴포넌트 500개)');
  for (const e of checked.errors ?? []) fail(`model.${e.path}`, e.message);
  requirements.forEach((r, i) => { if (r.measurement.flowId && !model.flows?.[r.measurement.flowId]) fail(`requirements[${i}].measurement.flowId`, '측정 기준의 API Flow가 설계에 없습니다.'); });
  for (const hit of scanForSecrets({ project: file.project, requirements, decisions })) fail(hit.path, `키·토큰으로 보이는 값이 있습니다 (${hit.rule}: ${hit.sample}).`);
  if (errors.length) return done();

  const last = (rows) => rows.reduce((max, { code }) => Math.max(max, Number(code.split('-')[1])), 0);
  const counters = Object.fromEntries([['FR', requirements.filter((r) => r.kind === 'fr')], ['NFR', requirements.filter((r) => r.kind === 'nfr')], ['ADR', decisions]].map(([k, rows]) => [k, last(rows)]).filter(([, n]) => n));
  return {
    project: { name: name.trim(), description, readmeMd }, model, requirements, decisions, counters,
    warnings: [...checked.warnings, ...placementWarnings(model)],
    sensitive: scanForExport(file).warnings,
  };
}

/** 가져오기 전에 보여 줄 요약 */
function summarize({ project, model, requirements, decisions, warnings, sensitive }) {
  return {
    name: project.name, description: project.description,
    counts: { components: Object.keys(model.components).length, relations: Object.keys(model.relations).length, views: model.views.length, flows: Object.keys(model.flows ?? {}).length, requirements: requirements.length, decisions: decisions.length },
    warnings: warnings.slice(0, MAX_ERRORS), sensitive: sensitive.slice(0, MAX_ERRORS),
  };
}

module.exports = { FORMAT, VERSION, LIMITS, buildProjectFile, readProjectFile, summarize };
