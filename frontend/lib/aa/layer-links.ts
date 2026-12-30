// 레이어 연결: Logical 컴포넌트 하나가 Deployment·AWS·K8s·API Flow의 어디에 있는지 계산한다.
// 저장하는 값은 없다. realizes, clusterRef(EKS → K8s View), 흐름의 참여 컴포넌트에서 읽기만 한다.
import type { ArchitectureModel, View, ViewStage } from './architecture-types';
import { innerOwners, viewTitle } from './detail-views.ts';
import { eksPlacements, isOpsDesignView, realizesTargets, runLocations, type RunLocation } from './model-ops.ts';

export type RunLayer = 'deployment' | 'aws' | 'kubernetes';
const isRunLayer = (kind: string): kind is RunLayer => kind === 'deployment' || kind === 'aws' || kind === 'kubernetes';
const findView = (model: ArchitectureModel, viewId: string) => model.views.find((v) => v.id === viewId);

/** 우리가 만들지 않는 시스템은 실행 위치를 따지지 않는다 */
export const needsRunLocation = (component: { layer: string; type: string }) => component.layer === 'logical' && component.type !== 'external';

/** 고른 노드가 가리키는 Logical 컴포넌트: Logical이면 자신(내부 구성 안이면 그 주인), 구현체면 구현 대상 */
export function linkedLogicalIds(model: ArchitectureModel, viewId: string, nodeIds: string[]): string[] {
  const picked = new Set(nodeIds);
  const inner = innerOwners(model);
  const out = new Set<string>();
  for (const node of findView(model, viewId)?.nodes ?? []) {
    const component = picked.has(node.id) && node.componentId ? model.components[node.componentId] : undefined;
    if (!component) continue;
    if (component.layer === 'logical') out.add(inner.get(component.id) ?? component.id);
    else for (const id of realizesTargets(model, component.id)) out.add(inner.get(id) ?? id);
  }
  return [...out];
}

/** View에서 이 Logical 컴포넌트들의 짝이 되는 노드. AWS에서는 K8s에서 도는 것의 EKS도 짝이다 */
export function counterpartNodes(model: ArchitectureModel, viewId: string, logicalIds: string[]): string[] {
  const view = findView(model, viewId);
  if (!view || !logicalIds.length) return [];
  const targets = new Set(logicalIds);
  if (view.kind === 'logical') return view.nodes.filter((n) => n.componentId && targets.has(n.componentId)).map((n) => n.id);
  const out = new Set(logicalIds.flatMap((id) => layerSpots(model, id)).filter((spot) => spot.viewId === viewId).map((spot) => spot.nodeId));
  // 구현체가 없으면 이 View에 놓인 참조 노드
  if (!out.size) for (const n of view.nodes) if (n.componentId && targets.has(n.componentId)) out.add(n.id);
  return [...out];
}

export type LayerSpot = { layer: RunLayer; viewId: string; nodeId: string; label: string };

const describe = (r: RunLocation) => `${r.container ? `${r.container} / ` : ''}${r.implementer}${r.instances ? ` ×${r.instances}` : ''}`;

/** 레이어별 실행 위치. K8s View가 EKS에 연결되어 있으면 그 EKS를 AWS 위치로 함께 준다 */
export function layerSpots(model: ArchitectureModel, logicalId: string): LayerSpot[] {
  const clusters = new Map(eksPlacements(model).map((p) => [p.componentId, p]));
  const out: LayerSpot[] = [];
  const seenClusters = new Set<string>();
  for (const r of runLocations(model, logicalId)) {
    const view = findView(model, r.viewId);
    if (!view || !isRunLayer(view.kind)) continue;
    out.push({ layer: view.kind, viewId: view.id, nodeId: r.nodeId, label: `${viewTitle(model, view)} · ${describe(r)}` });
    const eks = view.clusterRef ? clusters.get(view.clusterRef) : undefined;
    if (eks && !seenClusters.has(eks.componentId)) {
      seenClusters.add(eks.componentId);
      out.push({ layer: 'aws', viewId: eks.viewId, nodeId: eks.nodeId, label: `${eks.variant} · ${eks.name}` });
    }
  }
  return out;
}

/** 이 컴포넌트나 그 내부 구성의 컴포넌트가 나오는 흐름 */
export function flowsWith(model: ArchitectureModel, logicalId: string) {
  const inner = innerOwners(model);
  return Object.values(model.flows ?? {}).filter((f) => f.participantIds.some((id) => id === logicalId || inner.get(id) === logicalId)).map((f) => ({ id: f.id, name: f.name }));
}

/** 실행 구성 한 벌: Deployment 배치안 하나, AWS 배치안 하나(+ 연결된 K8s View들), 또는 연결되지 않은 K8s View 하나 */
export type RunPlan = { key: string; label: string; viewIds: string[]; done: number; stage?: ViewStage };
export type CoverageRow = {
  id: string; name: string; external: boolean;
  /** plans와 같은 순서 */
  spots: { viewId: string; nodeId: string; label: string }[][];
  flows: { id: string; name: string }[];
};
export type LayerCoverage = { plans: RunPlan[]; rows: CoverageRow[]; total: number; placed: number };

export function layerCoverage(model: ArchitectureModel, layers: readonly RunLayer[] = ['deployment', 'aws', 'kubernetes']): LayerCoverage {
  const views = model.views.filter((v) => isRunLayer(v.kind) && layers.includes(v.kind));
  const eksHome = new Map(eksPlacements(model).map((p) => [p.componentId, p.viewId]));
  const homeOf = (v: View) => (v.kind === 'kubernetes' && v.clusterRef ? eksHome.get(v.clusterRef) : undefined);
  // 내부 구성의 컴포넌트는 주인과 함께 배포된다. 주인만 센다
  const inner = innerOwners(model);
  const logical = Object.values(model.components).filter((c) => c.layer === 'logical' && !inner.has(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const located = new Map(logical.map((c) => [c.id, runLocations(model, c.id)]));
  const used = new Set([...located.values()].flat().map((r) => r.viewId));

  const plans: RunPlan[] = views
    .filter((v) => !(homeOf(v) && layers.includes('aws')))
    // 운영 설계만 그린 배치안은 실행 구성이 아니다
    .filter((v) => used.has(v.id) || !isOpsDesignView(model, v))
    .map((v) => {
      const inside = v.kind === 'aws' ? views.filter((k) => homeOf(k) === v.id) : [];
      const kind = v.kind === 'deployment' ? 'Deployment' : v.kind === 'aws' ? (inside.length ? 'AWS + K8s' : 'AWS') : 'K8s';
      return { key: v.id, label: `${kind} · ${viewTitle(model, v)}`, viewIds: [v.id, ...inside.map((k) => k.id)], done: 0, ...(v.stage ? { stage: v.stage } : {}) };
    });

  const rows: CoverageRow[] = logical.map((c) => ({
    id: c.id, name: c.name, external: !needsRunLocation(c),
    spots: plans.map((p) => located.get(c.id)!.filter((r) => p.viewIds.includes(r.viewId)).map((r) => ({ viewId: r.viewId, nodeId: r.nodeId, label: describe(r) }))),
    flows: flowsWith(model, c.id),
  }));
  const own = rows.filter((r) => !r.external);
  plans.forEach((p, i) => { p.done = own.filter((r) => r.spots[i].length).length; });
  return { plans, rows, total: own.length, placed: own.filter((r) => r.spots.some((s) => s.length)).length };
}
