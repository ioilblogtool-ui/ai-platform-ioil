// 도형 목록(diagram-scene)을 고칠 수 있는 PPTX로 만든다. 그림을 붙이는 것이 아니라 상자·글자·연결선을 하나씩 넣는다.
// 관계는 상자에 붙은 연결선이라 PowerPoint에서 상자를 옮기면 따라온다. 꺾임이 많은 선만 모양을 그대로 옮긴 자유형이다.
import { xml } from './diagram-export.ts';
import { isBackdrop, type Scene, type SceneBox, type SceneIcon, type SceneLine, type SceneParagraph } from './diagram-scene.ts';
import type { Rect } from './diagram-geometry';
import type { Point } from './edge-routes';
import { PAGE_NUMBER, sceneSpot, SLIDE, TITLE, TITLE_SIZE, type Slide, type SlideText } from './slides.ts';
import { zip } from './zip.ts';

export type PptxOptions = { background: string; text: string; /** 흐린 글자. 없으면 text */ muted?: string; iconPng: (name: string, color: string) => Uint8Array };

const EMU = 9525;                 // 1px (96dpi)
const FONT = '맑은 고딕';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const near = (a: number, b: number) => Math.abs(a - b) < 0.6;
/** 이 점이 상자의 어느 연결점인가 (사각형: 0 위, 1 왼쪽, 2 아래, 3 오른쪽) */
export function siteOf(p: Point, r: Rect): number | null {
  if (near(p.x, r.x + r.w / 2)) { if (near(p.y, r.y)) return 0; if (near(p.y, r.y + r.h)) return 2; }
  if (near(p.y, r.y + r.h / 2)) { if (near(p.x, r.x)) return 1; if (near(p.x, r.x + r.w)) return 3; }
  return null;
}

export type Connector = { shape: string; adjust: number[]; x: number; y: number; w: number; h: number; vertical: boolean; flipH: boolean; flipV: boolean };
/**
 * 직각 경로 → PowerPoint 연결선. 꺾임이 0·2·4번이고 양 끝이 같은 축으로 드나드는 경로만 된다. 아니면 null.
 * 세로로 드나드는 선은 가로 모양을 시계 방향으로 90도 돌린 것이다.
 */
export function connectorOf(points: Point[]): Connector | null {
  const s = points[0], e = points.at(-1)!;
  if (points.length < 2) return null;
  if (points.length === 2) return { shape: 'straightConnector1', adjust: [], x: Math.min(s.x, e.x), y: Math.min(s.y, e.y), w: Math.abs(e.x - s.x), h: Math.abs(e.y - s.y), vertical: false, flipH: e.x < s.x, flipV: e.y < s.y };
  if (points.length !== 4 && points.length !== 6) return null;
  const vertical = near(points[1].x, s.x) && !near(points[1].y, s.y);
  // 가로 기준 좌표(u: 나가는 방향, v: 옆 방향)
  const uv = points.map((p) => (vertical ? { u: p.y - s.y, v: s.x - p.x } : { u: p.x - s.x, v: p.y - s.y }));
  for (let i = 1; i < uv.length; i++) if (!near(i % 2 ? uv[i].v : uv[i].u, i % 2 ? uv[i - 1].v : uv[i - 1].u)) return null;
  const flat = 0.25;   // 두 끝이 나란하면 비율을 낼 폭이 없어 아주 작은 폭을 준다
  const end = uv.at(-1)!;
  const du = Math.abs(end.u) < flat ? flat : end.u, dv = Math.abs(end.v) < flat ? flat : end.v;
  const adjust = uv.slice(1, -2).map((p, i) => Math.round((i % 2 ? p.v / dv : p.u / du) * 100000));
  const w = Math.abs(du), h = Math.abs(dv);
  const center = vertical ? { x: s.x - dv / 2, y: s.y + du / 2 } : { x: s.x + du / 2, y: s.y + dv / 2 };
  return { shape: `bentConnector${points.length === 4 ? 3 : 5}`, adjust, x: center.x - w / 2, y: center.y - h / 2, w, h, vertical, flipH: du < 0, flipV: dv < 0 };
}

const fill = (color: string, alpha = 1) => `<a:solidFill><a:srgbClr val="${color.slice(1).toUpperCase()}">${alpha < 1 ? `<a:alpha val="${Math.round(alpha * 100000)}"/>` : ''}</a:srgbClr></a:solidFill>`;
const dashOf = (dash?: string) => (dash ? `<a:prstDash val="${Number(dash.split(' ')[0]) <= 2 ? 'sysDot' : 'sysDash'}"/>` : '');

/** 그림 하나의 도형들. next는 이 슬라이드 안에서 겹치지 않는 번호를 준다 */
function sceneShapes(scene: Scene, { k, x: ox, y: oy }: { k: number; x: number; y: number }, next: () => number, media: (icon: SceneIcon) => string): string {
  const emu = (n: number) => Math.round(n * k * EMU);
  const xfrm = (r: Rect, attrs = '', tail = '') => `<a:xfrm${attrs}><a:off x="${Math.round((r.x * k + ox) * EMU)}" y="${Math.round((r.y * k + oy) * EMU)}"/><a:ext cx="${emu(r.w)}" cy="${emu(r.h)}"/>${tail}</a:xfrm>`;
  const boxIds = new Map(scene.boxes.map((b) => [b.id, next()]));
  const rects = new Map(scene.boxes.map((b) => [b.id, b as Rect]));

  const run = (r: SceneParagraph['runs'][number], size: number) => (r.text ? `<a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${Math.max(100, Math.round(size * 75 * k))}"${r.bold ? ' b="1"' : ''} dirty="0">${fill(r.color)}<a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/></a:rPr><a:t>${xml(r.text)}</a:t></a:r>` : '');
  const points = (px: number) => Math.round(px * 75 * k);
  const body = (paragraphs: SceneParagraph[], o: { left: number; top: number; right?: number; anchor?: string; align?: string; wrap?: boolean }) =>
    `<p:txBody><a:bodyPr wrap="${o.wrap === false ? 'none' : 'square'}" lIns="${emu(o.left)}" tIns="${emu(o.top)}" rIns="${emu(o.right ?? o.left)}" bIns="0" anchor="${o.anchor ?? 't'}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${(paragraphs.length ? paragraphs : [{ runs: [], size: 12, line: 16 }]).map((p) =>
      `<a:p><a:pPr marL="${emu(p.indent ?? 0)}" indent="0" algn="${o.align ?? 'l'}"><a:lnSpc><a:spcPts val="${points(p.line)}"/></a:lnSpc><a:spcBef><a:spcPts val="${points(p.before ?? 0)}"/></a:spcBef><a:buNone/></a:pPr>${p.runs.map((r) => run(r, p.size)).join('')}</a:p>`).join('')}</p:txBody>`;
  const shape = (shapeId: number, name: string, r: Rect, radius: number, o: { fill?: string; stroke?: string }, text: string) => {
    const round = radius ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.min(50000, Math.round((radius / Math.max(1, Math.min(r.w, r.h))) * 100000))}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    return `<p:sp><p:nvSpPr><p:cNvPr id="${shapeId}" name="${xml(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(r)}${round}${o.fill ?? '<a:noFill/>'}${o.stroke ?? '<a:ln><a:noFill/></a:ln>'}</p:spPr>${text}</p:sp>`;
  };
  const outline = (color: string, width: number, dash?: string, tail = '') => `<a:ln w="${Math.max(3175, emu(width))}">${fill(color)}${dashOf(dash)}<a:round/>${tail}</a:ln>`;
  const picture = (icon: SceneIcon) => `<p:pic><p:nvPicPr><p:cNvPr id="${next()}" name="아이콘" descr=""/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${media(icon)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm({ x: icon.x, y: icon.y, w: icon.size, h: icon.size })}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  /** 함께 움직여야 하는 것끼리 묶는다 */
  const group = (name: string, r: Rect, parts: string[]) => {
    if (parts.length < 2) return parts.join('');
    const box = xfrm(r), child = box.replace(/^<a:xfrm>|<\/a:xfrm>$/g, '').replace('<a:off', '<a:chOff').replace('<a:ext', '<a:chExt');
    return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${next()}" name="${xml(name)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${box.replace('</a:xfrm>', `${child}</a:xfrm>`)}</p:grpSpPr>${parts.join('')}</p:grpSp>`;
  };
  const around = (rects: Rect[]): Rect => {
    const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
    return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
  };

  const box = (b: SceneBox) => {
    const name = b.paragraphs[0]?.runs[0]?.text.slice(0, 80) || '상자';
    return group(name, around([b, ...b.tags]), [
      shape(boxIds.get(b.id)!, name, b, 8, { fill: fill(b.fill.color, b.fill.alpha), stroke: outline(b.stroke, b.strokeWidth, b.dash) }, body(b.paragraphs, { left: b.pad.x, top: b.pad.y })),
      ...b.icons.map(picture),
      ...b.tags.map((t) => shape(next(), t.text, t, t.fill ? 8 : 0, { fill: t.fill && fill(t.fill), stroke: t.stroke && outline(t.stroke, 1, '4 3') },
        body([{ runs: [{ text: t.text, color: t.color }], size: 12, line: 16 }], { left: 0, top: 0, anchor: 'ctr', align: t.align === 'left' ? 'l' : t.align === 'right' ? 'r' : 'ctr', wrap: false }))),
    ]);
  };

  const line = (l: SceneLine) => {
    const c = connectorOf(l.points);
    const style = outline(l.color, l.width, l.dash, `<a:tailEnd type="triangle" w="${k < 0.7 ? 'sm' : 'med'}" len="${k < 0.7 ? 'sm' : 'med'}"/>`);
    if (c) {
      const glue = (tag: string, nodeId: string, p: Point) => {
        const site = rects.has(nodeId) ? siteOf(p, rects.get(nodeId)!) : null;
        return site === null ? '' : `<a:${tag} id="${boxIds.get(nodeId)}" idx="${site}"/>`;
      };
      const attrs = `${c.vertical ? ' rot="5400000"' : ''}${c.flipH ? ' flipH="1"' : ''}${c.flipV ? ' flipV="1"' : ''}`;
      return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${next()}" name="관계"/><p:cNvCxnSpPr>${glue('stCxn', l.source, l.points[0])}${glue('endCxn', l.target, l.points.at(-1)!)}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(c, attrs)}<a:prstGeom prst="${c.shape}"><a:avLst>${c.adjust.map((v, i) => `<a:gd name="adj${i + 1}" fmla="val ${v}"/>`).join('')}</a:avLst></a:prstGeom>${style}</p:spPr></p:cxnSp>`;
    }
    const r = around(l.points.map((p) => ({ ...p, w: 0, h: 0 })));
    const pt = (p: Point) => `<a:pt x="${emu(p.x - r.x)}" y="${emu(p.y - r.y)}"/>`;
    return `<p:sp><p:nvSpPr><p:cNvPr id="${next()}" name="관계"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(r)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${emu(r.w)}" h="${emu(r.h)}" fill="none"><a:moveTo>${pt(l.points[0])}</a:moveTo>${l.points.slice(1).map((p) => `<a:lnTo>${pt(p)}</a:lnTo>`).join('')}</a:path></a:pathLst></a:custGeom><a:noFill/>${style}</p:spPr></p:sp>`;
  };

  const label = ({ label: l }: SceneLine) => l && group('관계 이름', l, [
    shape(next(), '관계 이름', l, 4, { fill: fill(l.fill), stroke: outline(l.stroke, 1) }, body(l.paragraphs, { left: l.padLeft, right: 2, top: 0, anchor: 'ctr', align: 'ctr', wrap: l.h > 24 })),
    ...l.icons.map(picture),
  ]);

  return [...scene.boxes.filter(isBackdrop).map(box), ...scene.lines.map(line), ...scene.boxes.filter((b) => !isBackdrop(b)).map(box), ...scene.lines.map(label)].filter(Boolean).join('');
}

const px = (r: Rect) => `<a:xfrm><a:off x="${r.x * EMU}" y="${r.y * EMU}"/><a:ext cx="${r.w * EMU}" cy="${r.h * EMU}"/></a:xfrm>`;
const ROOT = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
/** 슬라이드에 바로 놓는 글 상자 (목록, 안내, 쪽 번호) */
const textShape = (id: number, t: SlideText, options: PptxOptions, field = false) => {
  const props = `<a:rPr lang="ko-KR" altLang="en-US" sz="${Math.round(t.size * 75)}"${t.bold ? ' b="1"' : ''} dirty="0">${fill(t.muted ? options.muted ?? options.text : options.text)}<a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/></a:rPr><a:t>${xml(t.text)}</a:t>`;
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${field ? '쪽 번호' : '글'}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${px(t)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="${t.align === 'right' ? 'r' : 'l'}"/>${field ? `<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum">${props}</a:fld>` : `<a:r>${props}</a:r>`}</a:p></p:txBody></p:sp>`;
};
const titleShape = (geometry: string, content: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="제목"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${geometry}</p:spPr><p:txBody>${content}</p:txBody></p:sp>`;
const rels = (items: { type: string; target: string }[]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map((r, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;

function theme(): string {
  const plain = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', font = `<a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/>`;
  const color = (name: string, value: string) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
  const accents = ['4F545E', '1F5BB5', '17703F', '8A5200', '5B45B8', 'B92C2C'];
  return `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="구성도"><a:themeElements><a:clrScheme name="구성도">${color('dk1', '17181B')}${color('lt1', 'FFFFFF')}${color('dk2', '4F545E')}${color('lt2', 'ECEEF1')}${accents.map((v, i) => color(`accent${i + 1}`, v)).join('')}${color('hlink', '1F5BB5')}${color('folHlink', '5B45B8')}</a:clrScheme><a:fontScheme name="구성도"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="구성도"><a:fillStyleLst>${plain.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${plain}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${plain.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

export function buildPptx(slides: Slide[], options: PptxOptions): Uint8Array<ArrayBuffer> {
  const files: { name: string; data: Uint8Array | string }[] = [];
  const images = new Map<string, string>();
  const background = `<p:bg><p:bgPr>${fill(options.background)}<a:effectLst/></p:bgPr></p:bg>`;
  const titleStyle = `<a:lvl1pPr algn="l"><a:defRPr sz="${Math.round(TITLE_SIZE * 75)}" b="1">${fill(options.text)}<a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/></a:defRPr></a:lvl1pPr>`;

  const slideFiles = slides.map((slide, i) => {
    const used: string[] = [];
    let id = 2;
    const next = () => ++id;
    const media = (icon: SceneIcon) => {
      const key = `${icon.name}|${icon.color}`;
      if (!images.has(key)) {
        const file = `icon${images.size + 1}.png`;
        images.set(key, file);
        files.push({ name: `ppt/media/${file}`, data: options.iconPng(icon.name, icon.color) });
      }
      const file = images.get(key)!;
      if (!used.includes(file)) used.push(file);
      return `rId${used.indexOf(file) + 2}`;
    };
    const shapes = [
      slide.scene ? sceneShapes(slide.scene, sceneSpot(slide.scene, slide.area), next, media) : '',
      slide.legend ? sceneShapes(slide.legend.scene, { k: 1, x: slide.legend.x, y: slide.legend.y }, next, media) : '',
      ...(slide.texts ?? []).map((t) => textShape(next(), t, options)),
      slide.numbered ? textShape(next(), { ...PAGE_NUMBER, text: String(i + 1), muted: true, align: 'right' }, options, true) : '',
    ].join('');
    const at = slide.titleAt;
    const title = titleShape(at ? px(at) : '', `<a:bodyPr${at ? ' anchor="b"' : ''}><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR" altLang="en-US"${at ? ` sz="${Math.round(at.size * 75)}"` : ''} dirty="0"/><a:t>${xml(slide.title)}</a:t></a:r></a:p>`);
    return [
      { name: `ppt/slides/slide${i + 1}.xml`, data: `${HEAD}<p:sld ${NS}><p:cSld>${background}<p:spTree>${ROOT}${title}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>` },
      { name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: rels([{ type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }, ...used.map((f) => ({ type: 'image', target: `../media/${f}` }))]) },
    ];
  }).flat();

  const part = (name: string, type: string) => `<Override PartName="/ppt/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`;
  const titleBody = `<a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:normAutofit/></a:bodyPr><a:lstStyle>${titleStyle}</a:lstStyle><a:p><a:r><a:rPr lang="ko-KR"/><a:t>제목</a:t></a:r></a:p>`;
  return zip([
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${part('presentation.xml', 'presentationml.presentation.main')}${part('slideMasters/slideMaster1.xml', 'presentationml.slideMaster')}${part('slideLayouts/slideLayout1.xml', 'presentationml.slideLayout')}${part('theme/theme1.xml', 'theme')}${slides.map((_, i) => part(`slides/slide${i + 1}.xml`, 'presentationml.slide')).join('')}</Types>` },
    { name: '_rels/.rels', data: rels([{ type: 'officeDocument', target: 'ppt/presentation.xml' }]) },
    { name: 'ppt/presentation.xml', data: `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${SLIDE.w * EMU}" cy="${SLIDE.h * EMU}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>` },
    { name: 'ppt/_rels/presentation.xml.rels', data: rels([{ type: 'slideMaster', target: 'slideMasters/slideMaster1.xml' }, { type: 'theme', target: 'theme/theme1.xml' }, ...slides.map((_, i) => ({ type: 'slide', target: `slides/slide${i + 1}.xml` }))]) },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: `${HEAD}<p:sldMaster ${NS}><p:cSld>${background}<p:spTree>${ROOT}${titleShape(`${px(TITLE)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`, titleBody)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${titleStyle}</p:titleStyle><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>` },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rels([{ type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }, { type: 'theme', target: '../theme/theme1.xml' }]) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: `${HEAD}<p:sldLayout ${NS} type="titleOnly" preserve="1"><p:cSld name="제목만"><p:spTree>${ROOT}${titleShape('', '<a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t>제목</a:t></a:r></a:p>')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>` },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rels([{ type: 'slideMaster', target: '../slideMasters/slideMaster1.xml' }]) },
    { name: 'ppt/theme/theme1.xml', data: theme() },
    ...slideFiles, ...files,
  ]);
}
