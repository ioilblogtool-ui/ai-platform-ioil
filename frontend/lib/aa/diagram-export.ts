// 도형 목록(diagram-scene)을 SVG 글과 캔버스(PNG)로 그린다. 두 그림이 같도록 순서와 값을 한곳에서 정한다.
import type { Scene, SceneBox, SceneIcon, SceneLabel, SceneLine, SceneTag, SceneText } from './diagram-scene.ts';
import { isBackdrop } from './diagram-scene.ts';
import { roundedPath, type Point } from './edge-routes.ts';
import { PAGE_NUMBER, sceneSpot, SLIDE, TITLE, TITLE_SIZE, type Slide, type SlideText } from './slides.ts';

/** 아이콘 이름 → 24×24 좌표의 선 경로. 화면에서 Icon을 그려 읽은 값이다 */
export type IconPaths = Map<string, string>;
export const SVG_FONT = "Pretendard, 'Pretendard Variable', 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";

/** SVG 도형 요소 하나를 선 경로로 바꾼다 (Lucide 아이콘이 쓰는 도형 전부) */
export function shapePath(tag: string, attrs: Record<string, string>): string {
  const n = (key: string) => Number(attrs[key] ?? 0);
  const oval = (cx: number, cy: number, rx: number, ry: number) => `M${cx - rx},${cy}a${rx},${ry} 0 1 0 ${rx * 2},0a${rx},${ry} 0 1 0 ${-rx * 2},0z`;
  switch (tag) {
    // 여러 경로를 한 줄로 이어 붙이므로, 상대 좌표로 시작하는 경로는 원점에서 시작하게 한다
    case 'path': return (attrs.d ?? '').trim().replace(/^m/, 'M0 0m');
    case 'line': return `M${n('x1')},${n('y1')}L${n('x2')},${n('y2')}`;
    case 'circle': return oval(n('cx'), n('cy'), n('r'), n('r'));
    case 'ellipse': return oval(n('cx'), n('cy'), n('rx'), n('ry'));
    case 'polyline': case 'polygon': return `M${(attrs.points ?? '').trim()}${tag === 'polygon' ? 'z' : ''}`;
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')], r = Math.min(Number(attrs.rx ?? attrs.ry ?? 0), w / 2, h / 2);
      if (!r) return `M${x},${y}h${w}v${h}h${-w}z`;
      return `M${x + r},${y}h${w - r * 2}a${r},${r} 0 0 1 ${r},${r}v${h - r * 2}a${r},${r} 0 0 1 ${-r},${r}h${-(w - r * 2)}a${r},${r} 0 0 1 ${-r},${-r}v${-(h - r * 2)}a${r},${r} 0 0 1 ${r},${-r}z`;
    }
    default: return '';
  }
}

/** 화살촉과, 화살촉에 가려질 만큼 줄인 선 */
export function arrow(line: Pick<SceneLine, 'points' | 'width'>): { head: Point[]; shaft: Point[] } {
  const end = line.points.at(-1)!, before = line.points.at(-2) ?? end;
  const length = Math.hypot(end.x - before.x, end.y - before.y);
  if (!length) return { head: [], shaft: line.points };
  const ux = (end.x - before.x) / length, uy = (end.y - before.y) / length;
  const size = Math.min(7 + line.width, length), half = size / 2;
  const base = { x: end.x - ux * size, y: end.y - uy * size };
  return { head: [end, { x: base.x - uy * half, y: base.y + ux * half }, { x: base.x + uy * half, y: base.y - ux * half }], shaft: [...line.points.slice(0, -1), base] };
}

// XML에 넣을 수 없는 제어 문자는 뺀다
export const xml = (text: string) => text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n: number) => String(Math.round(n * 100) / 100);

type Rectish = { x: number; y: number; w: number; h: number };
type Pen = {
  rect(r: Rectish, radius: number, o: { fill?: string; alpha?: number; stroke?: string; width?: number; dash?: string }): void;
  path(d: string, o: { stroke: string; width: number; dash?: string }): void;
  polygon(points: Point[], fill: string): void;
  text(t: SceneText): void;
  icon(i: SceneIcon): void;
};

function paint(scene: Scene, pen: Pen) {
  const tag = (t: SceneTag) => {
    if (t.fill) pen.rect(t, 8, { fill: t.fill, stroke: t.stroke, width: 1, dash: '4 3' });
    const x = t.align === 'left' ? t.x : t.align === 'right' ? t.x + t.w : t.x + t.w / 2;
    pen.text({ text: t.text, x, y: t.y + t.h / 2 + 12 * 0.36, size: 12, color: t.color, anchor: t.align === 'left' ? 'start' : t.align === 'right' ? 'end' : 'middle' });
  };
  const box = (b: SceneBox) => {
    pen.rect(b, 8, { fill: b.fill.color, alpha: b.fill.alpha, stroke: b.stroke, width: b.strokeWidth, dash: b.dash });
    b.icons.forEach(pen.icon); b.texts.forEach(pen.text); b.tags.forEach(tag);
  };
  const label = (l: SceneLabel) => { pen.rect(l, 4, { fill: l.fill, stroke: l.stroke, width: 1 }); l.icons.forEach(pen.icon); l.texts.forEach(pen.text); };
  scene.boxes.filter(isBackdrop).forEach(box);
  for (const line of scene.lines) {
    const { head, shaft } = arrow(line);
    pen.path(roundedPath(shaft), { stroke: line.color, width: line.width, dash: line.dash });
    if (head.length) pen.polygon(head, line.color);
  }
  scene.boxes.filter((b) => !isBackdrop(b)).forEach(box);
  for (const line of scene.lines) if (line.label) label(line.label);
}

export function sceneToSvg(scene: Scene, icons: IconPaths, { background, title }: { background?: string; title: string }): string {
  const { x, y, w, h } = scene.bounds, out: string[] = [];
  const dashed = (dash?: string) => (dash ? ` stroke-dasharray="${dash}"` : '');
  paint(scene, {
    rect: (r, radius, o) => out.push(`<rect x="${num(r.x)}" y="${num(r.y)}" width="${num(r.w)}" height="${num(r.h)}" rx="${radius}" fill="${o.fill ?? 'none'}"${o.alpha !== undefined && o.alpha < 1 ? ` fill-opacity="${o.alpha}"` : ''}${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.width}"${dashed(o.dash)}` : ''}/>`),
    path: (d, o) => out.push(`<path d="${d}" fill="none" stroke="${o.stroke}" stroke-width="${o.width}"${dashed(o.dash)}/>`),
    polygon: (points, fill) => out.push(`<polygon points="${points.map((p) => `${num(p.x)},${num(p.y)}`).join(' ')}" fill="${fill}"/>`),
    text: (t) => { if (t.text) out.push(`<text x="${num(t.x)}" y="${num(t.y)}" font-size="${t.size}"${t.bold ? ' font-weight="600"' : ''}${t.anchor && t.anchor !== 'start' ? ` text-anchor="${t.anchor}"` : ''} fill="${t.color}">${xml(t.text)}</text>`); },
    icon: (i) => { const d = icons.get(i.name); if (d) out.push(`<path d="${d}" transform="translate(${num(i.x)} ${num(i.y)}) scale(${(i.size / 24).toFixed(4)})" fill="none" stroke="${i.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`); },
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}" font-family="${xml(SVG_FONT)}" role="img"><title>${xml(title)}</title>${background ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${background}"/>` : ''}${out.join('')}</svg>`;
}

/** 캔버스 한 장에 그린다. scale은 1px당 픽셀 수 */
export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, icons: IconPaths, { scale, background, font }: { scale: number; background?: string; font: string }) {
  const { x, y, w, h } = scene.bounds;
  ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
  ctx.clearRect(x, y, w, h);
  if (background) { ctx.fillStyle = background; ctx.fillRect(x, y, w, h); }
  drawShapes(ctx, scene, icons, font);
}

/** 슬라이드 한 장을 미리 그린다. PPTX와 같은 자리에 놓는다 */
export function drawSlide(ctx: CanvasRenderingContext2D, slide: Slide, page: number, icons: IconPaths, { scale, background, font, text, muted }: { scale: number; background: string; font: string; text: string; muted: string }) {
  const at = (k: number, x: number, y: number) => ctx.setTransform(scale * k, 0, 0, scale * k, x * scale, y * scale);
  at(1, 0, 0);
  ctx.fillStyle = background; ctx.fillRect(0, 0, SLIDE.w, SLIDE.h);
  const write = (t: SlideText, middle = t.y + t.h / 2) => {
    ctx.font = `${t.bold ? 600 : 400} ${t.size}px ${font}`; ctx.fillStyle = t.muted ? muted : text; ctx.textAlign = t.align === 'right' ? 'right' : 'left';
    ctx.fillText(t.text, t.align === 'right' ? t.x + t.w : t.x, middle + t.size * 0.36, t.w);
  };
  const title = slide.titleAt ?? { ...TITLE, size: TITLE_SIZE };
  write({ ...title, text: slide.title, bold: true }, slide.titleAt ? title.y + title.h - title.size * 0.65 : undefined);
  for (const t of slide.texts ?? []) write(t);
  if (slide.numbered) write({ ...PAGE_NUMBER, text: String(page), muted: true, align: 'right' });
  if (slide.scene) { const s = sceneSpot(slide.scene, slide.area); at(s.k, s.x, s.y); drawShapes(ctx, slide.scene, icons, font); }
  if (slide.legend) { at(1, slide.legend.x, slide.legend.y); drawShapes(ctx, slide.legend.scene, icons, font); }
}

function drawShapes(ctx: CanvasRenderingContext2D, scene: Scene, icons: IconPaths, font: string) {
  const stroke = (color: string, width: number, dash?: string) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash ? dash.split(' ').map(Number) : []); };
  paint(scene, {
    rect: (r, radius, o) => {
      ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, radius);
      if (o.fill) { ctx.globalAlpha = o.alpha ?? 1; ctx.fillStyle = o.fill; ctx.fill(); ctx.globalAlpha = 1; }
      if (o.stroke) { stroke(o.stroke, o.width ?? 1, o.dash); ctx.stroke(); }
    },
    path: (d, o) => { stroke(o.stroke, o.width, o.dash); ctx.stroke(new Path2D(d)); },
    polygon: (points, fill) => { ctx.beginPath(); points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); },
    text: (t) => { ctx.font = `${t.bold ? 600 : 400} ${t.size}px ${font}`; ctx.textAlign = t.anchor === 'middle' ? 'center' : t.anchor === 'end' ? 'right' : 'left'; ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y); },
    icon: (i) => drawIcon(ctx, icons.get(i.name), i),
  });
}

export function drawIcon(ctx: CanvasRenderingContext2D, d: string | undefined, { x, y, size, color }: Omit<SceneIcon, 'name'>) {
  if (!d) return;
  ctx.save();
  ctx.translate(x, y); ctx.scale(size / 24, size / 24);
  ctx.setLineDash([]); ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color;
  ctx.stroke(new Path2D(d));
  ctx.restore();
}

const MAX_SIDE = 16000, MAX_AREA = 100e6;
/** 브라우저가 그릴 수 있는 크기를 넘지 않는 배율 */
export const safeScale = ({ w, h }: { w: number; h: number }, scale: number): number =>
  Math.min(scale, MAX_SIDE / Math.max(w, h, 1), Math.sqrt(MAX_AREA / Math.max(w * h, 1)));

/** 파일 이름에 쓸 수 없는 글자를 바꾼다 */
export function exportFilename(parts: string[], ext: string, now = new Date()): string {
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const safe = (s: string) => [...s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, 60).join('').trim();
  return `${[...parts.map(safe).filter(Boolean), day].join('_')}.${ext}`;
}
