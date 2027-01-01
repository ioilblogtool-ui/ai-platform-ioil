// 도메인 모델 ↔ React Flow nodes/edges 변환 (02 §3.1)
// 진실의 원천은 도메인 모델이고, React Flow 상태는 표현 계층이다.
// 런타임 import 없음 (type만) — Node 테스트에서 바로 불러온다.
import type { Edge, MarkerType, Node } from '@xyflow/react';
import type { ArchitectureModel, Basis, Component, Relation, TypeRegistry, View, ViewNode } from './architecture-types';
import { DATA_CLASS_COLOR, type EdgeMark } from './boundary.ts';
import type { ImpactLevel } from './failure-impact';
import { innerOwners, isDetailView } from './detail-views.ts';
import { isAiSuggested } from './ai-suggestion.ts';
import { boxTotals } from './aws-capacity.ts';
import { BASIS_LABEL, unsure } from './basis.ts';
import { detailLines, nodeSize, type DetailLevel } from './detail-level.ts';
import { labelSize, placeLabels, textWidth, type LabelSpot, type Rect } from './diagram-geometry.ts';
import { cachedRoutes, pointOnPath, type Point } from './edge-routes.ts';
import { isOpsRelationType, OPS_RELATION_LABEL, relationLayer, type RelationLayer } from './ops-relations.ts';
import { containerKind } from '../../components/aa/studio/palette-meta.ts';
import { isPurpose, purposeReader, type LineKey } from './relation-purpose.ts';

export type ComponentNodeData = {
  componentId: string;
  name: string;
  type: string;
  technology?: string;
  /** AWS 자원의 사양 (규격 × 대수 등), 한 줄씩 */
  specs?: string[];
  /** 개요 수준: 기술·타입 줄을 숨긴다 */
  brief?: boolean;
  /** V11 경고 (Sprint 7): 배치안의 Process가 VM·Platform 밖에 있음 */
  warning?: string;
  /** Sprint 8 (VIEW-05): 이 컴포넌트가 놓인 View 수가 2 이상이면 그 수 (⧉ 표시) */
  sharedViews?: number;
  /** 내부 구성이 있는 컴포넌트: 그 안의 컴포넌트 수 */
  innerCount?: number;
  /** 내부 구성 안에 함께 보여 주는, 밖(최상위 Logical)의 컴포넌트 */
  outside?: boolean;
  /** 자료 분석에서 AI가 제안했고 아직 확인하지 않은 컴포넌트 */
  aiSuggested?: boolean;
  /** 사실로 확인하지 않은 컴포넌트 (추정·확인 필요만) */
  basis?: Basis;
  /** Sprint 8 (FLW-06): 흐름 강조 중 참여가 아닌 노드 */
  dimmed?: boolean;
  /** 장애 영향을 볼 때 이 노드가 받는 정도 */
  impact?: ImpactLevel;
};
/** 배치안의 컨테이너 컴포넌트(환경·구역·플랫폼·VM) — 크기를 가진 component 노드 (Sprint 7) */
export type ContainerNodeData = ComponentNodeData & { trust?: string; tier?: string; summary?: string };
export type GroupNodeData = { label: string };
export type NoteNodeData = { text: string };

export type AaComponentFlowNode = Node<ComponentNodeData, 'component'>;
export type AaGroupFlowNode = Node<GroupNodeData, 'group'>;
export type AaNoteFlowNode = Node<NoteNodeData, 'note'>;
export type AaContainerFlowNode = Node<ContainerNodeData, 'container'>;
export type AaFlowNode = AaComponentFlowNode | AaGroupFlowNode | AaNoteFlowNode | AaContainerFlowNode;

const TITLE_ROW = 28;   // 상자 제목줄 높이
/** 크기를 가진 노드 = 부모가 될 수 있는 노드 (group, 컨테이너 컴포넌트) */
const isBox = (n: ViewNode) => n.kind === 'group' || (n.kind === 'component' && n.width !== undefined && n.height !== undefined);

export type RelationEdgeData = {
  relationId: string; protocol?: string; label?: string; mode?: 'sync' | 'async';
  /** Sprint 8: 운영·보안 속성 전체(툴팁) + 경계·데이터 표시 */
  relation?: Relation;
  mark?: EdgeMark;
  /** Sprint 8 (FLW-06): 흐름 강조 중 강조 대상이 아닌 엣지 */
  dimmed?: boolean;
  /** Sprint 11 (OPS-02·06): 선 구분·레이어 토글 단위 */
  layer?: RelationLayer;
  /** 선 위에 쓰는 글자와, 상자·다른 글자를 피한 자리 */
  text?: string;
  spot?: LabelSpot;
  /** 직각선이 지나는 점 (절대 좌표). 저장하지 않고 매번 계산한다 */
  path?: Point[];
};
export type AaFlowEdge = Edge<RelationEdgeData, 'relation'>;

/** 관계 이름 옆에 붙는 방패·데이터 등급의 폭 (RelationEdge의 간격 4) */
const besideWidth = (mark?: EdgeMark) => (mark?.boundary ? (mark.boundary === 'possible' ? 20 : 12) + 4 : 0) + (mark?.dataClass && DATA_CLASS_COLOR[mark.dataClass] ? textWidth(mark.dataClass, 12) + 4 : 0);

/** 겹쳐 그리는 순서: 그룹 상자(중첩 깊이 0, 1, 2…) → 선 → 선 위의 이름 → 컴포넌트·메모. ReactFlow에 zIndexMode="manual"이 있어야 선이 이 값을 지킨다 */
export const LAYER_Z = { edge: 1000, label: 1001, node: 1002 };

/** 선 위에 쓰는 글자. 상세는 프로토콜·이름·주기, 기술은 timeout·재시도·인증까지. 이름이 있으면 뜻이 없는 'Other'는 뺀다 */
export function relationText(r: Pick<Relation, 'protocol' | 'label' | 'mode' | 'timeoutMs' | 'retry' | 'credential' | 'cycle' | 'basis'> & { type?: string }, level: DetailLevel = 'detail'): string {
  if (level === 'overview') return '';
  const technical = level === 'technical';
  const timeout = !technical || r.timeoutMs === undefined ? null : r.timeoutMs % 1000 === 0 ? `${r.timeoutMs / 1000}s` : `${r.timeoutMs}ms`;
  const parts = isOpsRelationType(r.type)
    ? [OPS_RELATION_LABEL[r.type as keyof typeof OPS_RELATION_LABEL], r.label]
    : [r.protocol === 'Other' && r.label ? null : r.protocol, r.label, r.cycle, timeout, technical && r.retry ? `재시도 ${r.retry.max}회` : null, technical && r.credential && r.credential !== 'none' ? r.credential : null];
  const text = parts.filter(Boolean).join(' · '), basis = unsure(r.basis);
  return [text && r.mode === 'async' ? `${text} · async` : text, basis && BASIS_LABEL[basis]].filter(Boolean).join(' · ');
}

export function getView(model: ArchitectureModel, viewId: string): View | undefined {
  return model.views.find((v) => v.id === viewId);
}

/**
 * 부모가 항상 자식보다 먼저 오도록 정렬 (React Flow sub-flow 요구사항, 중첩 포함).
 * 저장 순서는 바꾸지 않고, 같은 깊이 안에서는 원래 순서를 지킨다. 부모가 없거나 순환이면 최상위로 취급.
 */
export function sortParentsFirst(nodes: ViewNode[]): ViewNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = new Map<string, number>();
  const depthOf = (n: ViewNode): number => {
    if (depth.has(n.id)) return depth.get(n.id)!;
    const seen = new Set<string>([n.id]);
    let d = 0;
    let cur = n.parentId ? byId.get(n.parentId) : undefined;
    while (cur && !seen.has(cur.id)) { d++; seen.add(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined; }
    depth.set(n.id, d);
    return d;
  };
  // 같은 깊이에서는 그룹을 먼저 둔다 — React Flow는 배열 뒤쪽을 위에 그리므로, 나중에 만든 그룹이
  // 이미 있던 노드를 덮어 클릭·드래그를 가로채지 않게 한다 (Sprint 2 Step 4 발견)
  const groupFirst = (n: ViewNode) => (isBox(n) ? 0 : 1);
  return nodes
    .map((n, i) => ({ n, i, d: depthOf(n) }))
    .sort((a, b) => a.d - b.d || groupFirst(a.n) - groupFirst(b.n) || a.i - b.i)
    .map((x) => x.n);
}

/** 부모를 따라 더한 절대 좌표 */
function absoluteOf(view: View, node: ViewNode): { x: number; y: number } {
  let { x, y } = node.position;
  const seen = new Set([node.id]);
  let cur = node.parentId ? view.nodes.find((n) => n.id === node.parentId) : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    x += cur.position.x;
    y += cur.position.y;
    const parent: string | undefined = cur.parentId;
    cur = parent ? view.nodes.find((n) => n.id === parent) : undefined;
  }
  return { x, y };
}

/** 한 View의 노드·엣지를 React Flow 형태로 */
export function toFlow(
  model: ArchitectureModel, viewId: string, selectedNodeIds: Set<string> = new Set(), warnings: Map<string, string> = new Map(),
  marks: Map<string, EdgeMark> = new Map(),
  highlight: { componentIds: Set<string>; relationIds: Set<string>; levels?: Map<string, ImpactLevel> } | null = null,
  hiddenLines: ReadonlySet<LineKey> = new Set(),
  { level = 'detail', registry = null, dragging = false }: { level?: DetailLevel; registry?: TypeRegistry | null; dragging?: boolean } = {},
): { nodes: AaFlowNode[]; edges: AaFlowEdge[] } {
  const view = getView(model, viewId);
  if (!view) return { nodes: [], edges: [] };

  const groupIds = new Set(view.nodes.filter(isBox).map((n) => n.id));
  const viewCount = new Map<string, number>();
  for (const vv of model.views) for (const cid of new Set(vv.nodes.map((n) => n.componentId).filter(Boolean) as string[])) viewCount.set(cid, (viewCount.get(cid) ?? 0) + 1);
  // 내부 구성: 최상위에서는 안의 개수를, 내부에서는 밖의 컴포넌트를 표시한다
  const inner = view.kind === 'logical' ? innerOwners(model) : new Map<string, string>();
  const detail = isDetailView(view);
  const innerCount = new Map<string, number>();
  if (view.kind === 'logical' && !detail) for (const v of model.views) {
    if (v.ownerComponentId) innerCount.set(v.ownerComponentId, [...inner.values()].filter((id) => id === v.ownerComponentId).length);
  }
  const totals = level === 'overview' ? new Map<string, string>() : boxTotals(model, view);
  const brief = level === 'overview' ? { brief: true } : {};
  const nodes: AaFlowNode[] = [];
  const boxes = new Map<string, Rect>();   // 글자 자리를 잡는 데 쓰는 절대 좌표
  const solid = new Set<string>();
  const titles: Rect[] = [];               // 상자 제목줄의 글자. 관계 이름이 가리지 않게 한다
  for (const n of sortParentsFirst(view.nodes)) {
    const base = {
      id: n.id,
      position: { x: n.position.x, y: n.position.y },
      selected: selectedNodeIds.has(n.id),
      ...(n.parentId && groupIds.has(n.parentId) ? { parentId: n.parentId } : {}),
    };
    if (n.kind === 'component') {
      const c: Component | undefined = n.componentId ? model.components[n.componentId] : undefined;
      if (!c) continue;
      const specs = isBox(n) ? [] : detailLines(c, level, registry);
      const size = nodeSize(c, level, registry);
      const box = { ...absoluteOf(view, n), w: n.width ?? size.width, h: n.height ?? size.height };
      boxes.set(n.id, box);
      if (!isBox(n)) solid.add(n.id);
      const shared = viewCount.get(c.id) ?? 0;
      const dim = highlight && !highlight.componentIds.has(c.id) ? { dimmed: true } : highlight?.levels?.has(c.id) ? { impact: highlight.levels.get(c.id) } : {};
      const data = { componentId: c.id, name: c.name, type: c.type, technology: c.technology, ...brief, ...(specs.length ? { specs } : {}), ...(warnings.has(n.id) ? { warning: warnings.get(n.id) } : {}), ...(shared > 1 ? { sharedViews: shared } : {}), ...(innerCount.has(c.id) ? { innerCount: innerCount.get(c.id) } : {}), ...(detail && !inner.has(c.id) ? { outside: true } : {}), ...(isAiSuggested(c) ? { aiSuggested: true } : {}), ...(unsure(c.basis) ? { basis: c.basis } : {}), ...dim };
      if (isBox(n)) {
        const { x, y } = box;
        const trust = typeof c.properties?.trust === 'string' ? (c.properties.trust as string) : undefined;
        const kind = level === 'overview' ? '' : containerKind({ type: c.type, trust, technology: c.technology, tier: [c.properties?.tier, c.properties?.purpose].find((v): v is string => typeof v === 'string') });
        const total = totals.get(n.id) ?? '', own = textWidth(`${c.name}${kind}`, 12) + 44, side = textWidth(total, 12) + 20;
        titles.push({ x, y, w: Math.min(box.w, own), h: TITLE_ROW });
        // 합계는 자리가 있으면 제목줄 오른쪽, 없으면 상자 아래쪽에 놓인다 (ContainerNode와 같은 기준)
        if (total) titles.push(textWidth(`${c.name}${kind}${total}`, 12) + 70 <= box.w ? { x: x + box.w - side, y, w: side, h: TITLE_ROW } : { x, y: y + box.h - TITLE_ROW, w: Math.min(box.w, side), h: TITLE_ROW });
        nodes.push({
          ...base, type: 'container', data: { ...data, ...(trust ? { trust } : {}), tier: [c.properties?.tier, c.properties?.purpose].find((v): v is string => typeof v === 'string'), ...(totals.has(n.id) ? { summary: totals.get(n.id) } : {}) },
          width: n.width, height: n.height,
          style: { width: n.width, height: n.height, padding: 0, background: 'transparent', borderStyle: 'none', borderRadius: 8, boxShadow: 'none' },
        });
      } else {
        nodes.push({ ...base, type: 'component', zIndex: LAYER_Z.node, data });
      }
    } else if (n.kind === 'group') {
      const box = { ...absoluteOf(view, n), w: n.width ?? 0, h: n.height ?? 0 };
      boxes.set(n.id, box);
      titles.push({ x: box.x, y: box.y, w: Math.min(box.w, textWidth(n.label ?? '', 12) + 24), h: TITLE_ROW });
      nodes.push({
        ...base, type: 'group', data: { label: n.label ?? '' },
        width: n.width, height: n.height,
        // React Flow 기본 .react-flow__node-group 스타일(패딩·테두리·배경)을 끄고 GroupNode가 그린다
        style: { width: n.width, height: n.height, padding: 0, background: 'transparent', borderStyle: 'none', borderRadius: 8, boxShadow: 'none' },
      });
    } else if (n.kind === 'note') {
      boxes.set(n.id, { ...absoluteOf(view, n), w: 200, h: 64 });
      solid.add(n.id);
      nodes.push({ ...base, type: 'note', zIndex: LAYER_Z.node, data: { text: n.text ?? '' } });
    }
  }

  const purposeOf = [...hiddenLines].some(isPurpose) ? purposeReader(model) : () => undefined;
  const nodeByComponent = new Map(view.nodes.filter((n) => n.componentId).map((n) => [n.componentId!, n.id]));
  const edges: AaFlowEdge[] = view.edges
    .map((e) => {
      const r: Relation | undefined = model.relations[e.relationId];
      if (!r) return null;
      const source = nodeByComponent.get(r.from);
      const target = nodeByComponent.get(r.to);
      if (!source || !target) return null;
      const layer = relationLayer(r.type), purpose = purposeOf(r);
      const edge: AaFlowEdge = {
        id: e.id, source, target, type: 'relation', zIndex: LAYER_Z.edge,
        markerEnd: { type: 'arrowclosed' as MarkerType, color: 'var(--text-secondary)', width: 16, height: 16 },
        ...(hiddenLines.has(layer) || (purpose && hiddenLines.has(purpose)) ? { hidden: true } : {}),
        sourceHandle: e.sourceHandle, targetHandle: e.targetHandle,
        data: { relationId: r.id, protocol: r.protocol, label: r.label, mode: r.mode, relation: r, layer, ...(relationText(r, level) ? { text: relationText(r, level) } : {}), ...(marks.has(r.id) ? { mark: marks.get(r.id) } : {}), ...(highlight && !highlight.relationIds.has(r.id) ? { dimmed: true } : {}) },
      };
      return edge;
    })
    .filter((e): e is AaFlowEdge => e !== null);

  const paths = cachedRoutes(edges.filter((e) => !e.hidden), boxes, solid, dragging);
  for (const e of edges) if (paths.has(e.id)) e.data!.path = paths.get(e.id);
  const spots = placeLabels(edges.filter((e) => e.data?.text && !e.hidden).map((e) => {
    const a = boxes.get(e.source)!, b = boxes.get(e.target)!;
    const path = paths.get(e.id);
    return { id: e.id, from: { x: a.x + a.w, y: a.y + a.h / 2 }, to: { x: b.x, y: b.y + b.h / 2 }, ...labelSize(e.data!.text!, besideWidth(e.data!.mark)), ...(path ? { at: (t: number) => pointOnPath(path, t) } : {}) };
  }), [...[...solid].map((id) => boxes.get(id)!), ...titles]);
  for (const e of edges) if (spots.has(e.id)) e.data!.spot = spots.get(e.id);

  return { nodes, edges };
}
