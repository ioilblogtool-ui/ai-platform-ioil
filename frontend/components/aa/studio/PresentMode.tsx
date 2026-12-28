'use client';

// 발표 모드: 지금 설계를 전체 화면에서 한 장씩 넘겨 본다. 아무것도 바꾸거나 저장하지 않는다.
// 캔버스 노드는 휴대폰 보기처럼 ViewerContext 안에서 그려 편집 동작이 없다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import Icon from '@/components/Icon';
import type { ArchitectureModel, TypeRegistry } from '@/lib/aa/architecture-types';
import { edgeMarks } from '@/lib/aa/boundary';
import { DETAIL_LEVELS, type DetailLevel } from '@/lib/aa/detail-level';
import { componentPath } from '@/lib/aa/detail-views';
import { renderSource } from '@/lib/aa/flow-mermaid';
import { toFlow } from '@/lib/aa/graph-mapper';
import { neighbours, presentPages, type PresentPage } from '@/lib/aa/present';
import { isPurpose, PURPOSE_LABEL, purposeCounts, type LineKey } from '@/lib/aa/relation-purpose';
import ComponentNode from './ComponentNode';
import ContainerNode from './ContainerNode';
import GroupNode from './GroupNode';
import MermaidPreview from './MermaidPreview';
import NoteNode from './NoteNode';
import RelationEdge from './RelationEdge';
import { ViewerContext } from './viewer-context';

const nodeTypes = { component: ComponentNode, group: GroupNode, note: NoteNode, container: ContainerNode };
const edgeTypes = { relation: RelationEdge };
const FIT = { padding: 0.06, maxZoom: 1.6 };
const INFRA = process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false';
const THEME_KEY = 'aa:present-theme';
type Theme = 'light' | 'dark';

const savedTheme = (): Theme => { try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };

export default function PresentMode({ projectName, model, startId, registry, level: initialLevel, marks, hiddenLines, onClose }: {
  projectName: string; model: ArchitectureModel; /** 보고 있던 View나 API Flow */ startId: string; registry: TypeRegistry | null; level: DetailLevel;
  marks: { show: boolean; baseViewId: string | null }; hiddenLines: ReadonlySet<LineKey>; onClose: () => void;
}) {
  const pages = useMemo(() => presentPages(model, { infra: INFRA }), [model]);
  const [index, setIndex] = useState(() => Math.max(0, pages.findIndex((p) => p.id === startId)));
  const [level, setLevel] = useState(initialLevel);
  const [notes, setNotes] = useState(true);
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const root = useRef<HTMLDivElement>(null);
  const page = pages[index];
  const last = pages.length - 1;
  const go = useCallback((to: number) => setIndex(Math.max(0, Math.min(last, to))), [last]);
  const viewer = useMemo(() => (registry ? { registry } : null), [registry]);
  const hasNotes = page?.kind === 'view' && Boolean(model.views.find((v) => v.id === page.id)?.nodes.some((n) => n.kind === 'note'));

  // 전체 화면은 브라우저가 막을 수 있다. 막혀도 창을 채운 채로 발표할 수 있다
  useEffect(() => {
    const el = root.current!;
    let full = false;
    el.focus();
    el.requestFullscreen?.().catch(() => undefined);
    const onChange = () => {
      if (document.fullscreenElement === el) full = true;
      else if (full) onClose();   // 전체 화면의 Esc는 keydown으로 오지 않는다
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => undefined);
    };
  }, [onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const on = (e.target as HTMLElement).tagName;
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (on === 'SELECT' || (on === 'BUTTON' && (e.key === ' ' || e.key === 'Enter'))) return;
    const to = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key) ? index + 1
      : ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key) ? index - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
    if (to !== null) { e.preventDefault(); go(to); }
  };
  const flip = () => setTheme((cur) => {
    const next = cur === 'light' ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, next); } catch { /* 저장하지 못해도 이번에는 바뀐다 */ }
    return next;
  });
  // 고른 뒤 화살표 키가 다시 장을 넘기도록 초점을 돌려준다
  const back = () => root.current?.focus();

  return createPortal(
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label="발표 모드" data-testid="aa-present" data-theme={theme} data-service="aa" onKeyDown={onKeyDown}
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', flexDirection: 'column', background: 'var(--bg)', color: 'var(--text)', outline: 'none' }}>
      <header style={{ flex: 'none', display: 'flex', alignItems: 'baseline', gap: 12, padding: '16px 24px 8px' }}>
        <h1 data-testid="aa-present-title" style={{ margin: 0, fontSize: 24, lineHeight: '32px', fontWeight: 600 }}>{page?.title ?? projectName}</h1>
        <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>{projectName}</span>
      </header>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {!page ? <div style={{ margin: 'auto', color: 'var(--text-secondary)' }}>아직 그린 화면이 없습니다.</div>
          : page.kind === 'flow' ? <FlowPage key={page.key} model={model} flowId={page.id} theme={theme} />
            : <ViewerContext.Provider value={viewer}><ReactFlowProvider key={page.key}><ViewPage model={model} page={page} registry={registry} level={level} notes={notes} theme={theme} marks={marks} hiddenLines={hiddenLines} /></ReactFlowProvider></ViewerContext.Provider>}
      </div>
      <footer style={{ flex: 'none', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 16px', borderTop: '1px solid var(--border)', background: 'var(--surface)' }}>
        <button className="ui-btn ui-btn-sm ui-btn-icon" aria-label="이전 장" disabled={index === 0} onClick={() => { go(index - 1); back(); }}><Icon name="chevron-left" /></button>
        <span data-testid="aa-present-count" style={{ fontSize: 13, minWidth: 48, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{pages.length ? index + 1 : 0} / {pages.length}</span>
        <button className="ui-btn ui-btn-sm ui-btn-icon" aria-label="다음 장" disabled={index >= last} onClick={() => { go(index + 1); back(); }} data-testid="aa-present-next"><Icon name="chevron-right" /></button>
        <select className="ui-input" aria-label="장 고르기" value={index} onChange={(e) => { go(Number(e.target.value)); back(); }} style={{ width: 280, height: 32, fontSize: 13 }}>
          {pages.map((p, i) => <option key={p.key} value={i}>{i + 1}. {p.label}</option>)}
        </select>
        <span style={{ flex: 1 }} />
        {hasNotes && <button className="ui-btn ui-btn-sm" aria-pressed={notes} onClick={() => { setNotes((v) => !v); back(); }}>{notes ? '메모 숨기기' : '메모 보이기'}</button>}
        {page?.kind === 'view' && <select className="ui-input" aria-label="표현 수준" value={level} onChange={(e) => { setLevel(e.target.value as DetailLevel); back(); }} style={{ width: 88, height: 32, fontSize: 13 }}>
          {DETAIL_LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
        </select>}
        <button className="ui-btn ui-btn-sm" onClick={() => { flip(); back(); }} data-testid="aa-present-theme">{theme === 'light' ? '어둡게' : '밝게'}</button>
        <button className="ui-btn ui-btn-sm" onClick={onClose} data-testid="aa-present-close">끝내기 (Esc)</button>
      </footer>
    </div>, document.body);
}

function ViewPage({ model, page, registry, level, notes, theme, marks, hiddenLines }: {
  model: ArchitectureModel; page: PresentPage; registry: TypeRegistry | null; level: DetailLevel; notes: boolean; theme: Theme;
  marks: { show: boolean; baseViewId: string | null }; hiddenLines: ReadonlySet<LineKey>;
}) {
  const { fitView } = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<string | null>(null);   // 누른 상자. 이웃만 진하게 보인다
  const view = model.views.find((v) => v.id === page.id)!;
  const flow = useMemo(() => {
    const out = toFlow(model, view.id, new Set(), new Map(), marks.show ? edgeMarks(model, view.id, marks.baseViewId) : new Map(), focus ? neighbours(model, view, focus) : null, hiddenLines, { level, registry });
    return notes ? out : { ...out, nodes: out.nodes.filter((n) => n.type !== 'note') };
  }, [model, view, marks, focus, hiddenLines, level, registry, notes]);
  const off = useMemo(() => { const counts = purposeCounts(model, view.id); return [...hiddenLines].filter(isPurpose).filter((k) => counts.has(k)).map((k) => PURPOSE_LABEL[k]); }, [model, view.id, hiddenLines]);

  // 전체 화면으로 커지거나 표현 수준이 바뀌면 다시 맞춘다
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const fit = () => { clearTimeout(timer); timer = setTimeout(() => void fitView(FIT), 60); };
    const watch = new ResizeObserver(fit);
    watch.observe(box.current!);
    return () => { clearTimeout(timer); watch.disconnect(); };
  }, [fitView, level, notes]);

  return (
    <div ref={box} className="ui-present" data-testid="aa-present-canvas" style={{ flex: 1, minWidth: 0, position: 'relative', '--xy-background-color': 'var(--bg)', '--xy-edge-stroke': 'var(--text-muted)' } as React.CSSProperties}>
      <ReactFlow id="aa-present" nodes={flow.nodes} edges={flow.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} colorMode={theme}
        nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} deleteKeyCode={null} zoomOnDoubleClick={false} disableKeyboardA11y
        elevateNodesOnSelect={false} zIndexMode="manual" minZoom={0.1} fitView fitViewOptions={FIT}
        onNodeClick={(_, n) => setFocus((cur) => (cur === n.id ? null : n.id))} onPaneClick={() => setFocus(null)} />
      {off.length > 0 && <div style={{ position: 'absolute', left: 24, bottom: 8, fontSize: 12, color: 'var(--text-secondary)' }}>숨긴 연결선: {off.join(', ')}</div>}
    </div>
  );
}

function FlowPage({ model, flowId, theme }: { model: ArchitectureModel; flowId: string; theme: Theme }) {
  const flow = model.flows?.[flowId];
  const source = useMemo(() => (flow ? renderSource(flow, model, { nameFor: (id) => componentPath(model, id) }).source : ''), [flow, model]);
  if (!flow) return null;
  return (
    <div data-testid="aa-present-flow" style={{ flex: 1, minWidth: 0, overflow: 'auto', padding: '8px 24px 24px' }}>
      {flow.endpoint && <div style={{ fontFamily: 'var(--font-mono)', fontSize: 16, marginBottom: 8 }}>{flow.endpoint.method} {flow.endpoint.path}</div>}
      {flow.description && <p style={{ margin: '0 0 16px', fontSize: 16, lineHeight: 1.6, whiteSpace: 'pre-wrap', maxWidth: 960 }}>{flow.description}</p>}
      {/* 그림은 칸 너비에 맞춰 커지므로 칸의 너비를 정해 준다 */}
      <div style={{ maxWidth: 1200, margin: '0 auto' }}><MermaidPreview source={source} label={`${flow.name} 시퀀스`} light={theme === 'light'} /></div>
    </div>
  );
}
