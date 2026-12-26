'use client';

// 구성도를 PNG·SVG·PPTX 파일로 내보낸다. 모두 브라우저에서 만들고 서버로 보내지 않는다.
// 지금 편집 중인 설계(저장 전 포함)를 그대로 쓰고, 화면에서 고른 표현 수준·경계 표시·레이어를 따른다.
import { useEffect, useMemo, useRef, useState } from 'react';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import type { ArchitectureModel, TypeRegistry } from '@/lib/aa/architecture-types';
import { edgeMarks } from '@/lib/aa/boundary';
import { DETAIL_LEVELS, type DetailLevel } from '@/lib/aa/detail-level';
import { viewTitle } from '@/lib/aa/detail-views';
import { drawIcon, drawScene, exportFilename, safeScale, sceneToSvg, shapePath, type IconPaths } from '@/lib/aa/diagram-export';
import { buildScene, sceneIcons, type Palette, type Scene } from '@/lib/aa/diagram-scene';
import type { RelationLayer } from '@/lib/aa/ops-relations';
import { buildPptx, smallestPoint } from '@/lib/aa/pptx';
import { fieldStyle } from './SchemaForm';

type Format = 'png' | 'svg' | 'pptx';
type Background = 'light' | 'dark' | 'none';
const FORMATS: { key: Format; label: string; hint: string }[] = [
  { key: 'png', label: 'PNG', hint: '문서나 메신저에 붙일 그림' },
  { key: 'svg', label: 'SVG', hint: '키워도 흐려지지 않는 그림' },
  { key: 'pptx', label: 'PPTX', hint: '상자·글자·연결선을 고칠 수 있는 슬라이드' },
];
const SMALL_TEXT = 7;   // 슬라이드에서 이보다 작으면(pt) 알린다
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

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExportImageModal({ projectName, model, viewId, registry, level: initialLevel, showMarks, baseViewId, hiddenLayers, onClose }: {
  projectName: string; model: ArchitectureModel; viewId: string; registry: TypeRegistry | null; level: DetailLevel;
  showMarks: boolean; baseViewId: string | null; hiddenLayers: ReadonlySet<RelationLayer>; onClose: () => void;
}) {
  const [format, setFormat] = useState<Format>('png');
  const [background, setBackground] = useState<Background>('light');
  const [level, setLevel] = useState(initialLevel);
  const [notes, setNotes] = useState(true);
  const [scale, setScale] = useState(2);
  const [all, setAll] = useState(false);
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
  const targets = pptx && all ? views : [view];

  const scenes = useMemo(() => (pptx && all ? views : [view]).map((v): { id: string; title: string; scene: Scene } => ({
    id: v.id, title: viewTitle(model, v),
    scene: buildScene(model, v.id, { palette, level, registry, notes, marks: showMarks ? edgeMarks(model, v.id, baseViewId) : undefined, hiddenLayers: v.id === viewId ? hiddenLayers : undefined }),
  })), [pptx, all, views, view, model, palette, level, registry, notes, showMarks, baseViewId, hiddenLayers, viewId]);
  const current = (scenes.find((s) => s.id === viewId) ?? scenes[0]).scene;
  const iconNames = useMemo(() => [...new Set(scenes.flatMap((s) => sceneIcons(s.scene).map((i) => i.name)))].sort(), [scenes]);
  const empty = !current.boxes.length;
  const factor = safeScale(current.bounds, scale);
  const small = pptx ? scenes.filter((s) => smallestPoint(s.scene.bounds) < SMALL_TEXT) : [];

  /** 화면에 숨겨 그린 Icon에서 선 경로를 읽는다 */
  const readIcons = (): IconPaths => new Map([...(iconsRef.current?.querySelectorAll<HTMLElement>('[data-icon]') ?? [])].map((el) => [
    el.dataset.icon!, [...(el.querySelector('svg')?.children ?? [])].map((c) => shapePath(c.tagName, Object.fromEntries([...c.attributes].map((a) => [a.name, a.value])))).join(''),
  ]));
  /** 캔버스에 쓸 글꼴을 미리 받는다. 받지 못하면 컴퓨터에 있는 글꼴로 그린다 */
  const loadFonts = async (scene: Scene) => {
    const text = [...scene.boxes.flatMap((b) => [...b.texts, ...b.tags]), ...scene.lines.flatMap((l) => l.label?.texts ?? [])].map((t) => t.text).join('');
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
      if (!live || !canvas || !box || !current.boxes.length) return;
      const { w, h } = current.bounds;
      const fit = Math.min((box.clientWidth - 24) / w, (box.clientHeight - 24) / h, 1), dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${w * fit}px`;
      canvas.style.height = `${h * fit}px`;
      canvas.width = Math.max(1, Math.round(w * fit * dpr));
      canvas.height = Math.max(1, Math.round(h * fit * dpr));
      drawScene(canvas.getContext('2d')!, current, readIcons(), { scale: fit * dpr, background: background === 'none' && !pptx ? undefined : paper, font });
    };
    draw();
    void loadFonts(current).then(draw);
    window.addEventListener('resize', draw);
    return () => { live = false; window.removeEventListener('resize', draw); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 읽기 함수는 매번 같은 일을 한다
  }, [current, background, paper, font, pptx]);

  async function pngBlob(): Promise<Blob> {
    await loadFonts(current);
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
          : new Blob([buildPptx(scenes, { background: paper, text: palette['--text'], iconPng: iconPng(readIcons()) })], { type: PPTX_TYPE });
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
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={notes} data-testid="aa-image-notes" onChange={(e) => { setMessage(null); setNotes(e.target.checked); }} /> 메모 넣기
            </label>
            {pptx && <span style={caption}>PowerPoint에서 상자를 옮기면 연결선이 따라옵니다. 관계 이름은 따로 옮겨야 합니다.</span>}
            {small.length > 0 && <div role="status" data-testid="aa-image-small" style={{ fontSize: 12, color: 'var(--warning)' }}>
              <Icon name="alert" size={14} /> 그림이 커서 슬라이드 글자가 작습니다: {small.map((s) => `${s.title} ${smallestPoint(s.scene.bounds).toFixed(1)}pt`).join(', ')}. 표현 수준을 낮추거나 내부 구성으로 나눠 보세요.
            </div>}
          </div>
          <div style={{ display: 'grid', placeItems: 'center', minWidth: 0, minHeight: 0, overflow: 'hidden', background: 'var(--bg)' }}>
            {empty ? <span style={{ color: 'var(--text-secondary)' }}>이 View에는 내보낼 그림이 없습니다.</span>
              : <canvas ref={canvasRef} role="img" aria-label={`${viewTitle(model, view)} 미리보기`} data-testid="aa-image-preview" style={{ border: '1px solid var(--border)', background: background === 'none' && !pptx ? 'repeating-conic-gradient(var(--border-strong) 0 25%, var(--text-muted) 0 50%) 0 0 / 16px 16px' : undefined }} />}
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
