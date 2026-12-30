// 직각 연결선 경로 (순수 계산). 경로는 저장하지 않고 지금 상자 위치에서 매번 다시 구한다 —
// 정렬·드래그·상자 크기 보정 뒤에도 선이 노드와 어긋나지 않는다.
import type { Rect } from './diagram-geometry';

export type Point = { x: number; y: number };
type Side = 'left' | 'right' | 'top' | 'bottom';
type Segment = { a: Point; b: Point; from: string; to: string };
export type RouteEdge = { id: string; source: string; target: string };

const STUB = 14;          // 상자에서 떨어져 꺾기 시작하는 거리
const CLEAR = 8;          // 장애물 옆을 지날 때의 여백
const TRACK = 10;         // 나란한 선 사이 간격
const PAIR_GAP = 24;      // 같은 두 상자를 잇는 선 사이 간격. 이름이 겹치지 않을 만큼 벌린다
const HIT = 1e6;
const BEND = 24;

const inside = (outer: Rect, r: Rect) => r.x >= outer.x && r.y >= outer.y && r.x + r.w <= outer.x + outer.w && r.y + r.h <= outer.y + outer.h;
/** 면의 가운데. shift만큼 면을 따라 옮기되 모서리는 넘지 않는다 */
const port = (r: Rect, side: Side, shift = 0): Point => {
  const along = (length: number) => length / 2 + Math.max(-length / 2 + 6, Math.min(length / 2 - 6, shift));
  return {
    x: side === 'left' ? r.x : side === 'right' ? r.x + r.w : r.x + along(r.w),
    y: side === 'top' ? r.y : side === 'bottom' ? r.y + r.h : r.y + along(r.h),
  };
};
const flat = (side: Side) => side === 'left' || side === 'right';
const sign = (side: Side) => (side === 'left' || side === 'top' ? -1 : 1);

/** 선분이 상자 안쪽을 지나는가 (테두리에 닿는 것은 괜찮다) */
export function crosses(a: Point, b: Point, r: Rect): boolean {
  return Math.min(a.x, b.x) < r.x + r.w - 0.5 && Math.max(a.x, b.x) > r.x + 0.5
    && Math.min(a.y, b.y) < r.y + r.h - 0.5 && Math.max(a.y, b.y) > r.y + 0.5;
}

/** 겹친 점과 곧게 이어지는 가운데 점을 뺀다 */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out.at(-1), before = out.at(-2);
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    if (last && before && ((Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - p.x) < 0.01) || (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - p.y) < 0.01))) out.pop();
    out.push(p);
  }
  return out;
}

function pathCost(points: Point[], walls: Rect[], used: Segment[], edge: RouteEdge, limit: number): number {
  // 길이만으로 이미 진 후보는 장애물을 보지 않는다
  let cost = (points.length - 2) * BEND;
  for (let i = 1; i < points.length; i++) cost += Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
  if (cost >= limit) return cost;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    for (const wall of walls) if (crosses(a, b, wall)) { cost += HIT; if (cost >= limit) return cost; }
    const vertical = Math.abs(a.x - b.x) < 0.01;
    for (const s of used) {
      // 같은 상자에서 나가거나 들어오는 선끼리는 한 줄로 모여도 된다. 양 끝이 모두 같으면 나란히 둔다
      if ((s.from === edge.source || s.to === edge.target) && !(s.from === edge.source && s.to === edge.target)) continue;
      if (vertical !== (Math.abs(s.a.x - s.b.x) < 0.01)) continue;
      const gap = vertical ? Math.abs(s.a.x - a.x) : Math.abs(s.a.y - a.y);
      if (gap >= TRACK - 2) continue;
      const shared = vertical
        ? Math.min(Math.max(a.y, b.y), Math.max(s.a.y, s.b.y)) - Math.max(Math.min(a.y, b.y), Math.min(s.a.y, s.b.y))
        : Math.min(Math.max(a.x, b.x), Math.max(s.a.x, s.b.x)) - Math.max(Math.min(a.x, b.x), Math.min(s.a.x, s.b.x));
      if (shared > 0) cost += 30 + shared * 2;
    }
  }
  return cost;
}

const turn = (p: Point): Point => ({ x: p.y, y: p.x });
const turnRect = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });

/** 두 끝이 모두 가로로 드나드는 후보 경로. 세로는 좌표를 바꿔 같은 함수로 구한다 */
function direct(p0: Point, d0: number, p1: Point, d1: number): Point[][] {
  const out: Point[][] = [];
  const s0 = p0.x + d0 * STUB, s1 = p1.x + d1 * STUB;
  if (Math.abs(p0.y - p1.y) < 0.01 && (p1.x - p0.x) * d0 > 0 && d0 !== d1) out.push([p0, p1]);
  const lanes = new Set<number>();
  if (d0 !== d1) {
    if ((s1 - s0) * d0 >= 0) {
      const mid = (s0 + s1) / 2;
      for (let k = 0; k <= Math.min(12, Math.abs(s1 - s0) / 2 / TRACK); k++) { lanes.add(mid + k * TRACK); lanes.add(mid - k * TRACK); }
      lanes.add(s0); lanes.add(s1);
    } else if ((p1.x - p0.x) * d0 > 4) lanes.add((p0.x + p1.x) / 2);   // 바짝 붙은 상자 사이
  } else {
    const edge = d0 > 0 ? Math.max(s0, s1) : Math.min(s0, s1);
    for (let k = 0; k < 6; k++) lanes.add(edge + d0 * k * TRACK);
  }
  for (const x of lanes) out.push([p0, { x, y: p0.y }, { x, y: p1.y }, p1]);
  return out;
}

/** 위나 아래로 돌아가는 길: 장애물의 위·아래 가장자리를 따라간다 */
function detours(p0: Point, d0: number, p1: Point, d1: number, walls: Rect[]): Point[][] {
  const out: Point[][] = [];
  const s0 = p0.x + d0 * STUB, s1 = p1.x + d1 * STUB;
  const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
  const rows = new Set<number>([(p0.y + p1.y) / 2]);
  for (const w of walls) if (w.x < hi + 40 && w.x + w.w > lo - 40) { rows.add(w.y - CLEAR); rows.add(w.y + w.h + CLEAR); }
  const near = [...rows].sort((a, b) => Math.abs(a - p0.y) + Math.abs(a - p1.y) - Math.abs(b - p0.y) - Math.abs(b - p1.y)).slice(0, 24);
  for (const y of near) for (const k of [0, 1, 2]) {
    out.push([p0, { x: s0 + d0 * k * TRACK, y: p0.y }, { x: s0 + d0 * k * TRACK, y }, { x: s1 + d1 * k * TRACK, y }, { x: s1 + d1 * k * TRACK, y: p1.y }, p1]);
  }
  return out;
}

/** 후보 경로가 모두 막혔을 때만 쓰는 격자 탐색 (장애물 가장자리로 만든 격자 위의 최단 경로) */
function search(p0: Point, side0: Side, p1: Point, side1: Side, walls: Rect[]): Point[] | null {
  const step = (p: Point, side: Side): Point => (flat(side) ? { x: p.x + sign(side) * STUB, y: p.y } : { x: p.x, y: p.y + sign(side) * STUB });
  const s = step(p0, side0), t = step(p1, side1);
  const xs = [...new Set([s.x, t.x, ...walls.flatMap((w) => [w.x - CLEAR, w.x + w.w + CLEAR])])].sort((a, b) => a - b);
  const ys = [...new Set([s.y, t.y, ...walls.flatMap((w) => [w.y - CLEAR, w.y + w.h + CLEAR])])].sort((a, b) => a - b);
  const W = xs.length, H = ys.length;
  const start = ys.indexOf(s.y) * W + xs.indexOf(s.x), goal = ys.indexOf(t.y) * W + xs.indexOf(t.x);
  const dist = new Float64Array(W * H * 2).fill(Infinity), prev = new Int32Array(W * H * 2).fill(-1);
  const heap: [number, number][] = [];
  const push = (cost: number, state: number) => {
    let i = heap.push([cost, state]) - 1;
    while (i > 0) { const up = (i - 1) >> 1; if (heap[up][0] <= heap[i][0]) break; [heap[up], heap[i]] = [heap[i], heap[up]]; i = up; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  const guess = (cell: number) => Math.abs(xs[cell % W] - xs[goal % W]) + Math.abs(ys[(cell / W) | 0] - ys[(goal / W) | 0]);
  const first = start * 2 + (flat(side0) ? 0 : 1);
  dist[first] = 0; push(guess(start), first);
  while (heap.length) {
    const [, state] = pop();
    const cell = state >> 1, dir = state & 1;
    if (cell === goal) {
      const points: Point[] = [p1];
      for (let cur = state; cur !== -1; cur = prev[cur]) points.push({ x: xs[(cur >> 1) % W], y: ys[((cur >> 1) / W) | 0] });
      return simplify([...points, p0].reverse());
    }
    const cx = cell % W, cy = (cell / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nextDir = dx ? 0 : 1, next = (ny * W + nx) * 2 + nextDir;
      const cost = dist[state] + Math.abs(xs[nx] - xs[cx]) + Math.abs(ys[ny] - ys[cy]) + (nextDir === dir ? 0 : BEND);
      if (cost >= dist[next]) continue;
      const a = { x: xs[cx], y: ys[cy] }, b = { x: xs[nx], y: ys[ny] };
      if (walls.some((w) => crosses(a, b, w))) continue;
      dist[next] = cost; prev[next] = state; push(cost + guess(ny * W + nx), next);
    }
  }
  return null;
}

function sidePairs(a: Rect, b: Rect): [Side, Side, number][] {
  if (inside(a, b) || inside(b, a)) return (['left', 'right', 'top', 'bottom'] as Side[]).map((s, i) => [s, s, i]);
  const right = b.x - (a.x + a.w), left = a.x - (b.x + b.w), down = b.y - (a.y + a.h), up = a.y - (b.y + b.h);
  // 두 상자가 더 멀리 떨어진 방향의 면을 먼저 쓴다
  const sideways = Math.max(right, left) >= Math.max(down, up);
  const other = 60;
  return [
    ['right', 'left', right >= 0 && sideways ? 0 : other],
    ['left', 'right', left >= 0 && sideways ? 0 : other],
    ['bottom', 'top', down >= 0 && !sideways ? 0 : other],
    ['top', 'bottom', up >= 0 && !sideways ? 0 : other],
    ['right', 'right', other * 2], ['left', 'left', other * 2], ['bottom', 'bottom', other * 2], ['top', 'top', other * 2],
  ];
}

type RouteCache = { key: string; routes: Map<string, Point[]>; boxes: Map<string, Rect> };
let last: RouteCache | null = null;

const same = (a?: Rect, b?: Rect) => Boolean(a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

/**
 * routeEdges와 같지만, 상자와 관계가 그대로면(선택·강조만 바뀐 경우) 직전 결과를 다시 쓴다.
 * dragging이면 끌고 있는 상자에 붙은 선만 다시 구한다. 놓으면 전체를 다시 구한다.
 */
export function cachedRoutes(edges: RouteEdge[], boxes: Map<string, Rect>, solid: Set<string>, dragging = false): Map<string, Point[]> {
  const key = `${dragging ? 'drag|' : ''}${edges.map((e) => `${e.id}>${e.source}>${e.target}`).join()}|${[...boxes].map(([id, r]) => `${id}:${r.x},${r.y},${r.w},${r.h},${solid.has(id) ? 1 : 0}`).join()}`;
  if (last?.key === key) return last.routes;
  const before = last;
  const kept = dragging && before ? edges.filter((e) => before.routes.has(e.id) && same(before.boxes.get(e.source), boxes.get(e.source)) && same(before.boxes.get(e.target), boxes.get(e.target))) : [];
  const keep = new Set(kept.map((e) => e.id));
  const routes = routeEdges(keep.size ? edges.filter((e) => !keep.has(e.id)) : edges, boxes, solid);
  for (const id of keep) routes.set(id, before!.routes.get(id)!);
  last = { key, routes, boxes };
  return routes;
}

/** 모든 관계의 경로. boxes는 절대 좌표 상자, solid는 선이 지나가면 안 되는 상자 id (컨테이너가 아닌 노드) */
export function routeEdges(edges: RouteEdge[], boxes: Map<string, Rect>, solid: Iterable<string>): Map<string, Point[]> {
  const routes = new Map<string, Point[]>();
  const walls = [...solid].flatMap((id) => (boxes.has(id) ? [{ id, r: boxes.get(id)! }] : []));
  const used: Segment[] = [];
  const pairOf = (e: RouteEdge) => [e.source, e.target].sort().join('>');
  const total = new Map<string, number>(), nth = new Map<string, number>();
  for (const e of edges) total.set(pairOf(e), (total.get(pairOf(e)) ?? 0) + 1);
  for (const edge of edges) {
    const a = boxes.get(edge.source), b = boxes.get(edge.target);
    if (!a || !b) continue;
    if (edge.source === edge.target) {
      const x = a.x + a.w, y = a.y + a.h / 2;
      routes.set(edge.id, [{ x, y }, { x: x + 24, y }, { x: x + 24, y: a.y - 16 }, { x: x - 24, y: a.y - 16 }, { x: x - 24, y: a.y }]);
      continue;
    }
    const pairKey = pairOf(edge), index = nth.get(pairKey) ?? 0;
    nth.set(pairKey, index + 1);
    const shift = (index - (total.get(pairKey)! - 1) / 2) * PAIR_GAP;
    const nested = inside(a, b) ? 'source' : inside(b, a) ? 'target' : null;
    // 양 끝 상자도 벽이다. 다만 한쪽이 다른 쪽을 감싸면 바깥 상자는 뺀다
    const blocks = walls.filter((w) => w.id !== edge.source && w.id !== edge.target).map((w) => w.r);
    if (nested !== 'source') blocks.push(a);
    if (nested !== 'target') blocks.push(b);
    let best: Point[] | null = null, bestCost = Infinity;
    let pair: [Side, Side] = ['right', 'left'];
    const pairs = sidePairs(a, b);
    const reach = Math.abs(a.x + a.w / 2 - b.x - b.w / 2) + Math.abs(a.y + a.h / 2 - b.y - b.h / 2);
    for (const around of [false, true]) for (const [s0, s1, penalty] of pairs) {
      // 곧은 길이 괜찮으면 돌아가는 길은 보지 않는다
      if (penalty >= bestCost || (around && bestCost < reach + 300)) continue;
      const p0 = port(a, s0, shift), p1 = port(b, s1, shift);
      const d0 = sign(s0) * (nested === 'source' ? -1 : 1), d1 = sign(s1) * (nested === 'target' ? -1 : 1);
      const list = flat(s0)
        ? (around ? detours(p0, d0, p1, d1, blocks) : direct(p0, d0, p1, d1))
        : (around ? detours(turn(p0), d0, turn(p1), d1, blocks.map(turnRect)) : direct(turn(p0), d0, turn(p1), d1)).map((path) => path.map(turn));
      for (const path of list) {
        const clean = simplify(path);
        const cost = penalty + pathCost(clean, blocks, used, edge, bestCost - penalty);
        if (cost < bestCost) { best = clean; bestCost = cost; pair = [s0, s1]; }
      }
    }
    if (bestCost >= HIT && !nested) {
      for (const [s0, s1] of [pair, ...pairs.slice(0, 4).map(([x, y]) => [x, y] as [Side, Side])]) {
        const found = search(port(a, s0, shift), s0, port(b, s1, shift), s1, blocks);
        const cost = found ? pathCost(found, blocks, used, edge, bestCost) : Infinity;
        if (cost < bestCost) { best = found; bestCost = cost; }
        if (bestCost < HIT) break;
      }
    }
    if (!best) continue;
    routes.set(edge.id, best);
    for (let i = 1; i < best.length; i++) used.push({ a: best[i - 1], b: best[i], from: edge.source, to: edge.target });
  }
  return routes;
}

/** 경로 길이의 t(0~1) 지점 */
export function pointOnPath(points: Point[], t: number): Point {
  const lengths = points.slice(1).map((p, i) => Math.abs(p.x - points[i].x) + Math.abs(p.y - points[i].y));
  let rest = lengths.reduce((a, b) => a + b, 0) * t;
  for (let i = 0; i < lengths.length; i++) {
    if (rest <= lengths[i] && lengths[i] > 0) {
      const k = rest / lengths[i];
      return { x: points[i].x + (points[i + 1].x - points[i].x) * k, y: points[i].y + (points[i + 1].y - points[i].y) * k };
    }
    rest -= lengths[i];
  }
  return points.at(-1)!;
}

/** 모서리를 살짝 둥글린 SVG 경로 */
export function roundedPath(points: Point[], radius = 6): string {
  if (!points.length) return '';
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, p, b] = [points[i - 1], points[i], points[i + 1]];
    const la = Math.hypot(p.x - a.x, p.y - a.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    const r = Math.min(radius, la / 2, lb / 2);
    if (!r) continue;
    d += ` L${p.x + ((a.x - p.x) / la) * r},${p.y + ((a.y - p.y) / la) * r} Q${p.x},${p.y} ${p.x + ((b.x - p.x) / lb) * r},${p.y + ((b.y - p.y) / lb) * r}`;
  }
  const end = points.at(-1)!;
  return `${d} L${end.x},${end.y}`;
}

/** 아래쪽 면에서 드나드는 끝을 실제로 그려진 상자 아래 테두리로 옮긴다. 다음 꺾임을 넘지 않는 만큼만 */
export function fitEnds(points: Point[], sourceBottom?: number, targetBottom?: number): Point[] {
  const fit = (end: Point, next: Point, bottom?: number): Point => (
    bottom !== undefined && Math.abs(end.x - next.x) < 0.01 && next.y > end.y && Math.abs(bottom - end.y) < 80 && bottom < next.y ? { x: end.x, y: bottom } : end);
  if (points.length < 2) return points;
  const out = [...points];
  out[0] = fit(points[0], points[1], sourceBottom);
  out[out.length - 1] = fit(points.at(-1)!, points.at(-2)!, targetBottom);
  return out;
}
