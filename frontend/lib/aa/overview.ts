// Project Overview (Sprint 3 Step 4) 순수 계산. React·네트워크 import 없음 — node --test로 바로 검증한다.
// 미니 캔버스는 모델을 읽기만 한다. 입력 모델을 바꾸지 않는다.
// 다른 lib 모듈은 .ts 확장자를 붙여 import한다 (node --test가 확장자 없는 import를 풀지 못함).
import type { ArchitectureModel, Requirement, View } from './architecture-types';
import { isAiSuggested } from './ai-suggestion.ts';
import { componentSize, placeLabels, straightPoint, textWidth } from './diagram-geometry.ts';

// model-ops.absolutePosition과 같은 규칙: parentId를 따라 상대 좌표를 더한다 (순환은 한 번만)
function absolutePosition(view: View, nodeId: string) {
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  let x = 0, y = 0;
  const seen = new Set<string>();
  let cur = byId.get(nodeId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    x += cur.position.x;
    y += cur.position.y;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return { x, y };
}

// Studio 노드 크기와 맞춘 근사치 (NoteNode 200×64). 컴포넌트는 이름 줄 수에 따라 달라진다
const SIZE = { note: { w: 200, h: 64 } } as const;
const PAD = 24;

export type MiniBox = { id: string; kind: 'component' | 'group' | 'note'; x: number; y: number; w: number; h: number; label: string; sub?: string; aiSuggested?: boolean };
/** a·b는 양 끝 상자의 id */
export type MiniLine = { id: string; a: string; b: string; x1: number; y1: number; x2: number; y2: number; label?: string; labelX?: number; labelY?: number };
export type MiniCanvas = { boxes: MiniBox[]; lines: MiniLine[]; viewBox: { x: number; y: number; w: number; h: number } };

/** Logical View를 읽기 전용 SVG로 그릴 좌표. 노드가 없으면 null */
export function miniCanvasLayout(model: ArchitectureModel | null | undefined, viewId = 'view_logical'): MiniCanvas | null {
  const view = model?.views.find((entry) => entry.id === viewId);
  if (!model || !view || !view.nodes.length) return null;

  const boxes: MiniBox[] = [];
  const byComponent = new Map<string, MiniBox>();
  for (const node of view.nodes) {
    const { x, y } = absolutePosition(view, node.id);
    if (node.kind === 'group') {
      boxes.push({ id: node.id, kind: 'group', x, y, w: node.width ?? 360, h: node.height ?? 240, label: node.label || 'Boundary' });
    } else if (node.kind === 'note') {
      boxes.push({ id: node.id, kind: 'note', x, y, ...SIZE.note, label: (node.text ?? '').split('\n')[0].slice(0, 40) });
    } else {
      const component = node.componentId ? model.components[node.componentId] : undefined;
      if (!component) continue;
      // 배치안의 컨테이너(환경·구역·플랫폼·VM)는 크기가 있는 상자 → 그룹처럼 그린다
      const sub = component.technology || component.type;
      const ai = isAiSuggested(component);
      const size = componentSize(component.name, sub, ai ? 1 : 0);
      const box: MiniBox = node.width && node.height
        ? { id: node.id, kind: 'group', x, y, w: node.width, h: node.height, label: component.name }
        : { id: node.id, kind: 'component', x, y, w: size.width, h: size.height, label: component.name, sub, ...(ai ? { aiSuggested: true } : {}) };
      boxes.push(box);
      byComponent.set(component.id, box);
    }
  }
  // 그룹을 먼저 그려 다른 노드 아래에 깔리게 한다
  boxes.sort((a, b) => Number(b.kind === 'group') - Number(a.kind === 'group'));

  const lines: MiniLine[] = [];
  for (const edge of view.edges) {
    const relation = model.relations[edge.relationId];
    const from = relation && byComponent.get(relation.from);
    const to = relation && byComponent.get(relation.to);
    if (!from || !to) continue;
    lines.push({ id: edge.id, a: from.id, b: to.id, x1: from.x + from.w, y1: from.y + from.h / 2, x2: to.x, y2: to.y + to.h / 2, label: relation.protocol === 'Other' ? undefined : relation.protocol });
  }

  const spots = placeLabels(lines.filter((l) => l.label).map((l) => ({
    id: l.id, from: { x: l.x1, y: l.y1 }, to: { x: l.x2, y: l.y2 }, width: textWidth(l.label!, 10) + 8, height: 14,
  })), boxes.filter((b) => b.kind !== 'group'), straightPoint);
  for (const l of lines) {
    const spot = spots.get(l.id);
    if (!spot) continue;
    const p = straightPoint({ x: l.x1, y: l.y1 }, { x: l.x2, y: l.y2 }, spot.t);
    l.labelX = Math.round(p.x);
    l.labelY = Math.round(p.y + spot.dy);
  }

  if (!boxes.length) return null;
  return { boxes, lines, viewBox: boundsOf(boxes) };
}

function boundsOf(boxes: MiniBox[]) {
  const minX = Math.min(...boxes.map((b) => b.x)) - PAD;
  const minY = Math.min(...boxes.map((b) => b.y)) - PAD;
  const maxX = Math.max(...boxes.map((b) => b.x + b.w)) + PAD;
  const maxY = Math.max(...boxes.map((b) => b.y + b.h)) + PAD;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** 지금 그림에 예전 그림에만 있던 상자와 선을 예전 자리에 더한다. 돌려주는 removed는 더한 것의 id */
export function withRemoved(now: MiniCanvas | null, before: MiniCanvas | null): { layout: MiniCanvas | null; removed: Set<string> } {
  if (!before) return { layout: now, removed: new Set() };
  const has = new Set([...(now?.boxes ?? []), ...(now?.lines ?? [])].map((x) => x.id));
  const goneBoxes = before.boxes.filter((b) => !has.has(b.id)), goneLines = before.lines.filter((l) => !has.has(l.id));
  // 지운 것을 먼저 그려 지금 있는 것이 위에 보이게 한다
  const boxes = [...goneBoxes, ...(now?.boxes ?? [])];
  if (!boxes.length) return { layout: now, removed: new Set() };
  const at = new Map(boxes.map((b) => [b.id, b]));
  // 남은 노드가 자리를 옮겼을 수 있어 선은 지금 상자에 맞춰 다시 잇는다
  const lines = goneLines.flatMap((l) => {
    const a = at.get(l.a), b = at.get(l.b);
    return a && b ? [{ id: l.id, a: l.a, b: l.b, x1: a.x + a.w, y1: a.y + a.h / 2, x2: b.x, y2: b.y + b.h / 2 }] : [];
  });
  return { layout: { boxes, lines: [...lines, ...(now?.lines ?? [])], viewBox: boundsOf(boxes) }, removed: new Set([...goneBoxes, ...lines].map((x) => x.id)) };
}

/** 활성 NFR 중 Draft의 어느 컴포넌트·관계에도 연결되지 않은 개수 */
export function unmappedNfrCount(model: ArchitectureModel | null | undefined, requirements: Requirement[]): number {
  const linked = new Set<string>();
  for (const item of [...Object.values(model?.components ?? {}), ...Object.values(model?.relations ?? {})]) {
    if (Array.isArray(item.requirementIds)) item.requirementIds.forEach((id) => linked.add(id.toLowerCase()));
  }
  return requirements.filter((entry) => entry.kind === 'nfr' && entry.status === 'active' && !linked.has(entry.id.toLowerCase())).length;
}
