// 자료 분석 결과 → 확인 화면의 편집 상태 → 등록 요청 (순수 함수). React·네트워크 import 없음.
import type { ArchitectureModel, Protocol, RequirementCategory, RequirementKind, RequirementPriority } from './architecture-types';
import { AI_SUGGESTED_TAG } from './ai-suggestion.ts';
import { componentSize, labelSize } from './diagram-geometry.ts';
import { relationText } from './graph-mapper.ts';
import { layoutImport } from './import-layout.ts';
import type { Evidence, IntakeRegistration, IntakeResult, RequirementArea } from './intake-types';

/** 확인 화면에서 고치는 요구사항. 근거는 고칠 수 없으므로 분석 결과에서 key로 찾는다 */
export interface ReviewRequirement {
  key: string;            // R1… = 찾은 항목, N1… = 직접 더한 항목
  on: boolean;
  kind: RequirementKind;
  category: RequirementCategory | '';
  priority: RequirementPriority;
  area: RequirementArea;
  title: string;
  description: string;
  target: string;
}
export interface ReviewNote { key: string; on: boolean; kind: 'question' | 'decision'; title: string; body: string }
export interface Review {
  name: string;
  readmeMd: string;
  requirements: ReviewRequirement[];
  notes: ReviewNote[];
  withDiagram: boolean;
  /** 구성도에서 뺀 컴포넌트 (C1…) */
  excluded: string[];
}

const LIMIT = { name: 120, title: 120, description: 5000, target: 500 };
const quoteList = (quotes: string[]) => quotes.filter((q) => q.trim()).map((q) => `> ${q.trim().replace(/\s*\n\s*/g, ' ')}`).join('\n>\n');
const noteBody = (detail: string, quotes: string[]) => [detail.trim(), quoteList(quotes)].filter(Boolean).join('\n\n');

/** 처음 상태: 모두 선택, 원문에서 근거를 못 찾은 항목만 해제 */
export function initialReview(result: IntakeResult, readmeMd: string | null): Review {
  const { overview, requirements, questions, decisions } = result.extract;
  return {
    name: overview.projectName.trim().slice(0, LIMIT.name),
    readmeMd: readmeMd ?? '',
    requirements: requirements.map((r) => ({
      key: r.key, on: Boolean(r.evidence), kind: r.kind, category: r.category, priority: r.priority, area: r.area,
      title: r.title, description: r.description, target: r.target,
    })),
    notes: [
      ...questions.map((q) => ({ key: q.key, on: true, kind: 'question' as const, title: q.title, body: noteBody(q.detail, q.quotes) })),
      ...decisions.map((d) => ({ key: d.key, on: Boolean(d.evidence), kind: 'decision' as const, title: d.title, body: noteBody(d.detail, [d.quote]) })),
    ],
    withDiagram: true,
    excluded: [],
  };
}

/** 직접 더하는 요구사항. 빠진 번호에서 더하면 그 번호와 원문 줄을 채운다 */
export function newRequirement(existing: ReviewRequirement[], preset: Partial<ReviewRequirement> = {}): ReviewRequirement {
  const last = Math.max(0, ...existing.filter((r) => r.key.startsWith('N')).map((r) => Number(r.key.slice(1))));
  return { on: true, kind: 'fr', category: '', priority: 'must', area: 'design', title: '', description: '', target: '', ...preset, key: `N${last + 1}` };
}

/** 원문에서 그 번호가 처음 나온 줄 (표 기호는 뺀다) */
export function lineWith(text: string, id: string): string {
  const line = text.split('\n').find((l) => l.includes(id)) ?? '';
  return cleanSource(line).replaceAll('|', ' ').replace(/\s+/g, ' ').trim();
}

export const cleanSource = (text: string) => text.replace(/<br\s*\/?>/gi, ' ');

/** 근거 앞뒤 원문. 문장 중간에서 끊기지 않게 줄 경계까지 넓히되 span을 넘지 않는다 */
export function excerpt(text: string, evidence: Evidence, span = 300) {
  if (!evidence) return null;
  const { start, end } = evidence;
  const from = Math.max(0, start - span), to = Math.min(text.length, end + span);
  const head = text.slice(from, start), tail = text.slice(end, to);
  const headCut = from > 0 && head.includes('\n') ? head.slice(head.indexOf('\n') + 1) : head;
  const tailCut = to < text.length && tail.includes('\n') ? tail.slice(0, tail.lastIndexOf('\n')) : tail;
  return { before: cleanSource(headCut), hit: cleanSource(text.slice(start, end)), after: cleanSource(tailCut) };
}

const PROTOCOLS: Protocol[] = ['HTTP', 'HTTPS', 'gRPC', 'TCP', 'AMQP', 'Kafka', 'JDBC', 'RESP', 'SFTP', '파일', '전문', 'Other'];
/** Studio에서 고를 수 있는 이름으로 맞춘다. 목록에 없으면 Other로 두고 원래 이름은 설명에 남긴다 */
function relationFields(label: string, protocol: string): { label?: string; protocol?: Protocol } {
  const known = PROTOCOLS.find((p) => p.toLowerCase() === protocol.trim().toLowerCase());
  const text = protocol.trim() && !known ? [label, `(${protocol.trim()})`].filter(Boolean).join(' ') : label;
  return { ...(text ? { label: text.slice(0, 120) } : {}), ...(protocol.trim() ? { protocol: known ?? 'Other' } : {}) };
}

/** 구성도 초안. 등록하지 않는 요구사항과의 연결은 뺀다. 컴포넌트가 없으면 null */
export function buildModel(result: IntakeResult, review: Pick<Review, 'requirements' | 'excluded' | 'withDiagram'>): ArchitectureModel | null {
  const compose = result.compose;
  if (!compose || !review.withDiagram) return null;
  const off = new Set(review.excluded);
  const kept = new Set(review.requirements.filter((r) => r.on).map((r) => r.key));
  const components = compose.components.filter((c) => !off.has(c.key));
  if (!components.length) return null;

  const id = (prefix: string, key: string) => `${prefix}_${key.toLowerCase().padStart(10, '0')}`;
  const alive = new Set(components.map((c) => c.key));
  const relations = compose.relations.filter((r) => alive.has(r.from) && alive.has(r.to));
  const { nodes } = layoutImport({
    direction: 'LR', groups: [],
    nodes: components.map((c) => ({ id: c.key, size: componentSize(c.name, c.technology || c.type, c.basis === 'inferred' ? 1 : 0) })),
    edges: relations.map((r) => {
      const text = relationText({ ...relationFields(r.label, r.protocol), mode: r.mode });
      return { from: r.from, to: r.to, ...(text ? { labelBox: labelSize(text) } : {}) };
    }),
  }, []);

  return {
    schemaVersion: 1,
    flows: {},
    components: Object.fromEntries(components.map((c) => [id('cmp', c.key), {
      id: id('cmp', c.key), type: c.type, layer: 'logical', name: c.name, ...(c.technology ? { technology: c.technology } : {}),
      properties: {}, requirementIds: c.requirementKeys.filter((k) => kept.has(k)), decisionIds: [],
      ...(c.basis === 'inferred' ? { tags: [AI_SUGGESTED_TAG] } : {}),
    }])),
    relations: Object.fromEntries(relations.map((r, i) => [id('rel', `r${i + 1}`), {
      id: id('rel', `r${i + 1}`), type: 'calls', from: id('cmp', r.from), to: id('cmp', r.to), mode: r.mode, requirementIds: [],
      ...relationFields(r.label, r.protocol),
    }])),
    views: [{
      id: 'view_logical', kind: 'logical', name: 'Logical',
      nodes: components.map((c) => ({ id: id('nd', c.key), kind: 'component', componentId: id('cmp', c.key), position: { x: nodes[c.key].x, y: nodes[c.key].y } })),
      edges: relations.map((_, i) => ({ id: id('ed', `r${i + 1}`), relationId: id('rel', `r${i + 1}`) })),
    }],
  };
}

export type ReviewTab = 'requirements' | 'diagram' | 'notes' | 'overview';
/** 등록 전에 고쳐야 할 것. 없으면 null */
export function reviewProblem(review: Review): { message: string; tab?: ReviewTab; key?: string } | null {
  if (!review.name.trim()) return { message: '프로젝트 이름을 적어 주세요.' };
  const r = review.requirements.find((x) => x.on && !x.title.trim());
  if (r) return { message: '제목이 빈 요구사항이 있습니다.', tab: 'requirements', key: r.key };
  const n = review.notes.find((x) => x.on && !x.title.trim());
  if (n) return { message: '제목이 빈 질문·결정이 있습니다.', tab: 'notes', key: n.key };
  if (!review.requirements.some((x) => x.on) && !review.notes.some((x) => x.on)) return { message: '등록할 항목을 하나 이상 골라 주세요.' };
  return null;
}

export function buildRegistration(result: IntakeResult, review: Review): IntakeRegistration {
  return {
    name: review.name.trim(),
    readmeMd: review.readmeMd,
    requirements: review.requirements.filter((r) => r.on).map((r) => ({
      key: r.key, kind: r.kind, category: r.category || null, priority: r.priority, area: r.area,
      title: r.title.trim().slice(0, LIMIT.title),
      description: r.description.trim().slice(0, LIMIT.description) || null,
      target: r.target.trim().slice(0, LIMIT.target) || null,
    })),
    notes: review.notes.filter((n) => n.on).map((n) => ({ kind: n.kind, title: n.title.trim().slice(0, LIMIT.title), bodyMd: n.body })),
    model: buildModel(result, review),
  };
}
