'use client';

// 휴대폰용 Studio: 보기만 한다. 편집 스토어(studio-store)를 쓰지 않고 읽기 API만 부른다.
// 스토어의 load()는 끊긴 연결을 고쳐 저장할 수 있어, 열어 보기만 해도 설계가 바뀔 수 있기 때문이다.
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { Background, ReactFlow, ReactFlowProvider, useReactFlow, type ReactFlowInstance } from '@xyflow/react';
import Icon from '@/components/Icon';
import MarkdownPreview from '@/components/MarkdownPreview';
import { getAaProject, getDraft, getTypeRegistry, listRequirements } from '@/lib/aa/architecture-api';
import type { ApiFlow, ArchitectureModel, Component, Relation, Requirement, TypeRegistry, View } from '@/lib/aa/architecture-types';
import { BASIS_LABEL } from '@/lib/aa/basis';
import { DETAIL_LEVELS, detailLines, type DetailLevel } from '@/lib/aa/detail-level';
import { componentPath, detailViewOf, isDetailView, ROOT_VIEW, viewTitle } from '@/lib/aa/detail-views';
import { AUTH_LABEL, renderSource, type AuthRole } from '@/lib/aa/flow-mermaid';
import { repairFlows } from '@/lib/aa/flow-ops';
import { toFlow, type AaFlowEdge, type AaFlowNode } from '@/lib/aa/graph-mapper';
import { flowsWith, layerSpots } from '@/lib/aa/layer-links';
import { relationSummary, repairOnLoad } from '@/lib/aa/model-ops';
import { isOpsRelationType, OPS_RELATION_LABEL } from '@/lib/aa/ops-relations';
import ComponentNode from './ComponentNode';
import ContainerNode from './ContainerNode';
import GroupNode from './GroupNode';
import { useDisplayPrefs } from './LayoutBar';
import MermaidPreview from './MermaidPreview';
import NoteNode from './NoteNode';
import { typeMeta } from './palette-meta';
import RelationEdge from './RelationEdge';
import { ViewerContext } from './viewer-context';

const nodeTypes = { component: ComponentNode, group: GroupNode, note: NoteNode, container: ContainerNode };
const edgeTypes = { relation: RelationEdge };
const FIT = { maxZoom: 1, padding: 0.08 };
const READABLE = 0.7;   // 이보다 줄이면 상자 글자를 읽기 어렵다
const INFRA = process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false';

type Data = { name: string; revision: number; model: ArchitectureModel; registry: TypeRegistry; requirements: Requirement[] };
type Place = { screen: string; mode: 'canvas' | 'list'; pick: { kind: 'node' | 'edge'; id: string } | null; /** 다른 곳에서 옮겨 왔으면 크게 맞춘다 */ jumped: boolean };

const FLOWS = 'flows';
const muted: CSSProperties = { color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.5 };
const bar: CSSProperties = { flex: 'none', display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', borderBottom: '1px solid var(--border)' };
const touch: CSSProperties = { height: 44 };
const pickStyle: CSSProperties = { ...touch, flex: 1, minWidth: 0, fontSize: 16 };

export default function StudioViewer({ projectId }: { projectId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    async function load() {
      const [project, draft, registry, requirements] = await Promise.all([
        getAaProject(projectId), getDraft(projectId), getTypeRegistry(),
        // 요구사항을 못 읽어도 구성도는 보인다
        listRequirements(projectId, { limit: 200, offset: 0 }).then((r) => r.data ?? [], () => [] as Requirement[]),
      ]);
      // 끊긴 연결은 그리는 동안만 고친다. 저장하지 않는다
      const model = repairOnLoad(repairFlows(draft.model).model).model;
      if (live) setData({ name: project.name, revision: draft.revision, model, registry, requirements });
    }
    load().catch((e) => { if (live) setError(e instanceof Error ? e.message : '설계를 불러오지 못했습니다.'); });
    return () => { live = false; };
  }, [projectId, attempt]);

  return (
    <div data-testid="aa-viewer" style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--bg)', color: 'var(--text)', fontSize: 14 }}>
      <header style={{ ...bar, padding: '6px 12px 6px 4px' }}>
        <Link href={`/aa/projects/${projectId}`} aria-label="프로젝트로 돌아가기" className="ui-btn ui-btn-ghost ui-btn-icon" style={{ width: 44, ...touch }}><Icon name="arrow-left" size={20} /></Link>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 16, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{data?.name ?? 'Studio'}</h1>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>보기 전용 · 편집은 넓은 화면에서{data ? ` · rev ${data.revision}` : ''}</div>
        </div>
      </header>
      {error ? (
        <div role="alert" style={{ padding: 24, display: 'grid', gap: 12, justifyItems: 'start' }}>
          {error}
          <button type="button" className="ui-btn" style={touch} onClick={() => { setError(''); setAttempt((n) => n + 1); }}>다시 시도</button>
        </div>
      ) : data
        ? <ReactFlowProvider><Viewer projectId={projectId} data={data} /></ReactFlowProvider>
        : <div role="status" style={{ ...muted, padding: 24 }}>설계를 불러오는 중…</div>}
    </div>
  );
}

/** 상세 화면·요구사항에서 넘어오는 ?flow=, ?focus= (편집 Studio와 같은 주소) */
function startPlace(model: ArchitectureModel): Place & { flowId: string | null } {
  const query = new URLSearchParams(window.location.search);
  const first = Object.keys(model.flows ?? {})[0] ?? null;
  if (query.has('flow')) {
    const id = query.get('flow') || '';
    return { screen: FLOWS, mode: 'canvas', pick: null, jumped: false, flowId: model.flows?.[id] ? id : first };
  }
  const focus = query.get('focus');
  const has = (v: View) => v.nodes.find((n) => n.componentId === focus);
  const view = focus ? model.views.find((v) => v.id === ROOT_VIEW && has(v)) ?? model.views.find(has) : undefined;
  const node = view && has(view);
  return { screen: view?.id ?? ROOT_VIEW, mode: 'canvas', pick: node ? { kind: 'node', id: node.id } : null, jumped: Boolean(node), flowId: first };
}

function Viewer({ projectId, data }: { projectId: string; data: Data }) {
  const { model, registry, requirements } = data;
  const [start] = useState(() => startPlace(model));
  const [place, setPlace] = useState<Place>(start);
  const [flowId, setFlowId] = useState(start.flowId);
  const display = useDisplayPrefs(projectId);
  const view = model.views.find((v) => v.id === place.screen);
  const flows = Object.values(model.flows ?? {});

  const go = useCallback((screen: string, nodeId?: string) => setPlace((cur) => ({
    screen, mode: nodeId ? 'canvas' : cur.mode, pick: nodeId ? { kind: 'node', id: nodeId } : null, jumped: Boolean(nodeId),
  })), []);
  const openFlow = (id: string) => { setFlowId(id); go(FLOWS); };
  const viewer = useMemo(() => ({ registry }), [registry]);

  const groups: [string, View[]][] = [
    ['내부 구성', model.views.filter(isDetailView)],
    ['Deployment', model.views.filter((v) => v.kind === 'deployment')],
    ...(INFRA ? [['AWS', model.views.filter((v) => v.kind === 'aws')], ['K8s', model.views.filter((v) => v.kind === 'kubernetes')]] as [string, View[]][] : []),
  ];
  const node = view && place.pick?.kind === 'node' ? view.nodes.find((n) => n.id === place.pick!.id) : undefined;
  const component = node?.componentId ? model.components[node.componentId] : undefined;
  const edge = view && place.pick?.kind === 'edge' ? view.edges.find((e) => e.id === place.pick!.id) : undefined;
  const relation = edge ? model.relations[edge.relationId] : undefined;
  const close = () => setPlace((cur) => ({ ...cur, pick: null, jumped: false }));

  return (
    <ViewerContext.Provider value={viewer}>
      <div style={bar}>
        <select className="ui-input" aria-label="볼 화면" value={place.screen} onChange={(e) => go(e.target.value)} style={pickStyle}>
          <option value={ROOT_VIEW}>Logical</option>
          {groups.map(([label, views]) => views.length > 0 && (
            <optgroup key={label} label={label}>{views.map((v) => <option key={v.id} value={v.id}>{label === '내부 구성' ? '' : `${label} · `}{viewTitle(model, v)}</option>)}</optgroup>
          ))}
          {flows.length > 0 && <option value={FLOWS}>API Flow ({flows.length})</option>}
        </select>
        {view && <>
          <select className="ui-input" aria-label="표현 수준" value={display.level} onChange={(e) => display.update({ level: e.target.value as DetailLevel })} style={{ ...touch, flex: 'none', width: 84, fontSize: 16 }}>
            {DETAIL_LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
          <button type="button" className="ui-btn" style={{ ...touch, flex: 'none' }} aria-pressed={place.mode === 'list'}
            onClick={() => setPlace((cur) => ({ ...cur, mode: cur.mode === 'list' ? 'canvas' : 'list', pick: null, jumped: false }))}>{place.mode === 'list' ? '그림' : '목록'}</button>
        </>}
      </div>

      <div className="ui-viewer-body">
      {!view ? <FlowView model={model} flows={flows} flowId={flowId} requirements={requirements} onPick={setFlowId} onComponent={(id) => {
        const home = model.views.find((v) => v.id === ROOT_VIEW && v.nodes.some((n) => n.componentId === id)) ?? model.views.find((v) => v.nodes.some((n) => n.componentId === id));
        const target = home?.nodes.find((n) => n.componentId === id);
        if (home && target) go(home.id, target.id);
      }} />
        : place.mode === 'list' ? <ComponentList model={model} view={view} registry={registry} onPick={(id) => go(view.id, id)} />
          : <Canvas model={model} view={view} registry={registry} level={display.level} place={place} onPick={(pick) => setPlace((cur) => ({ ...cur, pick, jumped: false }))} />}

      {view && place.mode === 'canvas' && (component || relation || (node && (node.label || node.text))) && (
        <section aria-label="고른 항목" data-testid="aa-viewer-sheet" className="ui-viewer-sheet" style={{ overflow: 'auto', background: 'var(--surface)', padding: '4px 4px 20px 16px', overflowWrap: 'anywhere' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, position: 'sticky', top: -4, background: 'var(--surface)', zIndex: 1 }}>
            <h2 style={{ flex: 1, minWidth: 0, margin: 0, fontSize: 16, fontWeight: 600 }}>
              {component?.name ?? (relation ? <>{model.components[relation.from]?.name ?? '?'} <Icon name="arrow-right" /> {model.components[relation.to]?.name ?? '?'}</> : node?.kind === 'note' ? '메모' : node?.label)}
            </h2>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" style={{ width: 44, ...touch }} aria-label="닫기" onClick={close}><Icon name="x" size={20} /></button>
          </div>
          <div style={{ paddingRight: 12 }}>
            {component && <ComponentInfo model={model} view={view} component={component} registry={registry} requirements={requirements} go={go} openFlow={openFlow} />}
            {relation && <>
              <div style={muted}>{relationName(relation)}</div>
              {relationSummary(relation) && <Section title="속성">{relationSummary(relation)}</Section>}
              <Requirements ids={relation.requirementIds} all={requirements} />
            </>}
            {!component && !relation && node?.text && <div style={{ whiteSpace: 'pre-wrap' }}>{node.text}</div>}
          </div>
        </section>
      )}
      </div>
    </ViewerContext.Provider>
  );
}

const relationName = (r: Relation) => (isOpsRelationType(r.type) ? OPS_RELATION_LABEL[r.type] : [r.type === 'calls' ? '호출' : r.type, r.label].filter(Boolean).join(' · '));

/** 전체를 맞추면 글자를 못 읽는 구성도는 읽을 수 있는 크기로 왼쪽 위 컴포넌트부터 보인다 */
function openReadable(flow: ReactFlowInstance<AaFlowNode, AaFlowEdge>, box: HTMLElement) {
  const all = flow.getNodesBounds(flow.getNodes()), w = box.clientWidth, h = box.clientHeight;
  if (Math.min(w / all.width, h / all.height) * 0.9 >= READABLE) return;
  const spots = flow.getNodes().filter((n) => n.type === 'component').map((n) => flow.getNodesBounds([n]));
  const first = spots.sort((a, b) => a.x + a.y - b.x - b.y)[0];
  if (!first) return;
  const along = (start: number, size: number, at: number, room: number) => (size * READABLE <= room - 32
    ? (room - size * READABLE) / 2 - start * READABLE
    : Math.min(24 - start * READABLE, room / 2 - at * READABLE));
  void flow.setViewport({ zoom: READABLE, x: along(all.x, all.width, first.x + first.width / 2, w), y: along(all.y, all.height, first.y + first.height / 2, h) });
}

function Canvas({ model, view, registry, level, place, onPick }: {
  model: ArchitectureModel; view: View; registry: TypeRegistry; level: DetailLevel; place: Place; onPick: (pick: Place['pick']) => void;
}) {
  const { fitView, setCenter, getInternalNode, getZoom } = useReactFlow();
  const { pick, jumped } = place;
  const box = useRef<HTMLDivElement>(null);
  const flow = useMemo(() => toFlow(model, view.id, new Set(pick?.kind === 'node' ? [pick.id] : []), new Map(), new Map(), null, new Set(), { level, registry }), [model, view.id, pick, level, registry]);
  const edges = useMemo(() => flow.edges.map((e) => ({ ...e, selected: pick?.kind === 'edge' && pick.id === e.id })), [flow.edges, pick]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!pick) return;
      if (jumped) { void fitView({ nodes: [{ id: pick.id }], maxZoom: 1, padding: 0.4, duration: 250 }); return; }
      // 아래에 열린 정보에 가리지 않게, 누른 상자를 남은 자리 가운데로 옮긴다
      const node = pick.kind === 'node' ? getInternalNode(pick.id) : undefined;
      if (node?.type !== 'component' || !node.measured.width || !node.measured.height) return;
      const at = node.internals.positionAbsolute;
      void setCenter(at.x + node.measured.width / 2, at.y + node.measured.height / 2, { zoom: Math.max(getZoom(), READABLE), duration: 200 });
    }, 80);
    return () => clearTimeout(t);
  }, [pick, jumped, fitView, setCenter, getInternalNode, getZoom]);

  return (
    <div ref={box} data-testid="aa-viewer-canvas" style={{ flex: 1, minWidth: 0, minHeight: 0, position: 'relative', '--xy-background-color': 'var(--bg)', '--xy-edge-stroke': 'var(--text-muted)' }}>
      {flow.nodes.length === 0
        ? <div style={{ ...muted, height: '100%', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>아직 그린 컴포넌트가 없습니다. 넓은 화면에서 그릴 수 있습니다.</div>
        : <ReactFlow key={view.id} nodes={flow.nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
            nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} deleteKeyCode={null} zoomOnDoubleClick={false}
            onNodeClick={(_, n) => onPick({ kind: 'node', id: n.id })} onEdgeClick={(_, e) => onPick({ kind: 'edge', id: e.id })} onPaneClick={() => onPick(null)}
            colorMode="dark" elevateNodesOnSelect={false} zIndexMode="manual" fitView fitViewOptions={FIT} onInit={(instance) => { if (!jumped && box.current) openReadable(instance, box.current); }} minZoom={0.1}>
            <Background gap={16} />
          </ReactFlow>}
      {flow.nodes.length > 0 && <button type="button" className="ui-btn" style={{ ...touch, position: 'absolute', right: 12, top: 12, zIndex: 5 }} onClick={() => void fitView({ ...FIT, duration: 200 })}>전체 보기</button>}
    </div>
  );
}

function ComponentList({ model, view, registry, onPick }: { model: ArchitectureModel; view: View; registry: TypeRegistry; onPick: (nodeId: string) => void }) {
  const rows = view.nodes.flatMap((n) => { const c = n.componentId ? model.components[n.componentId] : undefined; return c ? [{ id: n.id, c }] : []; })
    .sort((a, b) => a.c.name.localeCompare(b.c.name, 'ko'));
  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
      {rows.length === 0 && <div style={{ ...muted, padding: 24 }}>아직 그린 컴포넌트가 없습니다.</div>}
      {rows.map(({ id, c }) => (
        <button key={id} type="button" className="ui-row" onClick={() => onPick(id)} style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 56, padding: '8px 16px', textAlign: 'left', border: 0, borderBottom: '1px solid var(--border)', color: 'var(--text)', font: 'inherit' }}>
          <Icon name={typeMeta(c.type, registry).icon} color="var(--text-secondary)" />
          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{c.name}<span style={{ ...muted, display: 'block' }}>{c.technology || registry.types[c.type]?.label || c.type}</span></span>
          <Icon name="chevron-right" color="var(--text-muted)" />
        </button>
      ))}
    </div>
  );
}

function ComponentInfo({ model, view, component, registry, requirements, go, openFlow }: {
  model: ArchitectureModel; view: View; component: Component; registry: TypeRegistry; requirements: Requirement[]; go: (screen: string, nodeId?: string) => void; openFlow: (id: string) => void;
}) {
  const detail = detailViewOf(model, component.id);
  const label = registry.types[component.type]?.label ?? component.type;
  const lines = [...detailLines(component, 'technical', registry), ...Object.entries(component.custom ?? {}).map(([k, v]) => `${k}: ${v}`)];
  const logical = component.layer === 'logical';
  const spots = logical ? layerSpots(model, component.id).filter((s) => INFRA || s.layer === 'deployment') : [];
  const flows = logical ? flowsWith(model, component.id) : [];
  const nodeOf = (id: string) => view.nodes.find((n) => n.componentId === id)?.id;
  const links = view.edges.flatMap((e) => {
    const r = model.relations[e.relationId];
    const out = r?.from === component.id;
    if (!r || (!out && r.to !== component.id)) return [];
    const other = out ? r.to : r.from;
    return [{ id: e.id, out, name: model.components[other]?.name ?? '?', node: nodeOf(other), text: [relationName(r), r.protocol].filter(Boolean).join(' · ') }];
  });
  return <>
    <div style={muted}>{[label, component.technology, component.basis && `근거: ${BASIS_LABEL[component.basis]}`].filter(Boolean).join(' · ')}</div>
    {detail && detail.id !== view.id && <button type="button" className="ui-btn" style={{ ...touch, marginTop: 8 }} onClick={() => go(detail.id)}><Icon name="layers" /> 내부 구성 보기</button>}
    {component.description && <Section title="설명"><MarkdownPreview content={component.description} /></Section>}
    {lines.length > 0 && <Section title="속성">{lines.map((line) => <div key={line}>{line}</div>)}</Section>}
    {links.length > 0 && <Section title="연결">{links.map((l) => (
      <Go key={l.id} onClick={l.node ? () => go(view.id, l.node) : undefined}><span role="img" aria-label={l.out ? '나가는 연결' : '들어오는 연결'}><Icon name={l.out ? 'arrow-right' : 'arrow-left'} /></span> {l.name}<span style={{ ...muted, marginLeft: 8 }}>{l.text}</span></Go>
    ))}</Section>}
    {spots.length > 0 && <Section title="실행 위치">{spots.map((s) => <Go key={s.nodeId} onClick={() => go(s.viewId, s.nodeId)}>{s.label}</Go>)}</Section>}
    {flows.length > 0 && <Section title="API Flow">{flows.map((f) => <Go key={f.id} onClick={() => openFlow(f.id)}>{f.name}</Go>)}</Section>}
    <Requirements ids={component.requirementIds} all={requirements} />
  </>;
}

function FlowView({ model, flows, flowId, requirements, onPick, onComponent }: {
  model: ArchitectureModel; flows: ApiFlow[]; flowId: string | null; requirements: Requirement[]; onPick: (id: string) => void; onComponent: (id: string) => void;
}) {
  const flow = flows.find((f) => f.id === flowId) ?? flows[0];
  const source = useMemo(() => (flow ? renderSource(flow, model, { nameFor: (id) => componentPath(model, id) }).source : ''), [flow, model]);
  if (!flow) return <div style={{ ...muted, padding: 24 }}>아직 흐름이 없습니다.</div>;
  const roles = (Object.keys(AUTH_LABEL) as AuthRole[]).filter((role) => flow.auth?.[role]);
  return (
    <div data-testid="aa-viewer-flow" style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '12px 16px 24px', overflowWrap: 'anywhere' }}>
      <select className="ui-input" aria-label="API Flow" value={flow.id} onChange={(e) => onPick(e.target.value)} style={{ ...pickStyle, width: '100%' }}>
        {flows.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      {flow.endpoint && <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13, marginTop: 12 }}>{flow.endpoint.method} {flow.endpoint.path}</div>}
      {flow.description && <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{flow.description}</p>}
      <div style={{ overflowX: 'auto', margin: '12px -16px 0', padding: '0 16px' }}><MermaidPreview source={source} label={`${flow.name} 시퀀스`} actualSize /></div>
      <Section title="참여">{flow.participantIds.map((id) => <Go key={id} onClick={() => onComponent(id)}>{componentPath(model, id)}</Go>)}</Section>
      {flow.outcomes.length > 0 && <Section title="결과">{flow.outcomes.map((o) => (
        <div key={o.id} style={{ color: o.kind === 'success' ? 'var(--success)' : 'var(--danger)' }}><Icon name={o.kind === 'success' ? 'check' : 'x'} /> {o.kind === 'success' ? '성공' : '실패'} · {o.label}</div>
      ))}</Section>}
      {roles.length > 0 && <Section title="인증·데이터 경계">{roles.map((role) => <div key={role}>{AUTH_LABEL[role]}: {componentPath(model, flow.auth![role]!)}</div>)}</Section>}
      <Requirements ids={flow.requirementIds} all={requirements} />
    </div>
  );
}

function Requirements({ ids, all }: { ids?: string[]; all: Requirement[] }) {
  const linked = all.filter((r) => ids?.includes(r.id));
  return linked.length > 0 && <Section title="요구사항">{linked.map((r) => <div key={r.id}>{r.code} · {r.title}</div>)}</Section>;
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div style={{ marginTop: 16, display: 'grid', gap: 4, lineHeight: 1.6 }}><h3 style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>{title}</h3>{children}</div>
);
const Go = ({ onClick, children }: { onClick?: () => void; children: ReactNode }) => (onClick
  ? <button type="button" className="ui-link" style={{ display: 'block', minHeight: 44, textAlign: 'left' }} onClick={onClick}>{children}</button>
  : <div>{children}</div>);
