// 큰 구성도를 슬라이드 여러 장으로 나눈다 (순수 계산). 노드를 옮기지 않고 빈틈에서 자르므로 전체 그림과 자리가 같다.
// 나눈 조각은 View의 일부만 담은 모델로 만들어 같은 buildScene으로 그린다. 저장하지 않는다.
import type { ArchitectureModel, View, ViewNode } from './architecture-types';
import type { Rect } from './diagram-geometry';
import type { Scene } from './diagram-scene';

export type ScenePart = { scene: Scene; /** 이 조각에 다 그리지 못한 관계: 여기 있는 쪽 → 다른 장에 있는 쪽 */ away: { from: string; to: string }[]; nodeIds: string[] };

const PAD = { side: 20, top: 36, bottom: 28 };
const right = (r: Rect) => r.x + r.w, bottom = (r: Rect) => r.y + r.h;
const hull = (rects: Rect[]): Rect => {
  const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map(right)) - x, h: Math.max(...rects.map(bottom)) - y };
};

/** 고른 노드와 그 바깥 상자만 남긴 View. 자식이 일부만 남은 상자는 남은 것에 맞게 줄인다 */
function partOf(view: View, rects: Map<string, Rect>, keep: ReadonlySet<string>): { view: View; cut: Set<string> } {
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const children = new Map<string, ViewNode[]>();
  for (const n of view.nodes) if (n.parentId && byId.has(n.parentId)) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);
  const next = new Map<string, Rect>(), cut = new Set<string>();
  const place = (n: ViewNode): { rect: Rect; whole: boolean } | null => {
    const own = rects.get(n.id);
    if (!own) return null;
    const kids = children.get(n.id);
    if (!kids?.length) { if (!keep.has(n.id)) return null; next.set(n.id, own); return { rect: own, whole: true }; }
    const placed = kids.map(place), left = placed.filter((p) => p !== null);
    if (!left.length) return null;
    const whole = left.length === kids.filter((k) => rects.has(k.id)).length && left.every((p) => p.whole);
    let rect = own;
    if (!whole) {
      const inner = hull(left.map((p) => p.rect));
      // 원래 상자 밖으로는 넓히지 않는다 (옆 상자와 겹치지 않게)
      const x = Math.max(own.x, inner.x - PAD.side), y = Math.max(own.y, inner.y - PAD.top);
      rect = { x, y, w: Math.min(right(own), right(inner) + PAD.side) - x, h: Math.min(bottom(own), bottom(inner) + PAD.bottom) - y };
      cut.add(n.id);
    }
    next.set(n.id, rect);
    return { rect, whole };
  };
  for (const n of view.nodes) if (!n.parentId || !byId.has(n.parentId)) place(n);
  const nodes = view.nodes.filter((n) => next.has(n.id)).map((n) => {
    const r = next.get(n.id)!, parent = n.parentId ? next.get(n.parentId) : undefined;
    return { ...n, position: { x: r.x - (parent?.x ?? 0), y: r.y - (parent?.y ?? 0) }, ...(cut.has(n.id) ? { width: r.w, height: r.h } : {}) };
  });
  return { view: { ...view, nodes }, cut };
}

type Edge = { from: string; to: string };
/** 어디서 자를지: 노드를 가르지 않고, 끊기는 관계가 적고, 양쪽 크기가 비슷한 곳 */
function bisect(ids: string[], rects: Map<string, Rect>, edges: Edge[], wide: boolean): [string[], string[]] {
  const start = (id: string) => (wide ? rects.get(id)!.x : rects.get(id)!.y), end = (id: string) => (wide ? right(rects.get(id)!) : bottom(rects.get(id)!));
  const sorted = [...ids].sort((a, b) => start(a) + end(a) - start(b) - end(b));
  const inside = new Set(ids), near = edges.filter((e) => inside.has(e.from) && inside.has(e.to));
  const n = sorted.length, edge = Math.floor(n / 4);
  let best = Math.ceil(n / 2), cost = Infinity;
  for (let i = Math.max(1, edge); i <= Math.min(n - 1, n - edge); i++) {
    const first = new Set(sorted.slice(0, i));
    const overlap = Math.max(...sorted.slice(0, i).map(end)) - Math.min(...sorted.slice(i).map(start));
    const crossing = near.filter((e) => first.has(e.from) !== first.has(e.to)).length;
    const value = (overlap > 0 ? 100 + overlap : 0) + crossing * 3 + (Math.abs(i - n / 2) / n) * 20;
    if (value < cost) { best = i; cost = value; }
  }
  return [sorted.slice(0, best), sorted.slice(best)];
}

/**
 * fits를 만족할 때까지 나눈 조각들. 나눌 필요가 없으면 빈 배열.
 * whole은 View 전체를 그린 결과이고, 노드의 자리와 크기를 여기서 읽는다.
 * @param aspect 슬라이드에서 그림이 놓이는 자리의 가로/세로 비율
 */
export function splitScene(
  model: ArchitectureModel, viewId: string, whole: Scene, build: (model: ArchitectureModel) => Scene, fits: (scene: Scene) => boolean, aspect: number,
): ScenePart[] {
  const view = model.views.find((v) => v.id === viewId);
  if (!view || fits(whole)) return [];
  const rects = new Map(whole.boxes.map((b): [string, Rect] => [b.id, { x: b.x, y: b.y, w: b.w, h: b.h }]));
  const parents = new Set(view.nodes.filter((n) => rects.has(n.id)).map((n) => n.parentId));
  const leaves = view.nodes.filter((n) => rects.has(n.id) && !parents.has(n.id)).map((n) => n.id);
  const nameOf = new Map(view.nodes.map((n) => [n.id, model.components[n.componentId ?? '']?.name ?? n.label ?? '']));

  const parts: ScenePart[] = [];
  const add = (ids: string[]) => {
    const { view: some, cut } = partOf(view, rects, new Set(ids));
    const scene = build({ ...model, views: model.views.map((v) => (v.id === viewId ? some : v)) });
    if (ids.length < 2 || fits(scene)) {
      // 줄인 상자의 합계는 전체 값이 아니므로 지운다
      const boxes = scene.boxes.map((b) => (cut.has(b.id) ? { ...b, tags: b.tags.filter((t) => t.stroke) } : b));
      const here = new Set(some.nodes.map((n) => n.id)), drawn = new Set(scene.lines.map((l) => l.id));
      const away = whole.lines.filter((l) => !drawn.has(l.id) && here.has(l.source) !== here.has(l.target))
        .map((l) => ({ from: nameOf.get(l.source)!, to: nameOf.get(l.target)! }));
      parts.push({ scene: { ...scene, boxes }, away, nodeIds: some.nodes.map((n) => n.id) });
      return;
    }
    const size = hull(ids.map((id) => rects.get(id)!));
    const wide = size.w / Math.max(size.h, 1) >= aspect;
    for (const half of bisect(ids, rects, whole.lines.map((l) => ({ from: l.source, to: l.target })), wide)) add(half);
  };
  if (leaves.length > 1) add(leaves);
  return parts.length > 1 ? parts : [];
}
