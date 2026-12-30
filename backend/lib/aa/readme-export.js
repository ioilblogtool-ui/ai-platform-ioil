// README.md 내보내기 본문 (Sprint 4 Step 5 · RDM-02~05 · 05 "readme-md 규칙" Sprint 4 단계 적용 · Q1·Q2).
// 순수 함수: 입력(프로젝트·Draft·요구사항·구역)이 같으면 본문(body)이 같다. 생성 시각은 꼬리말(footer)에만 넣는다.
// 컴포넌트는 별칭 없이 이름으로 쓴다. 내부 ID·좌표·노트는 넣지 않는다 (normalize.js).
const { normalizeModel } = require('./normalize');
const { basisText, basisFileTag } = require('./export-basis');
const { toMermaidFlowchart } = require('./mermaid-export');
const { deploymentSectionLines, strategySectionLines } = require('./deployment-export');
const { flowSequence, flowSummaryLines } = require('./flow-export');
const { linkedComponents } = require('./decision-rules');

// Sprint 7: deployment(배치안 구성도·구현 대상)·deployStrategy(배포 전략)는 기본 꺼짐, 배치안이 없으면 내용 없음
const DEFAULT_SECTIONS = Object.freeze({ overview: true, logicalDiagram: true, nfr: true, deployment: false, deployStrategy: false });
const SECTION_KEYS = Object.keys(DEFAULT_SECTIONS);

/** 요청의 sections → 정해진 키만 남긴 boolean 객체 (그 밖의 키는 무시, 없는 키는 기본값) */
function normalizeSections(input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = Object.fromEntries(SECTION_KEYS.map((k) => [k, src[k] === undefined ? DEFAULT_SECTIONS[k] : src[k] === true]));
  // 설계 결정도 켰을 때만 키를 넣는다
  if (src.decisions === true) out.decisions = true;
  // Sprint 8 (05 §7.6): apiFlows = 고른 흐름 id 배열. 비었거나 없으면 구역 없음 (기존 응답 모양을 바꾸지 않게 있을 때만)
  if (Array.isArray(src.apiFlows) && src.apiFlows.length) out.apiFlows = [...new Set(src.apiFlows.filter((x) => typeof x === 'string'))];
  return out;
}

// Markdown 표 칸: 줄바꿈·파이프가 표를 깨지 않게 한다
function cell(value) {
  return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim() || '—';
}

function slugify(name) {
  const slug = String(name ?? '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || 'project';
}

const CATEGORY_LABEL = {
  availability: '가용성', performance: '성능', scalability: '확장성', security: '보안',
  operability: '운영성', cost: '비용', other: '기타',
};

/** 컴포넌트 표. 근거(사실·추정·확인 필요)를 적은 것이 있을 때만 열을 더한다 */
function componentTable(components) {
  const withBasis = components.some((c) => c.basis);
  const out = [`| 컴포넌트 | 타입 | 기술 | 그룹 | 주요 설정 | 요구사항 | 설명 |${withBasis ? ' 근거 |' : ''}`, `|---|---|---|---|---|---|---|${withBasis ? '---|' : ''}`];
  for (const c of components) {
    const settings = [...c.properties, ...c.custom].map((p) => `${p.label}: ${p.value}`).join(', ');
    out.push(`| ${cell(c.name)} | ${cell(c.typeLabel)} | ${cell(c.technology)} | ${cell(c.group)} | ${cell(settings)} | ${cell(c.requirementCodes.join(', '))} | ${cell(c.summary)} |${withBasis ? ` ${cell(c.basis)} |` : ''}`);
  }
  return out;
}

/** 관계 표. Sprint 8: 운영·보안 속성이 하나라도 있을 때만 열을 더한다 (없으면 Sprint 7과 같은 표) */
function relationTable(relations) {
  const withOps = relations.some((r) => r.ops), withBasis = relations.some((r) => r.basis);
  const out = [`| 호출하는 쪽 | 호출받는 쪽 | 프로토콜 | 방식 | 설명 |${withOps ? ' 운영·보안 |' : ''}${withBasis ? ' 근거 |' : ''}`, `|---|---|---|---|---|${withOps ? '---|' : ''}${withBasis ? '---|' : ''}`];
  for (const r of relations) {
    out.push(`| ${cell(r.fromName)} | ${cell(r.toName)} | ${cell(r.protocol)} | ${cell(r.mode === 'async' ? '비동기' : r.mode === 'sync' ? '동기' : null)} | ${cell(r.label)} |${withOps ? ` ${cell(r.ops)} |` : ''}${withBasis ? ` ${cell(r.basis)} |` : ''}`);
  }
  return out;
}

/**
 * @param {{ project: { name: string, readmeMd?: string }, model: object, revision: number,
 *           requirements?: object[], decisions?: object[], sections?: object }} input
 * @returns {{ body: string, filename: string, sections: Record<string, boolean> }}
 */
function buildReadme({ project, model, revision, basis, requirements = [], decisions = [], sections }) {
  const b = basis ?? { source: 'draft', revision };   // Sprint 6: 버전 기준이면 { source: 'version', label, publishedAt }
  const on = normalizeSections(sections);
  const n = normalizeModel(model, { requirements, withIndex: true });
  // 요약 표는 최상위 구성만 센다. 내부 구성에만 있는 컴포넌트와 그 관계는 ④-1에서 주인별로 쓴다
  const inner = new Map(n.components.filter((c) => c.ownerRef).map((c) => [c.ref, c.ownerRef]));
  const components = n.components.filter((c) => !inner.has(c.ref));
  const relations = n.relations.filter((r) => !inner.has(r.from) && !inner.has(r.to));
  const out = [];

  // ① 제목·기준 (시각은 넣지 않는다 — 꼬리말에만)
  out.push(`# ${String(project.name).replace(/\r?\n/g, ' ')}`, '');
  out.push(`> 기준: ${basisText(b)}. AA Workbench에서 내보낸 문서입니다.`, '');

  // ② 프로젝트 개요 (선택)
  if (on.overview) {
    out.push('## 프로젝트 개요', '');
    const overview = String(project.readmeMd ?? '').trim();
    // 개요의 제목 단계를 한 단계 내려 README 구조 안에 넣는다
    out.push(overview ? overview.replace(/^(#{1,5}) /gm, '#$1 ') : '_개요가 비어 있습니다._', '');
  }

  // ③ 아키텍처 요약 (고정)
  out.push('## 아키텍처 요약', '');
  out.push(`- 컴포넌트 ${components.length}개 · 관계 ${relations.length}개 · 그룹 ${n.groups.length}개`);
  if (n.details) out.push(`- 내부 구성: ${n.details.map((d) => `${n.components.find((c) => c.ref === d.ownerRef)?.name}(${[...inner.values()].filter((ref) => ref === d.ownerRef).length}개)`).join(', ')}`);
  out.push(`- 기술 스택: ${n.techStack.length ? n.techStack.join(', ') : '—'}`, '');
  if (components.length) {
    out.push(...componentTable(components), '');
  } else {
    out.push('_아직 컴포넌트가 없습니다._', '');
  }
  if (relations.length) out.push(...relationTable(relations), '');

  // ④ Logical 구성도 (선택)
  if (on.logicalDiagram) {
    out.push('## 구성도 (Logical)', '');
    if (n.components.some((c) => c.inLogical)) out.push('```mermaid', toMermaidFlowchart(n).trimEnd(), '```', '');
    else out.push('_Logical View에 그려진 컴포넌트가 없습니다._', '');
  }

  // ④-1 내부 구성 (있을 때만) — 주인별 표와 구성도
  if (n.details) {
    out.push('## 내부 구성', '');
    for (const d of n.details) {
      const own = n.components.filter((c) => c.ownerRef === d.ownerRef);
      const refs = new Set(own.map((c) => c.ref));
      const rels = n.relations.filter((r) => refs.has(r.from) || refs.has(r.to));
      out.push(`### ${String(d.title).replace(/\r?\n/g, ' ')}`, '');
      if (own.length) out.push(...componentTable(own), '');
      else out.push('_아직 그린 컴포넌트가 없습니다._', '');
      if (rels.length) out.push(...relationTable(rels), '');
      if (on.logicalDiagram && d.components.some((c) => c.inLogical)) out.push('```mermaid', toMermaidFlowchart(d).trimEnd(), '```', '');
    }
  }

  // ⑤ 배포 구성 (Sprint 7, 선택) — 배치안별 구성도·구현 대상
  if (on.deployment) out.push(...deploymentSectionLines(model));

  // ⑥ API·외부 연동 (Sprint 8, 선택 — sections.apiFlows로 고른 흐름만)
  if (on.apiFlows?.length) out.push(...apiFlowLines(model, on.apiFlows, n));

  // ⑦ 설계 근거 — NFR 목표·측정 방법 (+ Sprint 8 측정 기준: Draft 기준이고 하나라도 있을 때만)
  if (on.nfr) {
    out.push('## 비기능 요구사항 (NFR)', '');
    if (n.requirements.nfr.length) {
      const withMeasure = n.requirements.nfr.some((r) => r.measurement);
      out.push(`| 코드 | 제목 | 분류 | 목표 | 측정 방법 |${withMeasure ? ' 측정 기준 |' : ''}`, `|---|---|---|---|---|${withMeasure ? '---|' : ''}`);
      for (const r of n.requirements.nfr) {
        out.push(`| ${cell(r.code)} | ${cell(r.title)} | ${cell(CATEGORY_LABEL[r.category] ?? r.category)} | ${cell(r.target)} | ${cell(r.metric)} |${withMeasure ? ` ${cell(measureText(r.measurement, model))} |` : ''}`);
      }
      out.push('');
    } else {
      out.push('_등록된 NFR이 없습니다._', '');
    }
  }

  // ⑦-1 설계 결정 (선택)
  if (on.decisions) out.push(...decisionLines(decisions, model, b));

  // ⑥ 배포 전략 (Sprint 7, 선택, DEP-03)
  if (on.deployStrategy) out.push(...strategySectionLines(model));

  return {
    body: `${out.join('\n').trimEnd()}\n`,
    filename: `README_${slugify(project.name)}_${basisFileTag(b)}.md`,
    sections: on,
  };
}

const DECISION_STATUS = { proposed: '제안', accepted: '채택', superseded: '대체됨' };
const EFFORT_LABEL = { low: '낮음', medium: '보통', high: '높음' };
// 직접 적은 글의 제목이 문서 구조를 깨지 않게 가장 낮은 단계로 내린다
const prose = (text) => text.replace(/^#{1,6} /gm, '###### ');
const listCell = (text) => cell(String(text ?? '').split('\n').map((line) => line.trim()).filter(Boolean).join(' / '));

/** 결정 기록: 상태, 배경, 대안 비교표, 결정, 결과. 대체된 결정은 한 줄로만 남긴다 */
function decisionLines(decisions, model, basis) {
  const out = ['## 설계 결정 (ADR)', ''];
  if (!decisions.length) return [...out, '_기록한 결정이 없습니다._', ''];
  if (basis.source === 'version') out.push('> 결정 기록은 버전에 묶이지 않습니다. 내보낸 시점의 내용입니다.', '');
  const sorted = [...decisions].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const codeOf = new Map(sorted.map((d) => [d.id, d.code]));
  const replacedBy = new Map(sorted.filter((d) => d.supersedesId && d.status !== 'proposed').map((d) => [d.supersedesId, d.code]));
  for (const d of sorted) {
    out.push(`### ${d.code} ${d.title.replace(/\r?\n/g, ' ')}`, '');
    if (d.status === 'superseded') { out.push(`- 상태: 대체됨${replacedBy.has(d.id) ? ` (${replacedBy.get(d.id)})` : ''}`, ''); continue; }
    out.push(`- 상태: ${DECISION_STATUS[d.status]}${d.decidedAt ? ` (${String(d.decidedAt).slice(0, 10)})` : ''}`);
    if (codeOf.has(d.supersedesId)) out.push(`- 대체${d.status === 'proposed' ? '할' : '한'} 결정: ${codeOf.get(d.supersedesId)}`);
    const linked = linkedComponents(model, d.id);
    if (linked.length) out.push(`- 관련 컴포넌트: ${linked.map((c) => c.name).join(', ')}`);
    out.push('');
    if (d.context) out.push('**배경**', '', prose(d.context), '');
    if (d.options.length) {
      const row = (label, value) => { if (d.options.some((o) => value(o))) out.push(`| ${cell(label)} | ${d.options.map((o) => listCell(value(o))).join(' | ')} |`); };
      out.push('**대안**', '', `| 항목 | ${d.options.map((o) => `${cell(o.name)}${o.chosen ? ' (선택)' : ''}`).join(' | ')} |`, `|---|${'---|'.repeat(d.options.length)}`);
      for (const label of new Set(d.options.flatMap((o) => o.facts.map((f) => f.label)))) row(label, (o) => o.facts.find((f) => f.label === label)?.value);
      row('전환 난이도', (o) => EFFORT_LABEL[o.effort]);
      row('운영비', (o) => o.cost);
      row('장점', (o) => o.pros);
      row('단점', (o) => o.cons);
      out.push('');
    }
    if (d.decision) out.push('**결정**', '', prose(d.decision), '');
    if (d.consequences) out.push('**결과**', '', prose(d.consequences), '');
  }
  return out;
}

function measureText(m, model) {
  if (!m) return null;
  const flow = m.flowId ? model?.flows?.[m.flowId]?.name ?? '(흐름 없음)' : null;
  return [flow ? `대상 ${flow}` : null, m.endpoint, m.environment, m.load, m.method].filter(Boolean).join(' · ');
}

/** Sprint 8: ⑥ API·외부 연동 — 흐름마다 요약 + sequenceDiagram(참여는 P1… + 이름, 내부 id 없음) */
function apiFlowLines(model, ids, n) {
  const out = ['## API·외부 연동 (API Flow)', ''];
  const codeOf = new Map((n.requirements.nfr.concat(n.requirements.fr)).map((r) => [r.code, r.code]));
  const reqCode = (id) => n.index?.requirementCodeById?.get(String(id).toLowerCase());
  for (const id of ids) {
    const flow = model?.flows?.[id];
    if (!flow) continue;
    const nameFor = (cid) => model.components?.[cid]?.name ?? '(삭제된 컴포넌트)';
    const reqCodes = (flow.requirementIds ?? []).map((rid) => reqCode(rid)).filter((c) => c && codeOf.has(c));
    out.push(`### ${String(flow.name).replace(/\r?\n/g, ' ')}`, '');
    out.push(...flowSummaryLines(flow, { nameFor, reqCodes }), '');
    const { source, unknown } = flowSequence(flow, model, { idFor: (_cid, i) => `P${i + 1}` });
    if (unknown) out.push(`> ⚠ 본문에 참여 목록 밖 식별자 ${unknown}개가 있어 "(알 수 없는 참여자)"로 표시했습니다.`, '');
    out.push('```mermaid', source, '```', '');
  }
  return out;
}

/** 생성 시각 꼬리말. 출력 해시(contentHash)에는 포함하지 않는다 */
function readmeFooter(date = new Date()) {
  return `\n---\n_AA Workbench에서 생성 · ${date.toISOString()}_\n`;
}

module.exports = { buildReadme, readmeFooter, normalizeSections, slugify, DEFAULT_SECTIONS };
