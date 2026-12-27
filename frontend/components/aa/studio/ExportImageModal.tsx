'use client';

// 구성도를 PNG·SVG·PPTX 파일로 내보낸다. 모두 브라우저에서 만들고 서버로 보내지 않는다.
// 지금 편집 중인 설계(저장 전 포함)를 그대로 쓰고, 화면에서 고른 표현 수준·경계 표시·켠 연결선에서 시작한다.
import { useEffect, useMemo, useRef, useState } from 'react';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import type { ArchitectureModel, TypeRegistry } from '@/lib/aa/architecture-types';
import { edgeMarks } from '@/lib/aa/boundary';
import { DETAIL_LEVELS, type DetailLevel } from '@/lib/aa/detail-level';
import { viewTitle } from '@/lib/aa/detail-views';
import { drawIcon, drawScene, drawSlide, exportFilename, safeScale, sceneToSvg, shapePath, type IconPaths } from '@/lib/aa/diagram-export';
import { buildScene, sceneIcons, withLegend, type Palette, type Scene } from '@/lib/aa/diagram-scene';
import { download } from '@/lib/aa/download';
import { buildPptx } from '@/lib/aa/pptx';
import { isPurpose, purposeCounts, showsPurposes, type LineKey } from '@/lib/aa/relation-purpose';
import { buildSlides, SLIDE, smallestPoint, tooBig, type Slide } from '@/lib/aa/slides';
import { PurposeToggles } from './LineFilterBar';
import { fieldStyle } from './SchemaForm';

type Format = 'png' | 'svg' | 'pptx';
type Background = 'light' | 'dark' | 'none';
const FORMATS: { key: Format; label: string; hint: string }[] = [
  { key: 'png', label: 'PNG', hint: '문서나 메신저에 붙일 그림' },
  { key: 'svg', label: 'SVG', hint: '키워도 흐려지지 않는 그림' },
  { key: 'pptx', label: 'PPTX', hint: '상자·글자·연결선을 고칠 수 있는 슬라이드' },
];
const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** 테마의 색 토큰을 실제 값으로 읽는다. body 밖에 잠깐 붙여, 화면의 테마(body:has)를 건드리지 않는다 */
function readTheme(theme: 'light' | 'dark'): { palette: Palette; font: string } {
  const probe = document.createElement('div');
  probe.dataset.theme = theme;
  probe.dataset.service = 'aa';
  document.documentElement.append(probe);
  const style = getComputedStyle(probe);
  const palette: Palette = {};
  // 빌드가 #ffffff를 #fff로 줄인다. 캔버스는 색을 늘 #rrggbb로 돌려준다
  const pen = document.createElement('canvas').getContext('2d')!;
  const full = (value: string) => { pen.fillStyle = value; return String(pen.fillStyle); };
  for (const name of ['--bg', '--surface', '--border', '--border-strong', '--text', '--text-secondary', '--text-muted', '--success', '--warning', '--danger', '--info',
    ...['application', 'ai', 'data', 'networking', 'general', 'deployment', 'aws', 'kubernetes', 'operations'].map((c) => `--aa-${c}`)]) palette[name] = full(style.getPropertyValue(name).trim());
  const font = style.getPropertyValue('--font-sans').trim() || 'sans-serif';
  probe.remove();
  return { palette, font };
}

export default function ExportImageModal({ projectName, model, viewId, registry, level: initialLevel, showMarks, baseViewId, hiddenLines, onClose }: {
  projectName: string; model: ArchitectureModel; viewId: string; registry: TypeRegistry | null; level: DetailLevel;
  showMarks: boolean; baseViewId: string | null; hiddenLines: ReadonlySet<LineKey>; onClose: () => void;
}) {
  const [format, setFormat] = useState<Format>('png');
  const [background, setBackground] = useState<Background>('light');
  const [level, setLevel] = useState(initialLevel);
  const [notes, setNotes] = useState(true);
  const [scale, setScale] = useState(2);
  const [all, setAll] = useState(false);
  const [hidden, setHidden] = useState(hiddenLines);
  const [legendChoice, setLegend] = useState<boolean | null>(null);   // 고르기 전에는 PPTX에만 넣는다
  const [cover, setCover] = useState(true);
  const [split, setSplit] = useState(true);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [themes] = useState(() => ({ light: readTheme('light'), dark: readTheme('dark') }));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const iconsRef = useRef<HTMLDivElement>(null);

  const views = useMemo(() => model.views.filter((v) => v.nodes.length), [model]);
  const view = model.views.find((v) => v.id === viewId)!;
  const pptx = format === 'pptx';
  const theme = background === 'dark' ? 'dark' : 'light';
  const { palette, font } = themes[theme];
  const paper = theme === 'light' ? palette['--surface'] : palette['--bg'];
  const legend = legendChoice ?? pptx;
  const targets = pptx && all ? views : [view];

  const purposes = useMemo(() => {
    const out: ReturnType<typeof purposeCounts> = new Map();
    for (const v of pptx && all ? views : [view]) for (const [key, n] of purposeCounts(model, v.id)) out.set(key, (out.get(key) ?? 0) + n);
    return out;
  }, [pptx, all, views, view, model]);
  // 용도는 모든 장에, 운영 설계 레이어는 지금 View에만 적용한다
  const current = useMemo(() => {
    const scene = buildScene(model, viewId, { palette, level, registry, notes, marks: showMarks ? edgeMarks(model, viewId, baseViewId) : undefined, hiddenLines: hidden });
    return legend && !pptx ? withLegend(scene, palette) : scene;
  }, [model, viewId, palette, level, registry, notes, showMarks, baseViewId, hidden, legend, pptx]);
  const slides = useMemo((): Slide[] => (pptx ? buildSlides(model, all ? views : [view], {
    palette, level, registry, notes, legend, split,
    marks: (id) => (showMarks ? edgeMarks(model, id, baseViewId) : undefined),
    hidden: (id) => (id === viewId ? hidden : new Set([...hidden].filter(isPurpose))),
    cover: all && cover ? { project: projectName, date: new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long' }).format(new Date()) } : null,
  }) : []), [pptx, all, views, view, model, palette, level, registry, notes, legend, split, showMarks, baseViewId, viewId, hidden, cover, projectName]);
  const shownPage = Math.min(page, Math.max(0, slides.length - 1));
  const slide = slides[shownPage];
  const drawn = useMemo(() => (pptx ? slides.flatMap((s) => [s.scene, s.legend?.scene].filter((x): x is Scene => Boolean(x))) : [current]), [pptx, slides, current]);
  const iconNames = useMemo(() => [...new Set(drawn.flatMap((s) => sceneIcons(s).map((i) => i.name)))].sort(), [drawn]);
  const empty = !current.boxes.length;
  const factor = safeScale(current.bounds, scale);
  // 나눈 장이 뒤따르는 전체 그림은 글자가 작아도 된다
  const small = slides.filter((s, i) => s.scene && tooBig(s.scene) && !(split && slides[i + 1]?.viewId === s.viewId && slides[i - 1]?.viewId !== s.viewId));
  const splitting = slides.length > (all ? views.length + slides.filter((s) => !s.viewId).length : 1);

  /** 화면에 숨겨 그린 Icon에서 선 경로를 읽는다 */
  const readIcons = (): IconPaths => new Map([...(iconsRef.current?.querySelectorAll<HTMLElement>('[data-icon]') ?? [])].map((el) => [
    el.dataset.icon!, [...(el.querySelector('svg')?.children ?? [])].map((c) => shapePath(c.tagName, Object.fromEntries([...c.attributes].map((a) => [a.name, a.value])))).join(''),
  ]));
  /** 캔버스에 쓸 글꼴을 미리 받는다. 받지 못하면 컴퓨터에 있는 글꼴로 그린다 */
  const loadFonts = async (scenes: Scene[], more = '') => {
    const text = more + scenes.flatMap((scene) => [...scene.boxes.flatMap((b) => [...b.texts, ...b.tags]), ...scene.lines.flatMap((l) => l.label?.texts ?? [])]).map((t) => t.text).join('');
    await Promise.all([400, 600].map((w) => document.fonts.load(`${w} 13px ${font}`, text || 'a'))).catch(() => undefined);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  // 미리보기: 내보낼 그림과 같은 함수로 그린다
  useEffect(() => {
    let live = true;
    const draw = () => {
      const canvas = canvasRef.current, box = canvas?.parentElement;
      if (!live || !canvas || !box || (slide ? false : !current.boxes.length)) return;
      const { w, h } = slide ? SLIDE : current.bounds;
      const fit = Math.min((box.clientWidth - 24) / w, (box.clientHeight - 24) / h, 1), dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${w * fit}px`;
      canvas.style.height = `${h * fit}px`;
      canvas.width = Math.max(1, Math.round(w * fit * dpr));
      canvas.height = Math.max(1, Math.round(h * fit * dpr));
      const ctx = canvas.getContext('2d')!;
      if (slide) drawSlide(ctx, slide, shownPage + 1, readIcons(), { scale: fit * dpr, background: paper, font, text: palette['--text'], muted: palette['--text-secondary'] });
      else drawScene(ctx, current, readIcons(), { scale: fit * dpr, background: background === 'none' ? undefined : paper, font });
    };
    draw();
    void loadFonts(slide ? [slide.scene, slide.legend?.scene].filter((x): x is Scene => Boolean(x)) : [current], slide ? [slide.title, ...(slide.texts ?? []).map((t) => t.text)].join('') : '').then(draw);
    window.addEventListener('resize', draw);
    return () => { live = false; window.removeEventListener('resize', draw); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 읽기 함수는 매번 같은 일을 한다
  }, [current, slide, shownPage, background, paper, palette, font]);

  async function pngBlob(): Promise<Blob> {
    await loadFonts([current]);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(current.bounds.w * factor);
    canvas.height = Math.round(current.bounds.h * factor);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    drawScene(ctx, current, readIcons(), { scale: factor, background: background === 'none' ? undefined : paper, font });
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/png'));
  }

  function iconPng(icons: IconPaths) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    return (name: string, color: string): Uint8Array => {
      ctx.clearRect(0, 0, 96, 96);
      drawIcon(ctx, icons.get(name), { x: 0, y: 0, size: 96, color });
      return Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (c) => c.charCodeAt(0));
    };
  }

  async function run(kind: 'download' | 'copy') {
    setBusy(true);
    setMessage(null);
    try {
      if (kind === 'copy') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob() })]);
        setMessage({ text: '그림을 복사했습니다. 문서나 슬라이드에 붙여 넣으세요.', failed: false });
        return;
      }
      const filename = exportFilename([projectName, targets.length > 1 ? '구성도' : viewTitle(model, targets[0])], format);
      const blob = format === 'png' ? await pngBlob()
        : format === 'svg' ? new Blob([sceneToSvg(current, readIcons(), { title: `${projectName} · ${viewTitle(model, view)}`, background: background === 'none' ? undefined : paper })], { type: 'image/svg+xml' })
          : new Blob([buildPptx(slides, { background: paper, text: palette['--text'], muted: palette['--text-secondary'], iconPng: iconPng(readIcons()) })], { type: PPTX_TYPE });
      download(blob, filename);
      setMessage({ text: `${filename} 파일을 내려받았습니다.`, failed: false });
    } catch {
      setMessage({ text: kind === 'copy' ? '그림을 복사하지 못했습니다. 내려받기를 이용하세요.' : '파일을 만들지 못했습니다. 크기를 줄이거나 다른 형식으로 해 보세요.', failed: true });
    } finally { setBusy(false); }
  }

  const row: React.CSSProperties = { display: 'grid', gap: 6 };
  const caption: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)' };
  const choice = <T extends string | number>(label: string, value: T, options: { key: T; label: string }[], set: (v: NoInfer<T>) => void, id: string) => (
    <div style={row}>
      <span style={caption}>{label}</span>
      <div role="group" aria-label={label} style={{ display: 'flex', gap: 4 }}>
        {options.map((o) => <button key={o.key} type="button" aria-pressed={value === o.key} data-testid={`${id}-${o.key}`} onClick={() => { setMessage(null); set(o.key); }}
          className={`ui-btn ui-btn-sm ${value === o.key ? '' : 'ui-btn-ghost'}`}>{o.label}</button>)}
      </div>
    </div>
  );

  const check = (label: string, value: boolean, set: (v: boolean) => void, id: string) => (
    <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <input type="checkbox" checked={value} data-testid={id} onChange={(e) => { setMessage(null); set(e.target.checked); }} /> {label}
    </label>
  );

  return (
    <div onClick={() => { if (!busy) onClose(); }} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="이미지·PPT 내보내기" data-testid="aa-image-dialog" onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(1120px, 94vw)', height: 'min(760px, 90vh)', display: 'flex', flexDirection: 'column', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 16 }}>이미지·PPT 내보내기</b>
          <span style={caption}>{viewTitle(model, view)}</span>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={onClose} disabled={busy} autoFocus>닫기</Button>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '280px minmax(0, 1fr)' }}>
          <div style={{ padding: 20, borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 18, overflowY: 'auto' }}>
            <div style={row}>
              {choice('형식', format, FORMATS, setFormat, 'aa-image-format')}
              <span style={caption}>{FORMATS.find((f) => f.key === format)!.hint}</span>
            </div>
            {pptx && views.length > 1 && choice('범위', all ? 'all' : 'one', [{ key: 'one', label: '지금 View' }, { key: 'all', label: `모든 View ${views.length}장` }], (v) => setAll(v === 'all'), 'aa-image-scope')}
            {choice('배경', pptx && background === 'none' ? 'light' : background, [{ key: 'light', label: '밝게' }, { key: 'dark', label: '어둡게' }, ...(pptx ? [] : [{ key: 'none' as const, label: '투명' }])], setBackground, 'aa-image-bg')}
            <label style={row}>
              <span style={caption}>표현 수준</span>
              <select value={level} data-testid="aa-image-level" onChange={(e) => { setMessage(null); setLevel(e.target.value as DetailLevel); }} style={fieldStyle}>
                {DETAIL_LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label} · {l.hint}</option>)}
              </select>
            </label>
            {format === 'png' && <div style={row}>
              {choice('크기', scale, [1, 2, 3].map((n) => ({ key: n, label: `${n}배` })), setScale, 'aa-image-scale')}
              <span style={caption} data-testid="aa-image-size">{Math.round(current.bounds.w * factor).toLocaleString()} × {Math.round(current.bounds.h * factor).toLocaleString()}px{factor < scale && ' (브라우저 한도에 맞춰 줄였습니다)'}</span>
            </div>}
            {showsPurposes(purposes, hidden) && <div style={row}>
              <span style={caption}>연결선{pptx && all ? ' (모든 장에 적용)' : ''}</span>
              <div role="group" aria-label="연결선 용도" style={{ display: 'flex', gap: 14 }}>
                <PurposeToggles counts={purposes} hidden={hidden} testId="aa-image-purpose" onToggle={(key) => { setMessage(null); setHidden((cur) => { const next = new Set(cur); if (!next.delete(key)) next.add(key); return next; }); }} />
              </div>
            </div>}
            <div style={{ display: 'grid', gap: 10 }}>
              {check('메모 넣기', notes, setNotes, 'aa-image-notes')}
              {check('범례 넣기', legend, setLegend, 'aa-image-legend')}
              {pptx && all && check('표지와 목록 넣기', cover, setCover, 'aa-image-cover')}
              {pptx && check('글자가 작으면 여러 장으로 나누기', split, setSplit, 'aa-image-split')}
              {splitting && <span style={caption} data-testid="aa-image-split-note">전체 그림 뒤에 나눈 장을 붙입니다. 모두 {slides.length}장입니다.</span>}
            </div>
            {pptx && <span style={caption}>PowerPoint에서 상자를 옮기면 연결선이 따라옵니다. 관계 이름은 따로 옮겨야 합니다.</span>}
            {small.length > 0 && <div role="status" data-testid="aa-image-small" style={{ fontSize: 12, color: 'var(--warning)' }}>
              <Icon name="alert" size={14} /> 그림이 커서 슬라이드 글자가 작습니다: {small.map((s) => `${s.title} ${smallestPoint(s).toFixed(1)}pt`).join(', ')}. {split ? '표현 수준을 낮춰 보세요.' : '표현 수준을 낮추거나 여러 장으로 나눠 보세요.'}
            </div>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, background: 'var(--bg)' }}>
          <div style={{ flex: 1, display: 'grid', placeItems: 'center', minHeight: 0, overflow: 'hidden' }}>
            {empty && !(pptx && all) ? <span style={{ color: 'var(--text-secondary)' }}>이 View에는 내보낼 그림이 없습니다.</span>
              : <canvas ref={canvasRef} role="img" aria-label={`${slide?.title ?? viewTitle(model, view)} 미리보기`} data-testid="aa-image-preview" style={{ border: '1px solid var(--border)', background: background === 'none' && !pptx ? 'repeating-conic-gradient(var(--border-strong) 0 25%, var(--text-muted) 0 50%) 0 0 / 16px 16px' : undefined }} />}
          </div>
          {slides.length > 1 && <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, padding: 8 }}>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" aria-label="이전 장" disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}><Icon name="chevron-left" /></button>
            <span data-testid="aa-image-page" style={{ fontVariantNumeric: 'tabular-nums' }}>{shownPage + 1} / {slides.length}</span>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" aria-label="다음 장" disabled={shownPage === slides.length - 1} onClick={() => setPage(shownPage + 1)}><Icon name="chevron-right" /></button>
          </div>}
          </div>
        </div>
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          {message ? <span role={message.failed ? 'alert' : 'status'} data-testid="aa-image-message" style={{ color: message.failed ? 'var(--warning)' : 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{message.text}</span>
            : <span style={caption}>파일은 이 브라우저에서 만들고 서버로 보내지 않습니다.</span>}
          <span style={{ flex: 1 }} />
          {format === 'png' && <Button onClick={() => void run('copy')} disabled={busy || empty} data-testid="aa-image-copy">그림 복사</Button>}
          <Button variant="primary" onClick={() => void run('download')} disabled={busy || (empty && !all)} data-testid="aa-image-download">{busy ? '만드는 중…' : '내려받기'}</Button>
        </div>
        <div ref={iconsRef} hidden>{iconNames.map((name) => <span key={name} data-icon={name}><Icon name={name} size={24} /></span>)}</div>
      </div>
    </div>
  );
}
