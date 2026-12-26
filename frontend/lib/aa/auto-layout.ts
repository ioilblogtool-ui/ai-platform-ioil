// 자동 정렬 (순수 계산). ELK 실행은 밖에서 받는다 — 화면은 Web Worker(layout-engine.ts), 테스트는 Node에서 바로 돌린다.
// 형제 AZ는 ELK 결과를 나중에 늘리지 않고, 하나의 틀로 합쳐 배치한 뒤 각 AZ에 같은 자리를 준다.
// 그래서 크기와 서브넷 줄이 처음부터 맞고, 보정하다가 상자가 겹치거나 자식이 밖으로 나가지 않는다.
import type { ArchitectureModel, TypeRegistry, View, ViewNode } from './architecture-types';
import { nodeSize } from './detail-level.ts';
import { labelSize, textWidth, wrapText, type Rect } from './diagram-geometry.ts';
import { relationText } from './graph-mapper.ts';

export type LayoutDirection = 'RIGHT' | 'DOWN';
export type ElkNode = {
  id: string; x?: number; y?: number; width?: number; height?: number;
  layoutOptions?: Record<string, string>; children?: ElkNode[];
  edges?: { id: string; sources: string[]; targets: string[]; labels?: { id: string; text: string; width: number; height: number }[] }[];
};
export type RunElk = (graph: ElkNode) => Promise<ElkNode>;
export type Placement = { x: number; y: number; width?: number; height?: number };
type Size = { width: number; height: number };
type Link = { from: string; to: string; label?: Size };
type Item = { id: string; type: string; tier?: string; size: Size; box: boolean; children: Item[] };

/** 사용자에게 그대로 보여 줄 수 있는 정렬 실패 */
export class LayoutError extends Error {}

const PAD = { top: 44, left: 20, bottom: 28, right: 20 } as const;   // 제목줄과 아래쪽 합계 자리
const PEER_TYPES = new Set(['aws.az']);
const PEER_GAP = 24;
const MIN_BOX = 80;
const TIER_RANK: Record<string, number> = { public: 0, connect: 1, 'internal-lb': 1, 'private-app': 2, 'private-data': 3 };

const isBox = (n: ViewNode) => n.kind === 'group' || (n.kind === 'component' && n.width !== undefined && n.height !== undefined);

/** 노드가 차지하는 크기. 표현 수준을 바꿔도 겹치지 않게 가장 큰 "기술" 기준으로 잡는다 */
export function sizeOf(model: ArchitectureModel, n: ViewNode, registry?: TypeRegistry | null, measured?: Map<string, Size>): Size {
  if (isBox(n)) return { width: n.width!, height: n.height! };
  const seen = measured?.get(n.id);
  const c = n.componentId ? model.components[n.componentId] : undefined;
  const base = c ? nodeSize(c, 'technical', registry)
    : { width: 200, height: Math.max(64, 18 + (n.text ?? '').split('\n').reduce((sum, line) => sum + wrapText(line, 178, 12).length, 0) * 18) };
  return { width: Math.ceil(Math.max(base.width, seen?.width ?? 0)), height: Math.ceil(Math.max(base.height, seen?.height ?? 0)) };
}

function buildTree(model: ArchitectureModel, view: View, sizes: Map<string, Size>): Item[] {
  const items = new Map<string, Item>();
  for (const n of view.nodes) {
    const c = n.componentId ? model.components[n.componentId] : undefined;
    items.set(n.id, {
      id: n.id, type: c?.type ?? n.kind, tier: typeof c?.properties?.tier === 'string' ? c.properties.tier : undefined,
      size: sizes.get(n.id)!, box: isBox(n), children: [],
    });
  }
  const roots: Item[] = [];
  // 놓인 자리가 아니라 만든 순서를 쓴다. 자리를 쓰면 정렬을 다시 누를 때마다 결과가 달라진다
  for (const n of view.nodes) {
    const parent = n.parentId ? items.get(n.parentId) : undefined;
    (parent?.box ? parent.children : roots).push(items.get(n.id)!);
  }
  return roots;
}

function linksOf(model: ArchitectureModel, view: View): Link[] {
  const at = new Map(view.nodes.filter((n) => n.componentId).map((n) => [n.componentId!, n.id]));
  return view.edges.flatMap((e) => {
    const r = model.relations[e.relationId];
    const from = r && at.get(r.from), to = r && at.get(r.to);
    if (!from || !to || from === to) return [];
    const text = relationText(r, 'technical');
    return [{ from, to, ...(text ? { label: labelSize(text) } : {}) }];
  });
}

/** 제목이 들어갈 최소 폭 */
function titleWidths(model: ArchitectureModel, view: View): Map<string, number> {
  return new Map(view.nodes.filter(isBox).map((n) => {
    const c = n.componentId ? model.components[n.componentId] : undefined;
    return [n.id, Math.max(MIN_BOX, Math.min(320, Math.ceil(textWidth(`${c?.name ?? n.label ?? ''} ${c?.type ?? ''}`, 12) + 60)))];
  }));
}

// ELK는 간격을 안쪽 상자로 물려주지 않으므로 상자마다 적는다
const SPACING = {
  'elk.spacing.nodeNode': '40', 'elk.layered.spacing.nodeNodeBetweenLayers': '64', 'elk.spacing.componentComponent': '48',
};

const flatten = (items: Item[]): Item[] => items.flatMap((i) => [i, ...flatten(i.children)]);

async function runElk(items: Item[], links: Link[], direction: LayoutDirection, titles: Map<string, number>, run: RunElk) {
  const known = new Map(flatten(items).map((i) => [i.id, i]));
  const holds = (outer: string, inner: string) => flatten(known.get(outer)!.children).some((i) => i.id === inner);
  const node = (i: Item): ElkNode => (i.children.length ? {
    id: i.id, children: i.children.map(node),
    layoutOptions: {
      ...SPACING,
      'elk.padding': `[top=${PAD.top},left=${PAD.left},bottom=${PAD.bottom},right=${PAD.right}]`,
      'elk.nodeSize.constraints': 'MINIMUM_SIZE', 'elk.nodeSize.minimum': `(${titles.get(i.id) ?? MIN_BOX}, ${MIN_BOX})`,
    },
  } : { id: i.id, ...i.size });
  const result = await run({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered', 'elk.direction': direction, 'elk.edgeRouting': 'ORTHOGONAL', 'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      // 순서 옵션은 최상위에만 줄 수 있다 (안쪽에 주면 ELK가 거부한다)
      ...SPACING, 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES', 'elk.aspectRatio': '1.6',
      'elk.padding': '[top=0,left=0,bottom=0,right=0]',
    },
    children: items.map(node),
    // 감싸는 상자와 그 안의 노드 사이 관계는 자리를 정하는 데 쓰지 않는다
    edges: links.filter((l) => known.has(l.from) && known.has(l.to) && l.from !== l.to && !holds(l.from, l.to) && !holds(l.to, l.from))
      .map((l, i) => ({ id: `e${i}`, sources: [l.from], targets: [l.to], ...(l.label ? { labels: [{ id: `l${i}`, text: ' ', ...l.label }] } : {}) })),
  });
  const placed = new Map<string, Placement>();
  const walk = (n: ElkNode) => { for (const c of n.children ?? []) { placed.set(c.id, { x: c.x ?? 0, y: c.y ?? 0, width: c.width, height: c.height }); walk(c); } };
  walk(result);
  for (const id of known.keys()) {
    const p = placed.get(id);
    if (!p || ![p.x, p.y, p.width, p.height].every((v) => Number.isFinite(v))) throw new LayoutError('정렬 결과가 올바르지 않아 적용하지 않았습니다.');
  }
  return { placed, width: result.width ?? 0, height: result.height ?? 0 };
}

/** 형제 AZ들을 한 틀로 배치한다. 같은 종류·역할의 서브넷은 모든 AZ에서 같은 줄에 놓인다 */
async function layoutPeers(peers: Item[], links: Link[], direction: LayoutDirection, titles: Map<string, number>, run: RunElk) {
  const slotOf = new Map<string, string>();
  const merge = (groups: Item[][], prefix: string): Item[] => {
    const slots = new Map<string, Item[]>();
    for (const group of groups) {
      const count = new Map<string, number>();
      for (const item of group) {
        const kind = `${item.type}:${item.tier ?? ''}:${item.children.length || item.box ? 'box' : 'leaf'}`;
        const nth = count.get(kind) ?? 0;
        count.set(kind, nth + 1);
        const slot = `${prefix}/${kind}#${nth}`;
        slotOf.set(item.id, slot);
        slots.set(slot, [...(slots.get(slot) ?? []), item]);
      }
    }
    return [...slots].map(([id, members]) => {
      titles.set(id, Math.max(MIN_BOX, ...members.map((m) => titles.get(m.id) ?? 0)));
      return {
        id, type: members[0].type, tier: members[0].tier, box: members[0].box, children: merge(members.map((m) => m.children), id),
        size: { width: Math.max(...members.map((m) => m.size.width)), height: Math.max(...members.map((m) => m.size.height)) },
      };
    }).sort((a, b) => (TIER_RANK[a.tier ?? ''] ?? 9) - (TIER_RANK[b.tier ?? ''] ?? 9));
  };
  const frame = `peer:${peers[0].id}`;
  const slots = merge(peers.map((p) => p.children), frame);
  titles.set(frame, Math.max(...peers.map((p) => titles.get(p.id) ?? MIN_BOX)));
  const inner = new Map<string, Link>();
  for (const l of links) {
    const from = slotOf.get(l.from), to = slotOf.get(l.to);
    if (from && to && from !== to) inner.set(`${from}>${to}`, { from, to, label: l.label });
  }
  // 관계가 없어도 서브넷은 공개 → 앱 → 데이터 순서로 놓는다
  const tiers = slots.filter((s) => s.tier !== undefined && s.tier in TIER_RANK);
  for (let i = 1; i < tiers.length; i++) if (TIER_RANK[tiers[i - 1].tier!] < TIER_RANK[tiers[i].tier!]) inner.set(`tier${i}`, { from: tiers[i - 1].id, to: tiers[i].id });
  const { placed } = await runElk([{ id: frame, type: 'frame', box: true, size: { width: MIN_BOX, height: MIN_BOX }, children: slots }], [...inner.values()], direction, titles, run);
  const cell = placed.get(frame)!;
  const width = Math.ceil(cell.width!), height = Math.ceil(cell.height!);
  const result = new Map<string, Placement>();
  for (const [id, slot] of slotOf) result.set(id, placed.get(slot)!);
  const offsets = peers.map((p, i) => ({ id: p.id, x: direction === 'DOWN' ? i * (width + PEER_GAP) : 0, y: direction === 'DOWN' ? 0 : i * (height + PEER_GAP), width, height }));
  return { result, offsets, size: { width: offsets.at(-1)!.x + width, height: offsets.at(-1)!.y + height } };
}

/** 한 부모 안의 항목들을 배치한다. 결과는 각자의 부모 기준 상대 좌표 */
async function arrange(items: Item[], links: Link[], direction: LayoutDirection, titles: Map<string, number>, run: RunElk) {
  const inBlock = new Map<string, string>();
  const blocks: { id: string; result: Map<string, Placement>; offsets: (Placement & { id: string })[] }[] = [];
  const fold = async (list: Item[]): Promise<Item[]> => {
    const peers = list.filter((i) => PEER_TYPES.has(i.type) && i.children.length);
    const rest: Item[] = [];
    for (const i of list) if (peers.length < 2 || !peers.includes(i)) rest.push(i.children.length ? { ...i, children: await fold(i.children) } : i);
    if (peers.length < 2) return rest;
    const { result, offsets, size } = await layoutPeers(peers, links, direction, titles, run);
    const id = `block:${peers[0].id}`;
    for (const i of flatten(peers)) inBlock.set(i.id, id);
    blocks.push({ id, result, offsets });
    return [...rest, { id, type: 'block', size, box: false, children: [] }];
  };
  const folded = await fold(items);
  const outer = new Map<string, Link>();
  for (const l of links) {
    const from = inBlock.get(l.from) ?? l.from, to = inBlock.get(l.to) ?? l.to;
    if (from !== to) outer.set(`${from}>${to}`, { from, to, label: l.label });
  }
  const { placed, width, height } = await runElk(folded, [...outer.values()], direction, titles, run);
  for (const block of blocks) {
    const at = placed.get(block.id)!;
    placed.delete(block.id);
    for (const o of block.offsets) placed.set(o.id, { x: at.x + o.x, y: at.y + o.y, width: o.width, height: o.height });
    for (const [id, p] of block.result) placed.set(id, p);
  }
  return { placed, width, height };
}

const rectOf = (p: Placement, size: Size): Rect => ({ x: p.x, y: p.y, w: p.width ?? size.width, h: p.height ?? size.height });
const touches = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** 형제끼리 겹친 쌍과 부모 밖으로 나간 노드 */
export function layoutProblems(model: ArchitectureModel, viewId: string, registry?: TypeRegistry | null): { overlaps: [string, string][]; outside: string[] } {
  const view = model.views.find((v) => v.id === viewId)!;
  const rects = new Map(view.nodes.map((n) => [n.id, rectOf(n.position, sizeOf(model, n, registry))]));
  const siblings = new Map<string, ViewNode[]>();
  const outside: string[] = [];
  for (const n of view.nodes) {
    siblings.set(n.parentId ?? '', [...(siblings.get(n.parentId ?? '') ?? []), n]);
    const parent = n.parentId ? rects.get(n.parentId) : undefined, r = rects.get(n.id)!;
    if (parent && (r.x < 0 || r.y < 0 || r.x + r.w > parent.w || r.y + r.h > parent.h)) outside.push(n.id);
  }
  const overlaps: [string, string][] = [];
  for (const list of siblings.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (touches(rects.get(list[i].id)!, rects.get(list[j].id)!)) overlaps.push([list[i].id, list[j].id]);
  }
  return { overlaps, outside };
}

export type LayoutOptions = {
  direction: LayoutDirection;
  /** 비우면 전체. 상자 하나면 그 안쪽을, 여러 개면 고른 것끼리 정렬한다 */
  nodeIds?: string[];
  registry?: TypeRegistry | null;
  /** 화면에서 잰 크기 (노트 표시처럼 모델에 없는 줄까지 반영) */
  measured?: Map<string, Size>;
};

/** 정렬한 새 자리. 모델은 바꾸지 않는다 */
export async function layoutView(model: ArchitectureModel, viewId: string, options: LayoutOptions, run: RunElk): Promise<Map<string, Placement>> {
  const view = model.views.find((v) => v.id === viewId);
  if (!view?.nodes.length) throw new LayoutError('정렬할 항목이 없습니다.');
  const { direction, registry, measured } = options;
  const sizes = new Map(view.nodes.map((n) => [n.id, sizeOf(model, n, registry, measured)]));
  const tree = buildTree(model, view, sizes);
  const links = linksOf(model, view);
  const titles = titleWidths(model, view);
  const nodes = new Map(view.nodes.map((n) => [n.id, n]));
  const boxIds = new Set(view.nodes.filter(isBox).map((n) => n.id));
  const moves = new Map<string, Placement>();
  const put = (id: string, p: Placement, dx = 0, dy = 0) => moves.set(id, {
    x: Math.round(p.x + dx), y: Math.round(p.y + dy),
    ...(boxIds.has(id) ? { width: Math.ceil(p.width!), height: Math.ceil(p.height!) } : {}),
  });

  if (!options.nodeIds?.length) {
    const { placed } = await arrange(tree, links, direction, titles, run);
    for (const [id, p] of placed) { const top = !nodes.get(id)!.parentId; put(id, p, top ? 40 : 0, top ? 40 : 0); }
    return moves;
  }

  const picked = new Set(options.nodeIds.filter((id) => nodes.has(id)));
  const underPicked = (id: string) => {
    for (let p = nodes.get(id)!.parentId, n = 0; p && n < 100; p = nodes.get(p)?.parentId, n++) if (picked.has(p)) return true;
    return false;
  };
  let targets = [...picked].filter((id) => !underPicked(id));
  const all = new Map(flatten(tree).map((i) => [i.id, i]));
  const inner = targets.length === 1 && all.get(targets[0])!.children.length > 0;
  const parentId = inner ? targets[0] : nodes.get(targets[0])?.parentId;
  if (inner) targets = all.get(targets[0])!.children.map((i) => i.id);
  else if (targets.length < 2) throw new LayoutError('두 개 이상 고르거나, 안쪽을 정렬할 상자를 고르세요.');
  else if (targets.some((id) => nodes.get(id)!.parentId !== parentId)) throw new LayoutError('같은 상자 안에 있는 항목끼리 골라 주세요.');

  const chosen = new Set(targets);
  const { placed, width, height } = await arrange((parentId ? all.get(parentId)!.children : tree).filter((i) => chosen.has(i.id)), links, direction, titles, run);
  const others = view.nodes.filter((n) => n.parentId === parentId && !chosen.has(n.id)).map((n) => rectOf(n.position, sizes.get(n.id)!));
  const origin = inner ? { x: PAD.left, y: PAD.top } : {
    x: Math.max(parentId ? PAD.left : -Infinity, Math.min(...targets.map((id) => nodes.get(id)!.position.x))),
    y: Math.max(parentId ? PAD.top : -Infinity, Math.min(...targets.map((id) => nodes.get(id)!.position.y))),
  };
  // 고르지 않은 것은 움직이지 않는다. 제자리에 못 들어가면 옆이나 아래의 가까운 빈자리를 쓴다
  const spots = [origin, ...others.flatMap((r) => [{ x: origin.x, y: r.y + r.h + 40 }, { x: r.x + r.w + 40, y: origin.y }])]
    .filter((s) => s.x >= origin.x && s.y >= origin.y)
    .sort((a, b) => a.x + a.y - b.x - b.y);
  const spot = spots.find((s) => !others.some((r) => touches({ x: s.x, y: s.y, w: width, h: height }, r)));
  if (!spot) throw new LayoutError('고른 항목을 놓을 자리가 없습니다. 전체 정렬을 쓰세요.');
  for (const [id, p] of placed) { const top = chosen.has(id); put(id, p, top ? spot.x : 0, top ? spot.y : 0); }

  // 부모 상자는 필요한 만큼만 넓힌다. 넓히다가 옆 상자와 겹치면 아무것도 바꾸지 않는다
  let need: Size = { width: spot.x + width + PAD.right, height: spot.y + height + PAD.bottom };
  for (let id = parentId, first = true; id; id = nodes.get(id)!.parentId, first = false) {
    const box = nodes.get(id)!;
    const next = inner && first
      ? { width: Math.ceil(Math.max(need.width, titles.get(id) ?? 0)), height: Math.ceil(Math.max(need.height, MIN_BOX)) }
      : { width: Math.ceil(Math.max(need.width, box.width!)), height: Math.ceil(Math.max(need.height, box.height!)) };
    if (next.width === box.width && next.height === box.height) break;
    const rect = rectOf({ ...box.position, ...next }, next);
    if (view.nodes.some((n) => n.parentId === box.parentId && n.id !== id && touches(rect, rectOf(n.position, sizes.get(n.id)!)) && !touches(rectOf(box.position, sizes.get(id!)!), rectOf(n.position, sizes.get(n.id)!)))) {
      throw new LayoutError('상자를 넓힐 자리가 없습니다. 전체 정렬을 쓰세요.');
    }
    moves.set(id, { ...box.position, ...next });
    need = { width: box.position.x + next.width + PAD.right, height: box.position.y + next.height + PAD.bottom };
  }
  return moves;
}
