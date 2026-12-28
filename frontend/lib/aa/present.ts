// 발표 모드: 넘겨 볼 장의 순서와, 누른 상자의 이웃. 저장하지 않는다.
import type { ArchitectureModel, View, ViewKind } from './architecture-types';
import { isDetailView, ROOT_VIEW, viewTitle } from './detail-views.ts';
import { viewLabel } from './quick-find.ts';

export type PresentPage = { key: string; kind: 'view' | 'flow'; id: string; /** 목록에 쓰는 이름 */ label: string; title: string };

/** Logical → 내부 구성 → 배치안 → AWS → K8s → API Flow. 빈 화면은 뺀다 */
export function presentPages(model: ArchitectureModel, { infra = true }: { infra?: boolean } = {}): PresentPage[] {
  const kinds: ViewKind[] = ['deployment', ...(infra ? ['aws', 'kubernetes'] as ViewKind[] : [])];
  const views = [
    ...model.views.filter((v) => v.id === ROOT_VIEW), ...model.views.filter(isDetailView),
    ...kinds.flatMap((kind) => model.views.filter((v) => v.kind === kind)),
  ].filter((v) => v.nodes.length);
  return [
    ...views.map((v): PresentPage => ({ key: v.id, kind: 'view', id: v.id, label: viewLabel(model, v), title: v.id === ROOT_VIEW ? 'Logical' : viewTitle(model, v) })),
    ...Object.values(model.flows ?? {}).map((f): PresentPage => ({ key: f.id, kind: 'flow', id: f.id, label: `API Flow · ${f.name}`, title: f.name })),
  ];
}

/** 누른 상자(안에 든 것 포함)와 선 하나로 이어진 이웃. 나머지는 흐리게 보인다 */
export function neighbours(model: ArchitectureModel, view: View, nodeId: string): { componentIds: Set<string>; relationIds: Set<string> } | null {
  const inside = new Set([nodeId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of view.nodes) if (n.parentId && inside.has(n.parentId) && !inside.has(n.id)) { inside.add(n.id); grew = true; }
  }
  const own = new Set(view.nodes.flatMap((n) => (inside.has(n.id) && n.componentId ? [n.componentId] : [])));
  if (!own.size) return null;
  const componentIds = new Set(own), relationIds = new Set<string>();
  for (const e of view.edges) {
    const r = model.relations[e.relationId];
    if (!r || (!own.has(r.from) && !own.has(r.to))) continue;
    relationIds.add(r.id); componentIds.add(r.from); componentIds.add(r.to);
  }
  // 이웃을 담은 상자도 함께 진하게
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  for (const n of view.nodes) {
    if (!n.componentId || !componentIds.has(n.componentId)) continue;
    const seen = new Set<string>();
    for (let p = n.parentId ? byId.get(n.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) { seen.add(p.id); if (p.componentId) componentIds.add(p.componentId); }
  }
  return { componentIds, relationIds };
}
