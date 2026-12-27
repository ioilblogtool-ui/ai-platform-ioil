// AI가 제안한 내부 구성을 넣을 조각으로 바꾼다. React·네트워크 import 없음.
// 고른 것만 조각에 담고, 넣기는 pattern-ops의 insertPattern이 한다 (ID 생성·자리·되돌리기가 패턴과 같다).
import { AI_SUGGESTED_TAG } from './ai-suggestion.ts';
import type { ArchitectureModel, Component, DetailSuggestion, Relation, SuggestedRelation, TypeRegistry, ValidationIssue } from './architecture-types';
import { layoutView, type RunElk } from './auto-layout.ts';
import { designChecks, type CheckItem } from './design-check.ts';
import { detailViewOf } from './detail-views.ts';
import { insertPattern, type PatternPart, type PatternResult } from './pattern-ops.ts';
import type { NewId } from './model-ops.ts';

/** 켜기. 서버도 AA_ASSIST_ENABLED=true여야 한다 */
export const ASSIST_ENABLED = process.env.NEXT_PUBLIC_AA_ASSIST === 'true';

export type SuggestionPart = { part: PatternPart; bound: Set<string> };

/** 새 컴포넌트는 고른 것만, 있던 컴포넌트는 언제나 이을 수 있다 */
export const canLink = (r: SuggestedRelation, suggestion: DetailSuggestion, picked: ReadonlySet<string>) => {
  const made = new Set(suggestion.components.map((c) => c.key));
  return [r.from, r.to].every((id) => !made.has(id) || picked.has(id));
};

/** 고른 컴포넌트와 관계(제안에서의 순서)로 조각을 만든다. 자리는 layoutPart가 정한다 */
export function suggestionPart(model: ArchitectureModel, ownerId: string, suggestion: DetailSuggestion, picked: ReadonlySet<string>, pickedRelations: ReadonlySet<number>): SuggestionPart {
  const components: Record<string, Component> = {}, relations: Record<string, Relation> = {}, bound = new Set<string>();
  const idOf = new Map<string, string>();
  for (const c of suggestion.components) {
    if (!picked.has(c.key)) continue;
    const id = `cmp_${c.key}`;
    idOf.set(c.key, id);
    components[id] = {
      id, type: c.type, layer: 'logical', name: c.name, properties: {}, requirementIds: c.requirementIds, decisionIds: [], tags: [AI_SUGGESTED_TAG],
      ...(c.technology ? { technology: c.technology } : {}), ...(c.description ? { description: c.description } : {}),
    };
  }
  suggestion.relations.forEach((r, i) => {
    if (!pickedRelations.has(i) || !canLink(r, suggestion, picked)) return;
    const ends = [r.from, r.to].map((key) => {
      const made = idOf.get(key);
      if (made) return made;
      if (model.components[key]) { components[key] = model.components[key]; bound.add(key); }
      return key;
    });
    if (!ends.every((id) => components[id])) return;
    const id = `rel_${i}`;
    relations[id] = { id, type: 'calls', from: ends[0], to: ends[1], mode: r.mode, requirementIds: [], ...(r.label ? { label: r.label } : {}), ...(r.protocol ? { protocol: r.protocol } : {}) };
  });
  // 이미 내부 구성에 그려진 것은 그 자리에 두고 다시 그리지 않는다
  const placed = new Set((detailViewOf(model, ownerId)?.nodes ?? []).map((n) => n.componentId));
  return {
    bound,
    part: {
      name: 'AI 제안', version: 1, minRegistryVersion: 0, viewType: 'logical', requirements: [], checklist: [],
      modelFragment: {
        schemaVersion: model.schemaVersion, components, relations,
        views: [{
          id: 'view_logical', kind: 'logical', name: 'Logical',
          nodes: Object.keys(components).filter((id) => !placed.has(id)).map((id, i) => ({ id: `nd_${id}`, kind: 'component', componentId: id, position: { x: (i % 3) * 320, y: Math.floor(i / 3) * 140 } })),
          edges: Object.keys(relations).map((id) => ({ id: `ed_${id}`, relationId: id })),
        }],
      },
    },
  };
}

/** 자동 정렬한 자리로 바꾼다. 정렬에 실패하면 처음의 바둑판 자리를 쓴다 */
export async function layoutPart(part: PatternPart, registry: TypeRegistry | null, run: RunElk): Promise<PatternPart> {
  const model = part.modelFragment, [view] = model.views;
  if (!view.nodes.length) return part;
  const drawn = new Set(view.nodes.map((n) => n.componentId));
  const inside = view.edges.filter((e) => drawn.has(model.relations[e.relationId].from) && drawn.has(model.relations[e.relationId].to));
  try {
    const placed = await layoutView({ ...model, views: [{ ...view, edges: inside }] }, view.id, { direction: 'RIGHT', registry }, run);
    const nodes = view.nodes.map((n) => { const p = placed.get(n.id); return p ? { ...n, position: { x: p.x, y: p.y } } : n; });
    return { ...part, modelFragment: { ...model, views: [{ ...view, nodes }] } };
  } catch {
    return part;
  }
}

export function insertSuggestion(model: ArchitectureModel, ownerId: string, { part, bound }: SuggestionPart, registry: TypeRegistry | null, newId: NewId): PatternResult | { error: string } {
  if (!Object.keys(part.modelFragment.components).some((id) => !bound.has(id))) return { error: '넣을 컴포넌트를 하나 이상 고르세요.' };
  const result = insertPattern(model, part, { viewIds: [], targetViewId: null, ownerId, reuse: false, note: false, requirementIds: {}, bound }, registry, newId);
  if ('error' in result) return result;
  return { ...result, summary: { ...result.summary, pattern: undefined, suggestedFor: model.components[ownerId].name } };
}

/** 넣었을 때 설계 점검에 새로 걸리는 것. 위험을 앞에 둔다 */
export function newChecks(before: ArchitectureModel, after: ArchitectureModel, placementWarnings: ValidationIssue[] = []): CheckItem[] {
  const old = new Set(designChecks(before, { placementWarnings }).map((i) => i.id));
  return designChecks(after, { placementWarnings }).filter((i) => !old.has(i.id)).sort((a, b) => Number(b.level === 'risk') - Number(a.level === 'risk'));
}
