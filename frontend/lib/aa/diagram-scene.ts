// 구성도 한 장을 도형 목록으로 바꾼다 (순수 계산). SVG·PNG·PPTX가 모두 이 목록을 그린다.
// 위치·선 경로·글자는 캔버스와 같은 계산(graph-mapper)을 쓰고, 고른 표시·경고·노트 개수 같은 화면용 표시는 넣지 않는다.
import { CATEGORY_COLOR, containerKind, containerLook, typeMeta } from '../../components/aa/studio/palette-meta.ts';
import type { ArchitectureModel, TypeRegistry } from './architecture-types';
import type { EdgeMark } from './boundary';
import type { DetailLevel } from './detail-level';
import { LABEL_BOX, NODE_LINE, NODE_WIDTH, componentSize, nameLines, subLines, textWidth, wrapText, type Rect } from './diagram-geometry.ts';
import { edgeLook } from './edge-look.ts';
import { pointOnPath, type Point } from './edge-routes.ts';
import { toFlow, type ComponentNodeData, type ContainerNodeData, type GroupNodeData, type NoteNodeData } from './graph-mapper.ts';
import type { RelationLayer } from './ops-relations';

/** 색 토큰 이름(--text 등) → 실제 색(#rrggbb). 내보낸 파일에는 토큰이 없으므로 미리 바꿔 넣는다 */
export type Palette = Record<string, string>;
export type SceneIcon = { name: string; color: string; x: number; y: number; size: number };
export type SceneText = { text: string; x: number; y: number; size: number; bold?: boolean; color: string; anchor?: 'start' | 'middle' | 'end' };
/** PPTX에서 상자 안에 넣어 그대로 고칠 수 있게 하는 문단. 그림에 줄을 나눠 그린 것과 같은 내용이다 */
export type SceneParagraph = { runs: { text: string; bold?: boolean; color: string }[]; size: number; line: number; indent?: number; before?: number };
export type SceneTag = Rect & { text: string; color: string; align: 'left' | 'right' | 'center'; fill?: string; stroke?: string };
export type SceneBox = Rect & {
  id: string; role: 'component' | 'container' | 'group' | 'note';
  fill: { color: string; alpha: number }; stroke: string; strokeWidth: number; dash?: string;
  icons: SceneIcon[]; texts: SceneText[]; paragraphs: SceneParagraph[]; tags: SceneTag[]; pad: { x: number; y: number };
};
export type SceneLabel = Rect & { fill: string; stroke: string; icons: SceneIcon[]; texts: SceneText[]; paragraphs: SceneParagraph[]; padLeft: number };
export type SceneLine = { id: string; source: string; target: string; points: Point[]; color: string; width: number; dash?: string; label?: SceneLabel };
export type Scene = { bounds: Rect; boxes: SceneBox[]; lines: SceneLine[] };

export type SceneOptions = {
  palette: Palette; level: DetailLevel; registry?: TypeRegistry | null;
  marks?: Map<string, EdgeMark>; hiddenLayers?: ReadonlySet<RelationLayer>; notes?: boolean;
};

const MARGIN = 32;
const NOTE = { width: 200, padX: 10, padY: 8, line: 18, min: 64 };
/** 글자 줄 안에서 기준선(baseline)까지의 거리 */
const baseline = (line: number, size: number) => line / 2 + size * 0.36;

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
/** 두 색을 섞는다. percent는 a의 비율 */
export function mix(a: string, b: string, percent: number): string {
  const at = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => hex((at(a, i) * percent + at(b, i) * (100 - percent)) / 100)).join('')}`;
}

/** 폭을 넘는 글자를 …로 줄인다 */
function clip(text: string, width: number, size: number): string {
  if (textWidth(text, size) <= width) return text;
  let out = '';
  for (const ch of text) { if (textWidth(`${out}${ch}…`, size) > width) break; out += ch; }
  return out ? `${out}…` : '';
}

/** 이름표가 가로 구간을 다 덮어 선과 화살표가 보이지 않게 되는가. 그러면 선 위로 올린다 */
const hides = (points: Point[], p: Point, width: number) => points.slice(1).some((b, i) => {
  const a = points[i];
  return Math.abs(a.y - b.y) < 0.01 && Math.abs(a.y - p.y) < 0.01 && Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.abs(a.x - b.x) < width + 32;
});

const wrapLines = (text: string, width: number, size: number) => text.split('\n').flatMap((line) => (line.trim() ? wrapText(line, width, size) : ['']));

export function buildScene(model: ArchitectureModel, viewId: string, { palette, level, registry = null, marks, hiddenLayers, notes = true }: SceneOptions): Scene {
  const color = (token: string): string => palette[token.replace(/^var\(|\)$/g, '')] ?? palette['--text'];
  const flow = toFlow(model, viewId, new Set(), new Map(), marks, null, hiddenLayers, { level, registry });
  const at = new Map<string, Point>();
  const boxes: SceneBox[] = [];

  for (const n of flow.nodes) {
    const parent = n.parentId ? at.get(n.parentId) : undefined;
    const x = n.position.x + (parent?.x ?? 0), y = n.position.y + (parent?.y ?? 0);
    at.set(n.id, { x, y });

    if (n.type === 'component') {
      const d = n.data as ComponentNodeData;
      const icon = typeMeta(d.type, registry);
      const texts: SceneText[] = [], paragraphs: SceneParagraph[] = [];
      let top = y + 11;
      const add = (lines: string[], text: string, o: { size: number; line: number; bold?: boolean; color: string; indent?: number; before?: number }) => {
        top += o.before ?? 0;
        for (const line of lines) { texts.push({ text: line, x: x + 13 + (o.indent ?? 0), y: top + baseline(o.line, o.size), size: o.size, bold: o.bold, color: o.color }); top += o.line; }
        paragraphs.push({ runs: [{ text, bold: o.bold, color: o.color }], size: o.size, line: o.line, indent: o.indent, before: o.before });
      };
      const sub = { size: 12, line: NODE_LINE.sub, before: NODE_LINE.gap };
      add(nameLines(d.name), d.name, { size: 13, line: NODE_LINE.name, bold: true, color: color('--text'), indent: 22 });
      if (!d.brief) { const text = d.technology || d.type; add(subLines(text), text, { ...sub, color: color('--text-secondary') }); }
      if (d.aiSuggested) add(['AI 제안'], 'AI 제안', { ...sub, color: color('--warning') });
      for (const line of d.specs ?? []) add(subLines(line), line, { ...sub, color: color('--text') });
      const { height } = componentSize(d.name, d.brief ? '' : d.technology || d.type, (d.aiSuggested ? 1 : 0) + (d.specs ?? []).reduce((sum, line) => sum + subLines(line).length, 0));
      boxes.push({
        id: n.id, role: 'component', x, y, w: NODE_WIDTH, h: height, fill: { color: color('--surface'), alpha: 1 }, stroke: color('--border-strong'), strokeWidth: 1, dash: d.outside ? '4 3' : undefined,
        icons: [{ name: icon.icon, color: color(CATEGORY_COLOR[icon.category] ?? '--text-muted'), x: x + 13, y: y + 12, size: 16 }], texts, paragraphs, pad: { x: 13, y: 11 },
        tags: d.outside ? [{ x: x + 10, y: y + height - 5, w: 40, h: 20, text: '바깥', align: 'center', color: color('--text-secondary'), fill: color('--surface'), stroke: color('--border-strong') }] : [],
      });
    } else if (n.type === 'container') {
      const d = n.data as ContainerNodeData, w = n.width ?? 0, h = n.height ?? 0;
      const icon = typeMeta(d.type, registry), look = containerLook(d, icon.category);
      const kind = d.brief ? '' : containerKind(d);
      const summary = d.summary ?? '';
      const onTop = Boolean(summary) && textWidth(`${d.name}${kind}${summary}`, 12) + 70 <= w;
      const room = w - 20 - 22 - (onTop ? textWidth(summary, 12) + 12 : 0);
      const name = clip(d.name, room, 12);
      const kindText = clip(kind, room - textWidth(name, 12) - 6, 12);
      const line = y + 6 + baseline(18, 12);
      const texts: SceneText[] = [{ text: name, x: x + 32, y: line, size: 12, bold: true, color: color('--text') }];
      if (kindText) texts.push({ text: kindText, x: x + 32 + textWidth(name, 12) + 6, y: line, size: 12, color: color('--text-muted') });
      const tags: SceneTag[] = [];
      if (summary) {
        const text = clip(summary, w - 20, 12), width = Math.min(w - 20, textWidth(text, 12) + 8);
        tags.push(onTop ? { x: x + w - 10 - width, y: y + 6, w: width, h: 18, text, align: 'right', color: color('--text-secondary') }
          : { x: x + 10, y: y + h - 22, w: w - 20, h: 18, text, align: 'left', color: color('--text-secondary') });
      }
      boxes.push({
        id: n.id, role: 'container', x, y, w, h, fill: { color: color(look.fill.color), alpha: look.fill.percent / 100 }, stroke: color(look.border), strokeWidth: look.borderWidth, dash: look.dashed ? '5 4' : undefined,
        icons: [{ name: icon.icon, color: color(look.color), x: x + 10, y: y + 7, size: 16 }], texts, tags, pad: { x: 10, y: 6 },
        paragraphs: [{ runs: [{ text: name, bold: true, color: color('--text') }, ...(kindText ? [{ text: `  ${kindText}`, color: color('--text-muted') }] : [])], size: 12, line: 18, indent: 22 }],
      });
    } else if (n.type === 'group') {
      const w = n.width ?? 0, h = n.height ?? 0, label = clip((n.data as GroupNodeData).label || 'Boundary', w - 20, 12);
      boxes.push({
        id: n.id, role: 'group', x, y, w, h, fill: { color: color('--surface'), alpha: 1 }, stroke: color('--border-strong'), strokeWidth: 1.5, dash: '5 4', icons: [], tags: [], pad: { x: 10, y: 6 },
        texts: [{ text: label, x: x + 10, y: y + 6 + baseline(18, 12), size: 12, bold: true, color: color('--text-secondary') }],
        paragraphs: [{ runs: [{ text: label, bold: true, color: color('--text-secondary') }], size: 12, line: 18 }],
      });
    } else if (notes) {
      const note = (n.data as NoteNodeData).text;
      const lines = wrapLines(note, NOTE.width - NOTE.padX * 2 - 2, 12);
      boxes.push({
        id: n.id, role: 'note', x, y, w: NOTE.width, h: Math.max(NOTE.min, lines.length * NOTE.line + NOTE.padY * 2 + 2), icons: [], tags: [], pad: { x: NOTE.padX + 1, y: NOTE.padY + 1 },
        fill: { color: mix(color('--warning'), color('--surface'), 12), alpha: 1 }, stroke: mix(color('--warning'), color('--surface'), 45), strokeWidth: 1,
        texts: lines.map((text, i) => ({ text, x: x + NOTE.padX + 1, y: y + NOTE.padY + 1 + i * NOTE.line + baseline(NOTE.line, 12), size: 12, color: color('--text') })),
        paragraphs: note.split('\n').map((text) => ({ runs: [{ text, color: color('--text') }], size: 12, line: NOTE.line })),
      });
    }
  }

  const lines: SceneLine[] = flow.edges.flatMap((e) => {
    const points = e.data?.path;
    if (!points || e.hidden) return [];
    const look = edgeLook(e.data);
    const stroke = color(look.color), mark = e.data?.mark;
    const text = e.data?.text ?? '', cls = look.dataColor ? mark?.dataClass ?? '' : '';
    const line: SceneLine = { id: e.id, source: e.source, target: e.target, points, color: stroke, width: look.width, dash: look.dash };
    if (!text && !cls && !mark?.boundary) return [line];

    // 방패(경계) + 글자 + 데이터 등급을 한 줄에. 글자가 길면 글자만 줄을 나눈다
    const shield = mark?.boundary ? 12 : 0, maybe = mark?.boundary === 'possible' ? '?' : '';
    const left = shield ? shield + (maybe ? textWidth(maybe, 12) : 0) + (text || cls ? 4 : 0) : 0;
    const right = cls ? textWidth(cls, 12) + (text ? 4 : 0) : 0;
    const wrapped = text ? wrapText(text, Math.max(100, LABEL_BOX.maxWidth - LABEL_BOX.padX * 2 - 2 - left - right), 12) : [];
    const middle = Math.max(0, ...wrapped.map((l) => textWidth(l, 12)));
    const w = Math.ceil(left + middle + right) + LABEL_BOX.padX * 2 + 2, h = Math.max(1, wrapped.length) * LABEL_BOX.line + LABEL_BOX.padY * 2 + 2;
    const spot = e.data?.spot ?? { t: 0.5, dy: 0 }, p = pointOnPath(points, spot.t);
    const x = p.x - w / 2, y = p.y + (hides(points, p, w) ? -h / 2 - 4 : spot.dy) - h / 2, x0 = x + LABEL_BOX.padX + 1, center = y + h / 2 + 12 * 0.36;
    const plain = color('--text-secondary');
    line.label = {
      x, y, w, h, fill: color('--surface'), stroke: look.dataColor ? color(look.dataColor) : color('--border'), padLeft: LABEL_BOX.padX + (shield ? shield + 2 : 0),
      icons: shield ? [{ name: 'shield', color: plain, x: x0, y: y + h / 2 - 6, size: 12 }] : [],
      texts: [
        ...(maybe ? [{ text: maybe, x: x0 + shield, y: center, size: 12, color: plain }] : []),
        ...wrapped.map((t, i): SceneText => ({ text: t, x: x0 + left + middle / 2, y: y + 2 + i * LABEL_BOX.line + baseline(LABEL_BOX.line, 12), size: 12, color: plain, anchor: 'middle' })),
        ...(cls ? [{ text: cls, x: x0 + left + middle + (text ? 4 : 0), y: center, size: 12, color: color(look.dataColor!) }] : []),
      ],
      paragraphs: [{ size: 12, line: LABEL_BOX.line, runs: [...(maybe || text ? [{ text: [maybe, text].filter(Boolean).join(' '), color: plain }] : []), ...(cls ? [{ text: maybe || text ? ` ${cls}` : cls, color: color(look.dataColor!) }] : [])] }],
    };
    return [line];
  });

  const rects: Rect[] = [...boxes, ...boxes.flatMap((b) => b.tags), ...lines.flatMap((l) => [...(l.label ? [l.label] : []), ...l.points.map((p) => ({ ...p, w: 0, h: 0 }))])];
  if (!rects.length) return { bounds: { x: 0, y: 0, w: 0, h: 0 }, boxes, lines };
  const x = Math.floor(Math.min(...rects.map((r) => r.x))) - MARGIN, y = Math.floor(Math.min(...rects.map((r) => r.y))) - MARGIN;
  return { bounds: { x, y, w: Math.ceil(Math.max(...rects.map((r) => r.x + r.w))) + MARGIN - x, h: Math.ceil(Math.max(...rects.map((r) => r.y + r.h))) + MARGIN - y }, boxes, lines };
}

/** 이 그림에 쓰인 아이콘 이름 */
export const sceneIcons = (scene: Scene): SceneIcon[] => [...scene.boxes.flatMap((b) => b.icons), ...scene.lines.flatMap((l) => l.label?.icons ?? [])];

/** 그리는 순서: 상자(계정·그룹) → 선 → 컴포넌트·메모 → 선 이름 */
export const isBackdrop = (box: SceneBox) => box.role === 'container' || box.role === 'group';
