// 구성도의 상자 크기와 관계 이름 자리 (순수 계산). 런타임 import 없음.
// 화면을 그리기 전에 쓰므로 글자 폭은 어림한다. ComponentNode·RelationEdge·MiniCanvas가 같은 값을 쓴다.

export type Rect = { x: number; y: number; w: number; h: number };
export type LabelSpot = { t: number; dy: number };
type Point = { x: number; y: number };

export const NODE_WIDTH = 168;
export const NODE_LINE = { name: 18, sub: 16, gap: 3 } as const;
export const LABEL_BOX = { maxWidth: 160, line: 16, padX: 6, padY: 1 } as const;
const NODE_PAD = { x: 12, y: 10 };
const NODE_ICON = 22;       // 아이콘 16 + 간격 6
const NODE_MIN_HEIGHT = 56;

const WIDE = /[ᄀ-ᇿ⺀-鿿가-힯豈-﫿＀-￯]/;
const charWidth = (ch: string, fontSize: number) => fontSize * (WIDE.test(ch) ? 1 : 0.6);
export const textWidth = (text: string, fontSize: number) => [...text].reduce((sum, ch) => sum + charWidth(ch, fontSize), 0);

/** 폭에 맞춰 줄을 나눈다. 띄어쓰기에서 먼저 나누고, 한 단어가 폭보다 길면 글자에서 나눈다 */
export function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, fontSize) <= maxWidth) { line = next; continue; }
    if (line) lines.push(line);
    line = '';
    for (const ch of word) {
      if (line && textWidth(line + ch, fontSize) > maxWidth) { lines.push(line); line = ''; }
      line += ch;
    }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

export const nameLines = (name: string) => wrapText(name, NODE_WIDTH - NODE_PAD.x * 2 - 2 - NODE_ICON, 13);
export const subLines = (sub: string) => wrapText(sub, NODE_WIDTH - NODE_PAD.x * 2 - 2, 12);

/** 컴포넌트 상자 크기. extraLines는 'AI 제안' 같은 한 줄 표시 개수 */
export function componentSize(name: string, sub: string, extraLines = 0): { width: number; height: number } {
  const height = NODE_PAD.y * 2 + 2 + nameLines(name).length * NODE_LINE.name
    + NODE_LINE.gap + subLines(sub).length * NODE_LINE.sub + extraLines * (NODE_LINE.sub + NODE_LINE.gap);
  return { width: NODE_WIDTH, height: Math.max(NODE_MIN_HEIGHT, height) };
}

/** 관계 이름 상자 크기. beside는 이름 옆 표시(방패, 데이터 등급)가 쓰는 폭 — 그만큼 이름의 줄이 늘어난다 */
export function labelSize(text: string, beside = 0): { width: number; height: number } {
  const lines = wrapText(text, LABEL_BOX.maxWidth - LABEL_BOX.padX * 2 - 2 - beside, 12);
  const width = Math.max(...lines.map((l) => textWidth(l, 12))) + beside + LABEL_BOX.padX * 2 + 2;
  return { width: Math.ceil(Math.min(LABEL_BOX.maxWidth, width)), height: lines.length * LABEL_BOX.line + LABEL_BOX.padY * 2 + 2 };
}

/** 오른쪽 손잡이에서 왼쪽 손잡이로 가는 곡선 위의 점. React Flow getBezierPath(곡률 0.25)와 같은 곡선이다 */
export function curvePoint(from: Point, to: Point, t: number): Point {
  const d = to.x - from.x;
  const offset = d >= 0 ? d * 0.5 : 0.25 * 25 * Math.sqrt(-d);
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
  return { x: a * from.x + b * (from.x + offset) + c * (to.x - offset) + e * to.x, y: (a + b) * from.y + (c + e) * to.y };
}
export const straightPoint = (from: Point, to: Point, t: number): Point => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

const SPOTS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82].flatMap((t) => [0, -14, 14, -24, 24].map((dy) => ({ t, dy })));

/** 관계 이름을 선 위에서 옮겨 상자와 다른 이름을 가리지 않게 한다. 빈자리가 없으면 가장 덜 겹치는 곳 */
export function placeLabels(
  labels: { id: string; from: Point; to: Point; width: number; height: number; at?: (t: number) => Point }[], boxes: Rect[], pointAt = curvePoint,
): Map<string, LabelSpot> {
  const placed: Rect[] = [];
  const result = new Map<string, LabelSpot>();
  for (const label of labels) {
    let best = SPOTS[0], bestRect: Rect | null = null, bestCost = Infinity;
    for (const spot of SPOTS) {
      const p = label.at ? label.at(spot.t) : pointAt(label.from, label.to, spot.t);
      const rect = { x: p.x - label.width / 2 - 2, y: p.y + spot.dy - label.height / 2 - 2, w: label.width + 4, h: label.height + 4 };
      const cost = [...boxes, ...placed].reduce((sum, box) => sum + overlap(rect, box), 0) + Math.abs(spot.t - 0.5) * 10 + Math.abs(spot.dy) * 0.2;
      if (cost < bestCost) { best = spot; bestRect = rect; bestCost = cost; }
    }
    placed.push(bestRect!);
    result.set(label.id, best);
  }
  return result;
}
