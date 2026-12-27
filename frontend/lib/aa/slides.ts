// 제안서용 슬라이드 구성 (순수 계산): 표지, 목록, 구성도, 나눈 장, 범례. PPTX 파일과 화면의 미리보기가 같은 결과를 쓴다.
import type { ArchitectureModel, TypeRegistry, View } from './architecture-types';
import type { EdgeMark } from './boundary';
import type { DetailLevel } from './detail-level';
import { viewTitle } from './detail-views.ts';
import { textWidth, type Rect } from './diagram-geometry.ts';
import { buildScene, legendScene, type Palette, type Scene } from './diagram-scene.ts';
import { splitScene } from './diagram-split.ts';
import { isPurpose, purposeCounts, PURPOSE_LABEL, type LineKey } from './relation-purpose.ts';

/** 슬라이드 크기와 자리 (px, 96dpi 기준 16:9) */
export const SLIDE = { w: 1280, h: 720 };
export const TITLE = { x: 40, y: 24, w: 1200, h: 44 };
export const AREA: Rect = { x: 40, y: 84, w: 1200, h: 606 };
const NOTE_LINE = 20, GAP = 8;
const MAX_SCALE = 1.25;
/** 슬라이드에서 이보다 작은 글자(pt)는 읽기 어렵다고 본다 */
export const SMALL_TEXT = 7;

/** size는 px. align을 적지 않으면 왼쪽 */
export type SlideText = Rect & { text: string; size: number; bold?: boolean; muted?: boolean; align?: 'left' | 'right' };
export type Slide = {
  title: string; titleAt?: Rect & { size: number };
  scene?: Scene; /** 그림이 놓이는 자리 */ area?: Rect;
  /** 크기를 줄이지 않고 그대로 놓는다 */ legend?: { scene: Scene; x: number; y: number };
  texts?: SlideText[]; /** 오른쪽 아래에 쪽 번호 */ numbered?: boolean;
  viewId?: string;
};
export const PAGE_NUMBER = { x: 1140, y: 694, w: 100, h: 18, size: 12 };
export const TITLE_SIZE = 20 / 0.75;

/** 그림을 자리에 맞추는 배율 */
export const slideScale = ({ w, h }: { w: number; h: number }, area: { w: number; h: number } = AREA) => Math.min(MAX_SCALE, area.w / Math.max(w, 1), area.h / Math.max(h, 1));
/** 슬라이드에서 가장 작은 글자(12px)의 크기(pt) */
export const smallestPoint = (slide: Pick<Slide, 'scene' | 'area'>) => (slide.scene ? 12 * 0.75 * slideScale(slide.scene.bounds, slide.area) : Infinity);
/** 범례를 빼고 보아도 한 장에 담기에는 큰 그림인가. 범례 때문에 조금 줄어든 것만으로는 나누지 않는다 */
export const tooBig = (scene: Scene) => smallestPoint({ scene }) < SMALL_TEXT;
/** 그림이 자리 가운데에 오도록 하는 배율과 옮김 */
export function sceneSpot(scene: Scene, area: Rect = AREA): { k: number; x: number; y: number } {
  const k = slideScale(scene.bounds, area), { bounds } = scene;
  return { k, x: area.x + (area.w - bounds.w * k) / 2 - bounds.x * k, y: area.y + (area.h - bounds.h * k) / 2 - bounds.y * k };
}

const clip = (text: string, width: number, size: number) => {
  if (textWidth(text, size) <= width) return text;
  let out = '';
  for (const ch of text) { if (textWidth(`${out}${ch}…`, size) > width) break; out += ch; }
  return `${out}…`;
};

/** 구성도 한 장. 범례와 안내 글이 차지하는 만큼 그림 자리를 줄인다 */
function diagramSlide(title: string, scene: Scene, { palette, legend, notes, viewId }: { palette: Palette; legend: boolean; notes: string[]; viewId: string }): Slide {
  const area = { ...AREA }, box = legend ? legendScene(scene.legend, AREA.w, palette) : null, texts: SlideText[] = [];
  let end = AREA.y + AREA.h;
  let at: Slide['legend'];
  if (box) { end -= box.bounds.h; at = { scene: box, x: AREA.x, y: end }; end -= GAP; }
  for (const text of [...notes].reverse()) { end -= NOTE_LINE; texts.unshift({ x: AREA.x, y: end, w: AREA.w, h: NOTE_LINE, text: clip(text, AREA.w - 8, 12), size: 12, muted: true }); }
  if (notes.length) end -= GAP;
  area.h = end - AREA.y;
  return { title, scene, area, legend: at, texts, numbered: true, viewId };
}

export type SlideOptions = {
  palette: Palette; level: DetailLevel; registry?: TypeRegistry | null; notes: boolean;
  marks: (viewId: string) => Map<string, EdgeMark> | undefined; hidden: (viewId: string) => ReadonlySet<LineKey>;
  legend: boolean; split: boolean; /** 표지와 목록 */ cover: { project: string; date: string } | null;
};

const TOC = { rows: 16, top: 100, row: 36, size: 18 };
const MAX_AWAY = 4;

export function buildSlides(model: ArchitectureModel, views: View[], o: SlideOptions): Slide[] {
  const slides: Slide[] = [], entries: { title: string; index: number }[] = [];
  for (const view of views) {
    const title = viewTitle(model, view), hidden = o.hidden(view.id), marks = o.marks(view.id);
    const build = (m: ArchitectureModel) => buildScene(m, view.id, { palette: o.palette, level: o.level, registry: o.registry, notes: o.notes, marks, hiddenLines: hidden });
    const counts = purposeCounts(model, view.id);
    const off = [...hidden].filter(isPurpose).filter((key) => counts.has(key)).map((key) => `${PURPOSE_LABEL[key]} ${counts.get(key)}개`);
    const hiddenNote = off.length ? [`숨긴 연결선: ${off.join(', ')}`] : [];
    const slide = (name: string, scene: Scene, more: string[] = []) => diagramSlide(name, scene, { palette: o.palette, legend: o.legend, notes: [...more, ...hiddenNote], viewId: view.id });
    const whole = build(model), first = slide(title, whole);
    entries.push({ title, index: slides.length });
    // 이어지는 관계를 적을 한 줄까지 넣고도 읽히는 크기인지 본다
    const parts = o.split && tooBig(whole) ? splitScene(model, view.id, whole, build, (scene) => smallestPoint(slide('', scene, ['-'])) >= SMALL_TEXT, AREA.w / AREA.h) : [];
    if (!parts.length) { slides.push(first); continue; }
    slides.push({ ...first, title: `${title} · 전체` });
    parts.forEach((part, i) => {
      const names = [...new Set(part.away.map((r) => `${r.from} → ${r.to}`))];
      const more = names.length ? [`다른 장으로 이어지는 관계: ${names.slice(0, MAX_AWAY).join(', ')}${names.length > MAX_AWAY ? ` 외 ${names.length - MAX_AWAY}개` : ''}`] : [];
      slides.push(slide(`${title} (${i + 1}/${parts.length})`, part.scene, more));
    });
  }
  if (!o.cover) return slides;

  const pages = Math.ceil(entries.length / (TOC.rows * 2)), offset = 1 + pages;
  const width = entries.length > TOC.rows ? 580 : AREA.w;
  const toc = Array.from({ length: pages }, (_, p): Slide => ({
    title: pages > 1 ? `목록 (${p + 1}/${pages})` : '목록', numbered: true,
    texts: entries.slice(p * TOC.rows * 2, (p + 1) * TOC.rows * 2).flatMap(({ title, index }, i): SlideText[] => {
      const x = AREA.x + Math.floor(i / TOC.rows) * (width + 40), y = TOC.top + (i % TOC.rows) * TOC.row;
      return [
        { x, y, w: width - 70, h: TOC.row, text: clip(title, width - 80, TOC.size), size: TOC.size },
        { x: x + width - 60, y, w: 60, h: TOC.row, text: String(offset + index + 1), size: TOC.size, muted: true, align: 'right' },
      ];
    }),
  }));
  const cover: Slide = {
    title: o.cover.project, titleAt: { x: 100, y: 230, w: 1080, h: 130, size: 44 },
    texts: [{ x: 100, y: 372, w: 1080, h: 34, text: '시스템 구성도', size: 24, muted: true }, { x: 100, y: 414, w: 1080, h: 26, text: o.cover.date, size: 16, muted: true }],
  };
  return [cover, ...toc, ...slides];
}
