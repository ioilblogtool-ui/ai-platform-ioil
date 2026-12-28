// 참조 아키텍처 패턴을 모델에 넣는 순수 함수. React·네트워크 import 없음.
// 패턴 조각의 ID는 모두 새로 만들고, 있던 노드의 자리는 옮기지 않는다.
import type { ArchitectureModel, ArchitecturePattern, Component, Requirement, TypeRegistry, View } from './architecture-types';
import { sizeOf } from './auto-layout.ts';
import { canHaveDetail, innerOwners } from './detail-views.ts';
import { addDetailView, cloneModel, MAX_DEPLOYMENT_VIEWS, nameKey, relationKey, VARIANT_MAX, type ImportSummary, type NewId } from './model-ops.ts';

export const PATTERN_GAP = 96;
const NOTE_GAP = 48;
const VIEW_LIMITS: Partial<Record<View['kind'], { max: number; label: string; prefix: string }>> = {
  deployment: { max: MAX_DEPLOYMENT_VIEWS, label: 'Deployment 배치안', prefix: 'view_dep_' },
  aws: { max: 3, label: 'AWS 배치안', prefix: 'view_aws_' },
  kubernetes: { max: 5, label: 'K8s View', prefix: 'view_k8s_' },
};

export type PatternChoice = {
  /** 넣을 패턴 View. 첫 View는 항상 들어간다 */
  viewIds: string[];
  /** 첫 View를 넣을 기존 AWS 배치안. null이면 새 배치안을 만든다 (Logical 패턴은 ownerId를 본다) */
  targetViewId: string | null;
  /** Logical 패턴을 넣을 내부 구성의 주인. 내부 구성이 없으면 만든다. 없으면 최상위 Logical */
  ownerId?: string | null;
  /** 이미 있는 컴포넌트를 그대로 쓸 조각의 컴포넌트 ID (AI 제안이 이웃을 가리킬 때) */
  bound?: ReadonlySet<string>;
  /** 이름과 종류가 같은 기존 Logical 컴포넌트에 이어 붙인다 */
  reuse: boolean;
  /** 점검 항목 메모를 함께 넣는다 */
  note: boolean;
  /** 패턴의 NFR 후보 key → 등록된 요구사항 ID */
  requirementIds: Record<string, string>;
};
/** 넣을 수 있는 조각. 패턴이 아닌 것(AI 제안)도 이 모양이면 넣는다 */
export type PatternPart = Pick<ArchitecturePattern, 'name' | 'version' | 'minRegistryVersion' | 'viewType' | 'requirements' | 'checklist' | 'modelFragment' | 'innerOf'>;
export type PatternResult = { model: ArchitectureModel; summary: ImportSummary; viewId: string; nodeIds: string[] };

/** 패턴 컴포넌트 ID → 이어 붙일 기존 컴포넌트. 같은 이름이 여럿이면 어느 것인지 알 수 없어 새로 만든다 */
export function reusableComponents(model: ArchitectureModel, pattern: PatternPart, ownerId: string | null = null): Map<string, Component> {
  const found = new Map<string, Component>();
  if (pattern.viewType !== 'logical') return found;
  const inner = innerOwners(model);   // 다른 컴포넌트의 안쪽 것과 주인 자신은 이 View에 놓을 수 없다
  const existing = Object.values(model.components).filter((c) => c.layer === 'logical' && c.id !== ownerId && (!inner.has(c.id) || inner.get(c.id) === ownerId));
  for (const c of Object.values(pattern.modelFragment.components)) {
    const same = existing.filter((e) => nameKey(e.name) === nameKey(c.name));
    if (same.length === 1 && same[0].type === c.type) found.set(c.id, same[0]);
  }
  return found;
}

/** 내부 구성을 둘 수 있는 컴포넌트. 패턴에 어울리는 타입을 앞에 둔다 */
export function detailTargets(model: ArchitectureModel, innerOf: string[] = []): { id: string; name: string; fits: boolean }[] {
  return Object.values(model.components)
    .filter((c) => c.type !== 'external' && canHaveDetail(model, c.id))
    .map((c) => ({ id: c.id, name: c.name, fits: innerOf.includes(c.type) }))
    .sort((a, b) => Number(b.fits) - Number(a.fits) || a.name.localeCompare(b.name, 'ko'));
}

/** 이 종류의 View를 더 만들 수 없으면 이유 */
export function viewLimitError(model: ArchitectureModel, kind: View['kind'], adding = 1): string | null {
  const limit = VIEW_LIMITS[kind];
  if (!limit || model.views.filter((v) => v.kind === kind).length + adding <= limit.max) return null;
  return `${limit.label}은 최대 ${limit.max}개입니다.`;
}

/** 이미 있는 이름이면 뒤에 번호를 붙인다 */
export function freeVariant(model: ArchitectureModel, kind: View['kind'], name: string) {
  const used = new Set(model.views.filter((v) => v.kind === kind).map((v) => (v.variant ?? '').trim()));
  for (let i = 1; ; i++) {
    const next = i === 1 ? name : `${name.slice(0, VARIANT_MAX - 4)} ${i}`;
    if (!used.has(next)) return next;
  }
}

export const checklistText = (pattern: PatternPart) =>
  `${pattern.name} 패턴 v${pattern.version}\n점검 항목\n${pattern.checklist.map((item) => `- ${item}`).join('\n')}`;

/** 등록할 NFR 후보와 제목이 같은 사용 중인 NFR. 있으면 새로 만들지 않고 그것에 연결한다 */
export const sameRequirement = (requirements: Requirement[], title: string) =>
  requirements.find((r) => r.kind === 'nfr' && r.status === 'active' && nameKey(r.title) === nameKey(title));

export function insertPattern(
  model: ArchitectureModel, pattern: PatternPart, choice: PatternChoice, registry: TypeRegistry | null, newId: NewId,
): PatternResult | { error: string } {
  if (!registry || registry.version < pattern.minRegistryVersion) return { error: '화면의 타입 정보가 오래되었습니다. 새로고침한 뒤 다시 넣어 주세요.' };
  const [main, ...others] = pattern.modelFragment.views;
  const sources = [main, ...others.filter((v) => choice.viewIds.includes(v.id))];
  const ownerId = pattern.viewType === 'logical' ? choice.ownerId ?? null : null;
  if (pattern.innerOf && !ownerId) return { error: '이 패턴은 컴포넌트의 내부 구성에 넣습니다. 넣을 곳을 고르세요.' };
  const detail = ownerId ? addDetailView(model, ownerId, newId) : null;
  if (detail && !detail.viewId) return { error: '고른 컴포넌트에는 내부 구성을 만들 수 없습니다.' };
  const next = cloneModel(detail?.model ?? model);

  // 넣을 View를 먼저 정한다. 하나라도 만들 수 없으면 아무것도 넣지 않는다
  const targets: { source: View; target: View }[] = [];
  for (const source of sources) {
    const existing = source !== main ? undefined
      : pattern.viewType === 'logical' ? next.views.find((v) => v.id === (detail?.viewId ?? 'view_logical'))
        : choice.targetViewId ? next.views.find((v) => v.id === choice.targetViewId && v.kind === pattern.viewType) : undefined;
    if (existing) { targets.push({ source, target: existing }); continue; }
    if (source === main && (pattern.viewType === 'logical' || choice.targetViewId)) return { error: '넣을 View를 찾을 수 없습니다.' };
    const error = viewLimitError(next, source.kind);
    if (error) return { error };
    const target: View = {
      id: newId('view').replace(/^view_/, VIEW_LIMITS[source.kind]?.prefix ?? 'view_'), kind: source.kind, name: source.name,
      variant: freeVariant(next, source.kind, source.variant ?? pattern.name), nodes: [], edges: [],
      ...(source.strategyMd ? { strategyMd: source.strategyMd } : {}),
    };
    next.views.push(target);
    targets.push({ source, target });
  }

  const summary: ImportSummary = { newComponents: 0, reused: 0, newNodes: 0, newRelations: 0, skippedRelations: 0, newGroups: 0, pattern: pattern.name };
  const reusable = choice.reuse ? reusableComponents(model, pattern, ownerId) : new Map<string, Component>();
  const linked = (id: string) => pattern.requirements.filter((r) => r.appliesTo.includes(id) && choice.requirementIds[r.key]).map((r) => choice.requirementIds[r.key]);

  const componentOf = new Map<string, string>();
  // 이미 그려져 있어 노드가 없는 것도 관계의 끝이 될 수 있다
  for (const id of new Set([...sources.flatMap((v) => v.nodes.flatMap((n) => n.componentId ?? [])), ...(choice.bound ?? [])])) {
    const reused = choice.bound?.has(id) ? next.components[id] : reusable.get(id);
    if (choice.bound?.has(id) && !reused) return { error: '그사이 설계가 바뀌어 이어 붙일 컴포넌트가 없습니다. 닫고 다시 시도하세요.' };
    const component = reused ? next.components[reused.id] : { ...structuredClone(pattern.modelFragment.components[id]), id: newId('cmp') };
    component.requirementIds = [...new Set([...(component.requirementIds ?? []), ...linked(id)])];
    next.components[component.id] = component;
    componentOf.set(id, component.id);
    if (reused) summary.reused++; else summary.newComponents++;
  }

  const relationOf = new Map(Object.values(next.relations).map((r) => [relationKey(r), r.id]));
  let nodeIds: string[] = [];
  for (const { source, target } of targets) {
    if (source.clusterRef) target.clusterRef = componentOf.get(source.clusterRef);
    const placed = new Set(target.nodes.map((n) => n.componentId));
    const wanted = source.nodes.filter((n) => !n.componentId || !placed.has(componentOf.get(n.componentId)));
    // 안에 넣을 것이 없는 묶음은 만들지 않는다
    const nodes = wanted.filter((n) => n.kind !== 'group' || wanted.some((c) => c.parentId === n.id));
    const note = source === main && choice.note;
    const roots = nodes.filter((n) => !n.parentId);
    const minX = Math.min(...roots.map((n) => n.position.x)), minY = Math.min(...roots.map((n) => n.position.y));
    const old = target.nodes.filter((n) => !n.parentId);
    const start = old.length ? {
      x: Math.ceil(Math.max(...old.map((n) => n.position.x + sizeOf(next, n, registry).width)) + PATTERN_GAP),
      y: Math.round(Math.min(...old.map((n) => n.position.y))),
    } : { x: 0, y: 0 };

    const nodeOf = new Map(nodes.map((n) => [n.id, newId('nd')]));
    const added = nodes.map((n) => {
      const { componentId, parentId, ...rest } = structuredClone(n);
      return {
        ...rest, id: nodeOf.get(n.id)!,
        ...(componentId ? { componentId: componentOf.get(componentId)! } : {}), ...(parentId ? { parentId: nodeOf.get(parentId)! } : {}),
        position: parentId ? n.position : { x: start.x + n.position.x - minX, y: start.y + n.position.y - minY },
      };
    });
    target.nodes.push(...added);
    if (note) {
      const right = roots.length ? Math.max(...added.filter((n) => !n.parentId).map((n) => n.position.x + sizeOf(next, n, registry).width)) + NOTE_GAP : start.x;
      const item = { id: newId('nd'), kind: 'note' as const, position: { x: Math.ceil(right), y: start.y }, text: checklistText(pattern) };
      target.nodes.push(item);
      added.push(item);
    }
    summary.newNodes += added.filter((n) => n.kind === 'component').length;
    summary.newGroups += added.filter((n) => n.kind === 'group').length;
    if (source === main) nodeIds = added.filter((n) => !n.parentId).map((n) => n.id);

    const drawn = new Set(target.edges.map((e) => e.relationId));
    for (const edge of source.edges) {
      const base = pattern.modelFragment.relations[edge.relationId];
      const relation = { ...structuredClone(base), id: '', from: componentOf.get(base.from)!, to: componentOf.get(base.to)!, requirementIds: linked(base.id) };
      let id = relationOf.get(relationKey(relation));
      if (id) summary.skippedRelations++;
      else {
        id = newId('rel');
        next.relations[id] = { ...relation, id };
        relationOf.set(relationKey(relation), id);
        summary.newRelations++;
      }
      if (!drawn.has(id)) { target.edges.push({ id: newId('ed'), relationId: id }); drawn.add(id); }
    }
  }
  return { model: next, summary, viewId: targets[0].target.id, nodeIds };
}
