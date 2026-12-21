// AI 결과를 원문과 대조하고 정리한다 (순수 함수). AI가 말한 근거를 믿지 않고 코드로 확인한다.
const { scanForExport } = require('./sensitive-scan');

const LIMITS = { title: 120, description: 5000, target: 500, name: 120, quote: 300 };
const cut = (value, max) => { const c = [...String(value ?? '').trim()]; return c.length <= max ? c.join('') : `${c.slice(0, max - 1).join('')}…`; };

// 표 기호와 띄어쓰기는 글자를 뽑는 과정에서 달라지므로 비교에서 뺀다
const SKIP = /[\s*|\\]/;
const BR = /<br\s*\/?>/gi;
const norm = (value) => String(value ?? '').replace(BR, '').replace(/[\s*|\\]/g, '');

/** 원문을 비교용 글자열로 바꾸고, 각 글자가 원문 어디에 있었는지 함께 둔다 */
function indexSource(text, pages = []) {
  const blank = text.replace(BR, (tag) => ' '.repeat(tag.length));
  const at = [];
  let flat = '';
  for (let i = 0; i < blank.length; i++) if (!SKIP.test(blank[i])) { flat += blank[i]; at.push(i); }
  return { flat, at, pages };
}

/** 근거 문장의 원문 위치. 없으면 null */
function locate(index, quote) {
  const q = norm(quote);
  const i = q.length >= 4 ? index.flat.indexOf(q) : -1;
  if (i < 0) return null;
  const start = index.at[i], end = index.at[i + q.length - 1] + 1;
  return { start, end, page: index.pages.findLast((p) => p.offset <= start)?.page ?? null };
}

const ID_CHAR = 'A-Za-z0-9가-힣';
/** "PER-03" → 같은 모양의 번호를 찾는 정규식 문자열. 글자와 숫자가 모두 있어야 한다 */
function idShape(id) {
  if (!/[A-Za-z가-힣]/.test(id) || !/\d/.test(id) || id.length > 40) return null;
  return id.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\d+/g, (d) => `\\d{${d.length}}`);
}

/** 찾은 번호와 같은 모양인데 결과에 없는 원문 번호, 그리고 통째로 빠졌을 수 있는 다른 모양의 번호 묶음 */
function checkIds(text, found) {
  const got = new Set(found);
  const shapes = [...new Set(found.map(idShape).filter(Boolean))];
  const all = (shape) => [...new Set(text.match(new RegExp(`(?<![${ID_CHAR}-])${shape}(?!\\d)`, 'g')) ?? [])];
  const known = new Set(shapes.flatMap(all));
  const groups = new Map();
  for (const id of all('[A-Z]{2,5}-\\d{2,4}')) {
    if (known.has(id) || got.has(id)) continue;
    const prefix = id.split('-')[0];
    groups.set(prefix, [...(groups.get(prefix) ?? []), id]);
  }
  return {
    sourceIds: known.size,
    missingIds: [...known].filter((id) => !got.has(id)),
    otherIds: [...groups.values()].filter((ids) => ids.length >= 3).map((ids) => ({ count: ids.length, examples: ids.slice(0, 3) })),
  };
}

/** A 결과 정리: 별칭 다시 매기기, 길이 맞추기, 근거 위치, 같은 문구 표시 */
function cleanExtract(raw, text, pages) {
  const index = indexSource(text, pages);
  const byText = new Map();
  const requirements = raw.requirements.map((r, i) => {
    const key = `R${i + 1}`;
    const same = norm(r.description);
    if (same) byText.set(same, [...(byText.get(same) ?? []), key]);
    return {
      key, externalId: cut(r.externalId, 60), section: cut(r.section, 200), quote: String(r.quote ?? '').trim(),
      kind: r.kind, category: r.category, area: r.area, priority: r.priority,
      title: cut(r.title, LIMITS.title) || '제목 없음', description: cut(r.description, LIMITS.description), target: cut(r.target, LIMITS.target),
      evidence: locate(index, r.quote),
    };
  });
  for (const r of requirements) r.sameAs = (byText.get(norm(r.description)) ?? []).filter((k) => k !== r.key);
  const ids = requirements.map((r) => r.externalId).filter(Boolean);
  return {
    extract: {
      overview: raw.overview,
      requirements,
      questions: raw.questions.map((q, i) => ({ key: `Q${i + 1}`, kind: q.kind, title: cut(q.title, LIMITS.title), detail: q.detail, quotes: q.quotes })),
      decisions: raw.decisions.map((d, i) => ({ key: `D${i + 1}`, title: cut(d.title, LIMITS.title), detail: d.detail, quote: d.quote, evidence: locate(index, d.quote) })),
    },
    checks: {
      ...checkIds(text, ids),
      repeatedIds: [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))],
      unnumbered: requirements.filter((r) => !r.externalId).length,
      noEvidence: requirements.filter((r) => !r.evidence).map((r) => r.key),
    },
  };
}

/** B에 보낼 내용: 화면용 위치 정보와 표시는 뺀다 */
const composeInput = (extract) => ({
  overview: extract.overview,
  requirements: extract.requirements.map(({ evidence: _e, sameAs: _s, ...r }) => r),
  questions: extract.questions, decisions: extract.decisions,
});

/** B 결과 정리: 원문에 없는 기술 이름은 지우고, 없는 대상을 가리키는 연결은 뺀다 */
function cleanCompose(raw, extract, text) {
  const low = norm(text).toLowerCase();
  const inSource = (technology) => technology.split(/[\s,/()·+]+/).every((t) => low.includes(norm(t).toLowerCase()));
  const design = new Set(extract.requirements.filter((r) => r.area === 'design').map((r) => r.key));
  const alias = new Map(raw.components.map((c, i) => [c.key, `C${i + 1}`]));
  const removedTechnology = [];
  const components = raw.components.map((c, i) => {
    const technology = cut(c.technology, LIMITS.name);
    const ok = inSource(technology);
    if (!ok) removedTechnology.push({ key: `C${i + 1}`, technology });
    return {
      key: `C${i + 1}`, type: c.type, name: cut(c.name, LIMITS.name) || '이름 없음', technology: ok ? technology : '',
      basis: c.basis, requirementKeys: [...new Set(c.requirementKeys)].filter((k) => design.has(k)),
    };
  });
  const relations = raw.relations
    .map((r) => ({ from: alias.get(r.from), to: alias.get(r.to), label: cut(r.label, LIMITS.name), protocol: cut(r.protocol, 40), mode: r.mode }))
    .filter((r) => r.from && r.to && r.from !== r.to);
  return { compose: { components, relations }, checks: { removedTechnology, removedRelations: raw.relations.length - relations.length } };
}

/** 프로젝트 개요 기본 글 (README_TEMPLATE와 같은 제목) */
function overviewMd(overview) {
  const list = (items) => (items ?? []).map((x) => `- ${String(x).trim()}`).join('\n');
  const part = (title, ...body) => `## ${title}\n${body.filter(Boolean).join('\n\n')}\n`;
  return [
    part('목적', overview.summary, list(overview.goals)),
    part('범위', list(overview.inScope), overview.outOfScope?.length ? `제외:\n${list(overview.outOfScope)}` : ''),
    part('가정'), part('링크'),
  ].join('\n');
}

const CONFIDENTIAL = /기밀|대외비|confidential|(무단|제\s*3자)[^.\n]{0,30}금지/i;
/** 보내기 전 검사. blocks가 있으면 보낼 수 없고, warnings는 확인하면 보낼 수 있다. 위치는 줄 번호 */
function scanSource(text) {
  const lines = text.split('\n');
  const { blocks, warnings } = scanForExport(lines);
  const withLine = ({ rule, path, sample }) => ({ rule, line: Number(path.slice(1, -1)) + 1, sample });
  lines.forEach((line, i) => { const m = line.match(CONFIDENTIAL); if (m) warnings.push({ rule: 'confidential', path: `[${i}]`, sample: cut(m[0], 40) }); });
  return { blocks: blocks.map(withLine), warnings: warnings.map(withLine) };
}

module.exports = { LIMITS, norm, indexSource, locate, checkIds, cleanExtract, composeInput, cleanCompose, overviewMd, scanSource };
