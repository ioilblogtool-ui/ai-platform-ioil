'use client';

// SCR-06 Architecture Studio: Toolbar + Palette + React Flow Canvas + PropertyInspector
import '@xyflow/react/dist/style.css';   // D-03: React Flow 기본 CSS만 inline 규칙의 예외
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, useReactFlow, type Node } from '@xyflow/react';
import { useStudio, type SaveState } from '@/lib/aa/studio-store';
import { toFlow } from '@/lib/aa/graph-mapper';
import { clearSpot, referenceCandidates } from '@/lib/aa/model-ops';
import { flowHighlight } from '@/lib/aa/flow-ops';
import { isDetailView, viewTitle } from '@/lib/aa/detail-views';
import FlowPanel from './FlowPanel';
import { edgeMarks, resolveBaseView } from '@/lib/aa/boundary';
import BoundaryBar, { useBoundaryPrefs } from './BoundaryBar';
import LayoutBar, { useDisplayPrefs } from './LayoutBar';
import LineFilterBar, { hasOpsContent } from './LineFilterBar';
import { relationLayer } from '@/lib/aa/ops-relations';
import { isPurpose, purposeCounts, purposeReader, showsPurposes, type LineKey } from '@/lib/aa/relation-purpose';
import { shouldWarnOnLeave } from '@/lib/aa/autosave';
import { modelByteSize } from '@/lib/aa/architecture-api';
import ComponentNode from './ComponentNode';
import GroupNode from './GroupNode';
import NoteNode from './NoteNode';
import RelationEdge from './RelationEdge';
import { ASSIST_ENABLED } from '@/lib/aa/detail-suggest';
import DetailAssistModal from './DetailAssistModal';
import PropertyInspector from './PropertyInspector';
import FailureImpactPanel from './FailureImpactPanel';
import { failureImpact } from '@/lib/aa/failure-impact';
import { StudioNotesProvider } from './StudioNotes';
import ImportMermaidModal from './ImportMermaidModal';
import ContainerNode from './ContainerNode';
import ViewTabs from './ViewTabs';
import LayerStrip, { RUN_LAYERS } from './LayerStrip';
import { comparablePlans, defaultPair } from '@/lib/aa/compare-plans';
import { transitionPlans } from '@/lib/aa/transition';
import LayerCoverageModal from './LayerCoverageModal';
import PatternModal from './PatternModal';
import DesignCheckPanel from './DesignCheckPanel';
import QuickFind from './QuickFind';
import PresentMode from './PresentMode';
import type { QuickAction, QuickItem } from '@/lib/aa/quick-find';
import { relationEdge } from '@/lib/aa/design-check';
import ExportImageModal from './ExportImageModal';
import ExportExcelModal from './ExportExcelModal';
import ServerTableModal from './ServerTableModal';
import DraftViewsModal from './DraftViewsModal';
import type { DraftKind } from '@/lib/aa/draft-views';
import AskAiModal from '../AskAiModal';
import PasteAnswerModal from '../PasteAnswerModal';
import PublishModal from '../PublishModal';
import type { ArchitectureModel } from '@/lib/aa/architecture-types';

/** 현재 View에서 선택한 노드 중 컴포넌트 노드의 componentId (Ask AI 범위) */
function selectedComponentIds(model: ArchitectureModel | null, viewId: string, nodeIds: string[]): string[] {
  const view = model?.views.find((v) => v.id === viewId);
  if (!view || !nodeIds.length) return [];
  const picked = new Set(nodeIds);
  return [...new Set(view.nodes.filter((n) => picked.has(n.id) && n.kind === 'component' && n.componentId).map((n) => n.componentId!))];
}
import type { InspectorEdits } from './SchemaForm';
import { CATEGORY_COLOR, DND_MIME, OPS_UI_ENABLED, PALETTE_CATEGORY_ORDER, paletteItems, REF_MIME, type PaletteItem } from './palette-meta';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { ServiceBrand, SwitchService } from '@/components/ServiceNav';

// React Flow가 렌더마다 새로 만들지 않도록 컴포넌트 밖에 둔다
const nodeTypes = { component: ComponentNode, group: GroupNode, note: NoteNode, container: ContainerNode };
const edgeTypes = { relation: RelationEdge };
const MODEL_WARN_BYTES = 900 * 1024;
// 팔레트 묶음 순서. View 종류에 맞지 않는 묶음은 항목이 없어 숨겨진다 (Sprint 7: deployment 추가)
const CATEGORY_ORDER = PALETTE_CATEGORY_ORDER;
// 새 노드를 놓을 때 커서가 노드 가운데쯤 오도록 (컴포넌트 168×56, 그룹 360×240, 노트 200×64)
const DROP_OFFSET: Record<string, { x: number; y: number }> = { component: { x: 84, y: 28 }, group: { x: 180, y: 120 }, note: { x: 100, y: 32 } };

const SAVE_LABEL: Record<SaveState, { text: string; color: string }> = {
  loading: { text: '불러오는 중', color: 'var(--text-muted)' },
  saved: { text: '저장됨', color: 'var(--success)' },
  dirty: { text: '변경사항 있음', color: 'var(--text-secondary)' },
  saving: { text: '저장 중…', color: 'var(--text)' },
  error: { text: '저장 실패', color: 'var(--danger)' },
  conflict: { text: '충돌', color: 'var(--warning)' },
};

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

function createInspectorEdits(): InspectorEdits & { clear: () => void; hasPending: () => boolean } {
  const pending = new Map<string, { apply: () => void; timer: ReturnType<typeof setTimeout> }>();
  const take = (id: string) => {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
    return entry.apply;
  };
  return {
    queue(id, apply) {
      take(id);
      if (apply) pending.set(id, { apply, timer: setTimeout(() => take(id)?.(), 300) });
    },
    flush(id) {
      if (id !== undefined) take(id)?.();
      else for (const key of Array.from(pending.keys())) take(key)?.();
    },
    clear() {
      for (const key of pending.keys()) take(key);
    },
    hasPending: () => pending.size > 0,
  };
}

// 렌더마다 새 객체를 넘기면 React Flow가 진행 중인 fitView의 대상 노드를 이 값으로 덮어쓴다
const FIT_OPTIONS = { maxZoom: 1 };

export default function ArchitectureStudio({ projectId }: { projectId: string }) {
  return (
    <ReactFlowProvider>
      <StudioNotesProvider key={projectId} projectId={projectId}><Studio projectId={projectId} /></StudioNotesProvider>
    </ReactFlowProvider>
  );
}

function Studio({ projectId }: { projectId: string }) {
  const router = useRouter();
  const s = useStudio();
  const { screenToFlowPosition, getInternalNode, fitView } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [importOpen, setImportOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);   // 하단 토스트 (가져오기·리뷰 저장 안내)
  const [modal, setModal] = useState<null | 'askai' | 'paste' | 'publish' | 'coverage' | 'pattern' | 'image' | 'excel' | 'servers'>(null);
  const [checkOpen, setCheckOpen] = useState(false);
  // 점검·장애 영향은 팔레트 자리에 열린다. 그때 팔레트 버튼은 칸을 닫고 팔레트를 보인다
  const togglePalette = useCallback(() => {
    const covered = checkOpen || Boolean(useStudio.getState().impactOrigin);
    setPaletteOpen((v) => covered || !v);
    setCheckOpen(false);
    useStudio.getState().showImpact(null);
  }, [checkOpen]);
  const [draftKind, setDraftKind] = useState<DraftKind | null>(null);   // 배치 초안 창
  const closeModal = useCallback(() => setModal(null), []);
  const openDraft = useCallback((kind: DraftKind) => { setModal(null); setImportNotice(null); setDraftKind(kind); }, []);
  const closeDraft = useCallback(() => setDraftKind(null), []);
  const [assistFor, setAssistFor] = useState<string | null>(null);   // AI 제안을 받을 내부 구성의 주인

  const [finding, setFinding] = useState(false);     // Ctrl+K 찾기
  const [presenting, setPresenting] = useState(false);
  const dialogOpen = Boolean(modal || importOpen || draftKind || assistFor || finding || presenting);

  const edits = useMemo(() => createInspectorEdits(), [projectId]);
  useEffect(() => {
    useStudio.getState().load(projectId);
    return () => {
      edits.flush();
      edits.clear();
      useStudio.getState().leave();
    };
  }, [projectId, edits]);
  useEffect(() => { edits.flush(); }, [s.selectedNodeIds, s.selectedEdgeIds, edits]);

  const openPublish = useCallback(async () => {
    edits.flush();
    if (useStudio.getState().saveState === 'dirty' || useStudio.getState().saveState === 'error') await useStudio.getState().save();
    const st = useStudio.getState();
    if (st.saveState === 'saved' && !st.recovery) { setImportNotice(null); setModal('publish'); }
    else setImportNotice('저장이 끝나지 않아 발행 창을 열지 않았습니다. 저장 상태를 확인하세요.');
  }, [edits]);

  // 비교 화면은 저장된 Draft를 읽으므로 먼저 저장한다
  const openCompare = useCallback(async (screen: 'decisions' | 'transition') => {
    edits.flush();
    if (['dirty', 'error'].includes(useStudio.getState().saveState)) await useStudio.getState().save();
    const st = useStudio.getState();
    if (st.model && st.saveState === 'saved' && !st.recovery) router.push(`/aa/projects/${projectId}/${screen === 'decisions' ? `decisions?compare=${defaultPair(st.model, st.viewId, RUN_LAYERS).join(',')}` : `transition?view=${encodeURIComponent(st.viewId)}`}`);
    else setImportNotice('저장이 끝나지 않아 비교 화면을 열지 않았습니다. 저장 상태를 확인하세요.');
  }, [edits, projectId, router]);

  const saveWithInspector = useCallback(() => {
    edits.flush();
    const current = useStudio.getState();
    if (current.saveState !== 'conflict') void current.save();
  }, [edits]);

  // 단축키 (04 §6.10). 입력 중(note·그룹 라벨·검색)에는 Ctrl+S 말고는 무시
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStudio.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveWithInspector(); return; }
      if (presenting) return;   // 발표 화면이 자기 키를 받는다
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();   // 브라우저의 주소창 검색 대신
        if (finding) setFinding(false);
        else if (st.model && !st.pendingDelete && !dialogOpen) { edits.flush(); setFinding(true); }
        return;
      }
      if (st.pendingDelete) { if (e.key === 'Escape') st.cancelDelete(); return; }
      if (isEditable(e.target) || dialogOpen) return;
      const key = e.key.toLowerCase();
      if (mod && !e.altKey && (key === 'z' || key === 'y')) {
        e.preventDefault();
        edits.flush();
        if (key === 'y' || e.shiftKey) st.redo(); else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); st.duplicateSelection(); return; }
      if (mod || e.altKey) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); st.requestDelete(); }
      else if (e.key === 'Escape') st.clearSelection();
      else if (e.key === 'f' || e.key === 'F') fitView({ maxZoom: 1, duration: 200 });
      else if (e.key === '[') { togglePalette(); }
      else if (e.key === ']') setInspectorOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fitView, saveWithInspector, edits, dialogOpen, finding, presenting, togglePalette]);

  // 저장 안 한 변경이 있으면 이탈 경고
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      const st = useStudio.getState();
      if (shouldWarnOnLeave(st.saveState, Boolean(st.model), edits.hasPending())) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [edits]);

  const view = s.model?.views.find((v) => v.id === s.viewId);
  const selected = useMemo(() => new Set(s.selectedNodeIds), [s.selectedNodeIds]);
  // V11 경고(배치안의 Process 위치)를 이 View의 노드에 표시 (Sprint 7)
  const warnMap = useMemo(() => new Map(s.placementWarnings.filter((w) => w.viewId === s.viewId && w.nodeId).map((w) => [w.nodeId!, w.message])), [s.placementWarnings, s.viewId]);
  // Sprint 8 (REL-07): 경계·데이터 표시. Logical은 경계 기준 배치안으로 추론
  const boundaryPrefs = useBoundaryPrefs(s.projectId);
  const display = useDisplayPrefs(s.projectId);
  const [dragging, setDragging] = useState(false);
  const baseViewId = s.model ? resolveBaseView(s.model, boundaryPrefs.baseViewId) : null;
  const marks = useMemo(() => (s.model && boundaryPrefs.show ? edgeMarks(s.model, s.viewId, baseViewId) : new Map()), [s.model, s.viewId, baseViewId, boundaryPrefs.show]);
  // Sprint 8 (FLW-06): 흐름을 고른 채 Logical이면 참여 노드·그 사이 calls만 강조
  const flowMarks = useMemo(() => (s.model && view?.kind === 'logical' ? flowHighlight(s.model, s.highlightFlowId) : null), [s.model, view?.kind, s.highlightFlowId]);
  // 장애 영향을 보는 동안에는 그 결과만 진하게 (흐름 강조보다 먼저)
  const impact = useMemo(() => (s.model && s.impactOrigin ? failureImpact(s.model, s.impactOrigin) : null), [s.model, s.impactOrigin]);
  const highlight = useMemo(() => (impact ? { componentIds: new Set(impact.levels.keys()), relationIds: impact.relationIds, levels: impact.levels } : flowMarks), [impact, flowMarks]);
  // 연결선 켜고 끄기: 운영 설계 레이어(Sprint 11 · OPS-06)와 호출의 용도 — 화면 상태(저장 안 함)
  const [hiddenLines, setHiddenLines] = useState<ReadonlySet<LineKey>>(() => new Set());
  const toggleLine = useCallback((key: LineKey) => setHiddenLines((cur) => {
    const next = new Set(cur);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  }), []);
  const showOpsBar = Boolean(OPS_UI_ENABLED && s.model && s.panel === 'canvas' && hasOpsContent(s.model, s.viewId));   // Q11: 숨김 빌드에서는 토글 없음(모두 표시)
  const purposes = useMemo(() => (s.model ? purposeCounts(s.model, s.viewId) : new Map()), [s.model, s.viewId]);
  // 토글이 보이지 않는 레이어는 숨기지 않는다
  const shownHidden = useMemo<ReadonlySet<LineKey>>(() => new Set([...hiddenLines].filter((key) => showOpsBar || isPurpose(key))), [hiddenLines, showOpsBar]);
  const showPurposes = s.panel === 'canvas' && showsPurposes(purposes, hiddenLines);
  const flow = useMemo(() => (s.model ? toFlow(s.model, s.viewId, selected, warnMap, marks, highlight, shownHidden, { level: display.level, registry: s.registry, dragging }) : { nodes: [], edges: [] }), [s.model, s.viewId, selected, warnMap, marks, highlight, shownHidden, display.level, s.registry, dragging]);

  // Sprint 8: Trace에서 넘어올 때 ?flow=<id>(빈 값이면 흐름 탭) / ?focus=<componentId> — 처음 모델이 왔을 때 한 번
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!s.model || deepLinked.current) return;
    deepLinked.current = true;
    const q = new URLSearchParams(window.location.search);
    if (q.has('flow')) useStudio.getState().openFlows(q.get('flow') || null);
    const focus = q.get('focus');
    if (focus) {
      const target = s.model.views.find((v) => v.id === 'view_logical' && v.nodes.some((n) => n.componentId === focus)) ?? s.model.views.find((v) => v.nodes.some((n) => n.componentId === focus));
      const node = target?.nodes.find((n) => n.componentId === focus);
      if (target && node) useStudio.getState().focusNode(target.id, node.id);
    }
  }, [s.model]);

  // 활성 View가 모델에서 사라지면(복원·다른 탭) Logical로 (Sprint 7 Q11)
  useEffect(() => {
    if (s.model && !s.model.views.some((v) => v.id === s.viewId)) useStudio.setState({ viewId: 'view_logical', selectedNodeIds: [], selectedEdgeIds: [] });
  }, [s.model, s.viewId]);
  // Inspector의 이동 버튼: 대상 노드로 화면을 맞춘다
  useEffect(() => {
    if (!s.focusNodeId) return;
    // View를 옮기면 짝이 여러 개일 수 있다. 고른 노드가 모두 보이게 맞춘다
    const st = useStudio.getState();
    // 선을 골랐으면 양 끝이 보이게 맞춘다
    const relationId = st.model?.views.find((v) => v.id === st.viewId)?.edges.find((e) => e.id === st.selectedEdgeIds[0])?.relationId;
    const ends = st.model && relationId ? relationEdge(st.model, relationId, st.viewId)?.nodeIds ?? [] : [];
    // 숨긴 선으로 이동하면 그 선이 보이게 켠다
    const relation = relationId ? st.model?.relations[relationId] : undefined;
    if (relation) {
      const keys: (LineKey | undefined)[] = [relationLayer(relation.type), purposeReader(st.model!)(relation)];
      setHiddenLines((cur) => (keys.some((k) => k && cur.has(k)) ? new Set([...cur].filter((k) => !keys.includes(k))) : cur));
    }
    const nodes = (st.selectedNodeIds.length ? st.selectedNodeIds : ends).map((id) => ({ id }));
    const t = setTimeout(() => { fitView({ ...(nodes.length ? { nodes } : {}), maxZoom: 1, duration: 250 }); useStudio.setState({ focusNodeId: null }); }, 60);
    return () => clearTimeout(t);
  }, [s.focusNodeId, s.viewId, fitView]);
  const edges = useMemo(() => flow.edges.map((e) => ({ ...e, selected: s.selectedEdgeIds.includes(e.id) })), [flow.edges, s.selectedEdgeIds]);
  const bytes = useMemo(() => (s.model ? modelByteSize(s.model) : 0), [s.model]);
  const items = useMemo(() => paletteItems(s.registry, view?.kind ?? 'logical', query), [s.registry, view?.kind, query]);
  // Sprint 8 (VIEW-05): 다른 View의 컴포넌트 (검색어로도 거름)
  const refs = useMemo(() => {
    const all = s.model ? referenceCandidates(s.model, s.viewId, s.registry) : [];
    const q = query.trim().toLowerCase();
    return q ? all.filter((r) => r.name.toLowerCase().includes(q) || r.type.toLowerCase().includes(q)) : all;
  }, [s.model, s.viewId, s.registry, query]);

  const addItem = useCallback((item: PaletteItem, pos: { x: number; y: number }) => {
    if (item.nodeKind === 'group') s.addGroup(pos);
    else if (item.nodeKind === 'note') s.addNote(pos);
    else s.addComponent(item.type, pos);
  }, [s]);

  const addAtCenter = useCallback((item: PaletteItem) => {
    const r = canvasRef.current?.getBoundingClientRect();
    const off = DROP_OFFSET[item.nodeKind] ?? DROP_OFFSET.component;
    const pos = r ? screenToFlowPosition({ x: r.left + r.width / 2 - off.x, y: r.top + r.height / 2 - off.y }) : { x: 0, y: 0 };
    const { model, viewId } = useStudio.getState();
    addItem(item, model && item.nodeKind === 'component' ? clearSpot(model, viewId, pos) : pos);
  }, [addItem, screenToFlowPosition]);

  const addRefAtCenter = useCallback((componentId: string) => {
    const r = canvasRef.current?.getBoundingClientRect();
    const pos = r ? screenToFlowPosition({ x: r.left + r.width / 2 - DROP_OFFSET.component.x, y: r.top + r.height / 2 - DROP_OFFSET.component.y }) : { x: 0, y: 0 };
    const { model, viewId, addReference } = useStudio.getState();
    addReference(componentId, model ? clearSpot(model, viewId, pos) : pos);
  }, [screenToFlowPosition]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const ref = e.dataTransfer.getData(REF_MIME);
    if (ref) {
      useStudio.getState().addReference(ref, screenToFlowPosition({ x: e.clientX - DROP_OFFSET.component.x, y: e.clientY - DROP_OFFSET.component.y }));
      return;
    }
    const type = e.dataTransfer.getData(DND_MIME);
    const item = paletteItems(useStudio.getState().registry, view?.kind ?? 'logical').find((i) => i.type === type);
    if (!item) return;
    const off = DROP_OFFSET[item.nodeKind] ?? DROP_OFFSET.component;
    addItem(item, screenToFlowPosition({ x: e.clientX - off.x, y: e.clientY - off.y }));
  }, [addItem, screenToFlowPosition, view?.kind]);

  // 드래그 종료: 노드 중심이 그룹 안이면 그 그룹으로, 밖이면 그룹에서 뺀다 (같이 끌린 부모가 있으면 부모만 판단)
  const onNodeDragStop = useCallback((_: unknown, _node: Node, dragged: Node[]) => {
    setDragging(false);
    const ids = new Set(dragged.map((n) => n.id));
    for (const n of dragged) {
      if (n.parentId && ids.has(n.parentId)) continue;
      const internal = getInternalNode(n.id);
      if (!internal) continue;
      const w = internal.measured.width ?? 0, h = internal.measured.height ?? 0;
      const p = internal.internals.positionAbsolute;
      useStudio.getState().reparentAt(n.id, { x: p.x + w / 2, y: p.y + h / 2 });
    }
  }, [getInternalNode]);

  // 찾기 창의 기능 목록. 지금 쓸 수 없는 것은 넣지 않는다
  const ready = Boolean(s.model) && !s.recovery && s.saveState !== 'loading';
  const startPresenting = () => { edits.flush(); setFinding(false); setPresenting(true); };
  const stopPresenting = useCallback(() => setPresenting(false), []);
  const presentMarks = useMemo(() => ({ show: boundaryPrefs.show, baseViewId }), [boundaryPrefs.show, baseViewId]);
  const open = (path: string) => () => router.push(`/aa/projects/${projectId}${path}`);
  const showModal = (name: NonNullable<typeof modal>) => () => { setImportNotice(null); setModal(name); };
  const commands: (QuickAction & { on: boolean; run: () => void })[] = [
    { id: 'present', label: '발표 모드', words: '전체 화면 프레젠테이션', on: ready, run: startPresenting },
    { id: 'check', label: '설계 점검', words: '검사', on: ready, run: () => { s.showImpact(null); useStudio.setState({ panel: 'canvas' }); setCheckOpen(true); } },
    { id: 'pattern', label: '패턴 넣기', on: ready, run: showModal('pattern') },
    { id: 'import', label: 'Mermaid 가져오기', on: ready && view?.kind === 'logical', run: () => { setImportNotice(null); setImportOpen(true); } },
    { id: 'export', label: '내보내기 (검토 자료·Mermaid)', words: 'AI', on: ready, run: showModal('askai') },
    { id: 'image', label: '이미지·PPT로 저장', words: 'png svg pptx 파워포인트 그림', on: ready && Boolean(view?.nodes.length), run: showModal('image') },
    { id: 'excel', label: 'Excel 목록으로 저장', words: '엑셀 xlsx', on: ready, run: showModal('excel') },
    { id: 'servers', label: '서버 표 넣기', words: '엑셀 붙여넣기', on: ready, run: showModal('servers') },
    { id: 'coverage', label: '연결 현황', words: '실행 위치 배치', on: ready, run: showModal('coverage') },
    { id: 'paste', label: '외부 AI 답변 붙여넣기', words: '리뷰', on: ready, run: showModal('paste') },
    { id: 'publish', label: '버전 발행', on: ready && s.saveState !== 'saving' && s.saveState !== 'conflict', run: () => void openPublish() },
    { id: 'requirements', label: '요구사항 화면', words: 'FR NFR', on: true, run: open('/requirements') },
    { id: 'reviews', label: '리뷰 화면', on: true, run: open('/reviews') },
    { id: 'decisions', label: '결정 기록 화면', words: 'ADR', on: true, run: open('/decisions') },
    { id: 'versions', label: '버전 화면', words: '이력', on: true, run: open('/versions') },
    { id: 'overview', label: '프로젝트 개요 화면', on: true, run: open('') },
  ];
  const pickFound = (item: QuickItem) => {
    setFinding(false);
    const st = useStudio.getState(), t = item.target;
    if (t.type === 'node') st.focusNode(t.viewId, t.nodeId);
    else if (t.type === 'relation') st.focusRelation(t.relationId);
    else if (t.type === 'view') st.setView(t.viewId);
    else if (t.type === 'flow') st.openFlows(t.flowId);
    else commands.find((c) => c.id === t.id)?.run();
  };

  if (s.loadError) {
    return (
      <div style={{ height: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)', color: 'var(--text-secondary)' }}>
        <div style={{ textAlign: 'center' }}>
          <div role="alert" style={{ marginBottom: 12 }}>{s.loadError}</div>
          <button onClick={() => router.push('/aa/projects')} className="ui-btn ui-btn-sm">목록으로</button>
        </div>
      </div>
    );
  }

  const label = SAVE_LABEL[s.saveState];

  return (
    <div inert={presenting} style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', color: 'var(--text)', fontFamily: 'var(--font-sans)', fontSize: 13 }}>
      {/* Toolbar */}
      <div style={{ height: 56, flexShrink: 0, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px', borderBottom: '1px solid var(--border)', background: 'var(--bg)' }}>
        <Link href="/aa/projects" title="프로젝트 목록" style={{ color: 'inherit', textDecoration: 'none' }}><ServiceBrand name="AA Workbench" /></Link>
        <Icon name="chevron-right" color="var(--text-muted)" />
        <b style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.projectName || '…'}</b>
        <button aria-label="되돌리기" title="되돌리기 (Ctrl/⌘+Z)" className="ui-btn ui-btn-ghost ui-btn-icon" data-testid="aa-undo"
          disabled={!s.past.length || s.importing || s.reloading || !!s.recovery || !!s.pendingDelete}
          onClick={() => { edits.flush(); s.undo(); }}><Icon name="undo" /></button>
        <button aria-label="다시 실행" title="다시 실행 (Ctrl/⌘+Shift+Z)" className="ui-btn ui-btn-ghost ui-btn-icon" data-testid="aa-redo"
          disabled={!s.future.length || s.importing || s.reloading || !!s.recovery || !!s.pendingDelete}
          onClick={() => { edits.flush(); s.redo(); }}><Icon name="redo" /></button>
        <button className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-find-open" title="컴포넌트·연결·화면·기능 찾기 (Ctrl/⌘+K)" disabled={!s.model}
          onClick={() => { edits.flush(); setFinding(true); }}><Icon name="search" /> 찾기</button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }} data-testid="aa-revision">Draft · rev {s.baseRevision || '–'}{s.baseVersion ? ` · base ${s.baseVersion.label}` : ''}</span>
        <div style={{ flex: 1 }} />
        {bytes > MODEL_WARN_BYTES && <span style={{ fontSize: 12, color: 'var(--warning)' }}>설계 크기 {Math.round(bytes / 1024)}KB (한도 1MB)</span>}
        <span data-testid="aa-save-state" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: label.color }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: label.color }} />{label.text}
        </span>
        {s.saveMessage && s.saveState !== 'conflict' && <span data-testid="aa-save-message" role={s.saveState === 'error' ? 'alert' : undefined} style={{ fontSize: 12, color: s.saveState === 'error' ? 'var(--danger)' : 'var(--text-muted)' }}>{s.saveMessage}</span>}
        <button onClick={startPresenting} disabled={!ready} className="ui-btn" data-testid="aa-present-open" title="전체 화면에서 구성도와 API Flow를 한 장씩 넘겨 보기">발표</button>
        <button onClick={() => void openPublish()} data-testid="aa-publish-open"
          disabled={!s.model || Boolean(s.recovery) || s.saveState === 'loading' || s.saveState === 'saving' || s.saveState === 'conflict'}
          title="저장된 Draft를 버전으로 발행 (저장 안 된 변경은 먼저 저장)" className="ui-btn">
          버전 발행
        </button>
        <button onClick={saveWithInspector} disabled={Boolean(s.recovery) || s.saveState === 'saving' || s.saveState === 'loading' || s.saveState === 'conflict'}
          title="저장 (Ctrl+S)" className="ui-btn ui-btn-primary">
          {s.saveState === 'error' ? '저장 재시도' : '저장'}
        </button>
        <SwitchService className="ui-btn ui-btn-ghost ui-btn-icon" compact />
      </div>
      <ViewTabs edits={edits} onAssist={ASSIST_ENABLED ? setAssistFor : undefined} onServerTable={() => setModal('servers')} onDraft={openDraft} onCompare={s.model && comparablePlans(s.model, RUN_LAYERS).length > 1 ? () => void openCompare('decisions') : undefined} onTransition={s.model && transitionPlans(s.model, RUN_LAYERS).length > 1 ? () => void openCompare('transition') : undefined} right={<>
        <button onClick={togglePalette} title="팔레트 접기·펴기 ([)" aria-label="팔레트 접기·펴기" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon"><Icon name="panel-left" /></button>
        <button onClick={() => router.push(`/aa/projects/${projectId}`)} className="ui-btn ui-btn-ghost ui-btn-sm">
          개요
        </button>
        <button onClick={() => router.push(`/aa/projects/${projectId}/requirements`)} className="ui-btn ui-btn-ghost ui-btn-sm">
          요구사항
        </button>
        <button onClick={() => { edits.flush(); setCheckOpen((v) => !v || Boolean(impact) || s.panel !== 'canvas'); s.showImpact(null); if (s.panel !== 'canvas') useStudio.setState({ panel: 'canvas' }); }} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-check-open"
          aria-pressed={checkOpen && !impact && s.panel === 'canvas'} disabled={!s.model || s.saveState === 'loading'} title="한 대뿐인 구성, 빠진 인증·timeout, 배치와 요구사항 누락 찾기">
          점검
        </button>
        <button onClick={() => { edits.flush(); setImportNotice(null); setModal('pattern'); }} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-pattern-open"
          disabled={!s.model || Boolean(s.recovery) || s.saveState === 'loading'} title="자주 쓰는 구성을 골라 지금 설계 옆에 넣기">
          패턴
        </button>
        <button onClick={() => { edits.flush(); setImportNotice(null); setImportOpen(true); }} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-import-open"
          disabled={!s.model || Boolean(s.recovery) || s.saveState === 'loading' || view?.kind !== 'logical'} title={view?.kind === 'logical' ? 'Mermaid flowchart를 붙여 넣어 노드·관계 만들기' : 'Mermaid 가져오기는 Logical View에서만'}>
          가져오기
        </button>
        <button onClick={() => { edits.flush(); setModal('askai'); }} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-askai-open"
          disabled={!s.model || s.saveState === 'loading'} title="외부 AI에 붙여넣을 검토 자료 · Mermaid 내보내기">
          내보내기
        </button>
        <button onClick={() => { edits.flush(); setModal('image'); }} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-image-open"
          disabled={!view?.nodes.length || Boolean(s.recovery) || s.saveState === 'loading'} title="지금 구성도를 PNG·SVG·PPTX 파일로 저장">
          이미지·PPT
        </button>
        <button onClick={() => { edits.flush(); setModal('excel'); }} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-excel-open"
          disabled={!s.model || Boolean(s.recovery) || s.saveState === 'loading'} title="기술·서버 사양·인터페이스·요구사항 목록을 Excel로 저장">
          Excel
        </button>
        <button onClick={() => setModal('paste')} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-paste-open" title="외부 AI 답변을 리뷰로 저장">
          답변 붙여넣기
        </button>
        <button onClick={() => router.push(`/aa/projects/${projectId}/reviews`)} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-reviews-open">
          리뷰
        </button>
        <button onClick={() => router.push(`/aa/projects/${projectId}/decisions`)} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-decisions-open">
          결정
        </button>
        <button onClick={() => router.push(`/aa/projects/${projectId}/versions`)} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-versions-open">
          버전
        </button>
        {s.baseVersion && <button onClick={() => router.push(`/aa/projects/${projectId}/compare?from=${s.baseVersion!.id}&to=draft`)} className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-compare-open" aria-label={`${s.baseVersion.label}과 Draft 비교`}>
          비교
        </button>}
        <button onClick={() => setInspectorOpen((v) => !v)} title="Inspector 접기·펴기 (])" aria-label="Inspector 접기·펴기" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon"><Icon name="panel-right" /></button>
        </>} />
      {s.model && s.panel === 'canvas' && <BoundaryBar model={s.model} viewId={s.viewId} baseViewId={baseViewId} prefs={boundaryPrefs} right={<LayoutBar prefs={display} edits={edits} />} />}
      {(showOpsBar || showPurposes) && <LineFilterBar layers={showOpsBar} purposes={showPurposes ? purposes : null} hidden={hiddenLines} hiddenCount={flow.edges.filter((e) => e.hidden).length} onToggle={toggleLine} />}
      {flowMarks && !impact && s.panel === 'canvas' && s.model?.flows?.[s.highlightFlowId!] && (
        <div role="status" data-testid="aa-flow-highlight" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '4px 14px', fontSize: 12, color: 'var(--text)', background: 'var(--surface-raised)', borderBottom: '1px solid var(--border)' }}>
          흐름 강조: <b>{s.model.flows[s.highlightFlowId!].name}</b>
          <span style={{ color: 'var(--text-muted)' }}>참여 컴포넌트와 그 사이 호출만 진하게</span>
          <button className="ui-btn ui-btn-sm" onClick={s.clearFlowHighlight} data-testid="aa-flow-highlight-clear">해제</button>
        </div>
      )}

      {s.detachedClustersOnLoad > 0 && (
        <div role="status" style={{ padding: '6px 14px', color: 'var(--warning)' }}>
          끊긴 EKS 연결 {s.detachedClustersOnLoad}개를 해제했습니다. K8s View와 워크로드는 그대로입니다.
        </div>
      )}
      {(s.opsRepairOnLoad.fallbackCleared > 0 || s.opsRepairOnLoad.opsRemoved > 0) && (
        <div role="status" data-testid="aa-ops-repair" style={{ padding: '6px 14px', color: 'var(--warning)' }}>
          {s.opsRepairOnLoad.fallbackCleared > 0 && <>없는 배치안을 가리키던 VM 복귀 대상 {s.opsRepairOnLoad.fallbackCleared}개를 비웠습니다. 복귀 정책 문구는 그대로입니다. </>}
          {s.opsRepairOnLoad.opsRemoved > 0 && <>표시 엣지가 없는 운영 설계 관계 {s.opsRepairOnLoad.opsRemoved}개를 정리했습니다.</>}
        </div>
      )}
      {s.backupMessage && <div role="status" style={{ padding: '6px 14px', color: 'var(--warning)' }}>{s.backupMessage}</div>}
      {s.recovery && (
        <div role="dialog" aria-label="미저장 편집 복구" style={{ padding: '8px 14px', color: 'var(--warning)' }}>
          {s.recovery.value.revision < s.baseRevision ? '서버에 더 새 버전이 있습니다. ' : ''}
          브라우저에 저장되지 않은 편집이 남아 있습니다.
          <button className="ui-btn ui-btn-sm" onClick={s.recover}>편집 복구</button>
          <button className="ui-btn ui-btn-sm" onClick={s.discardRecovery}>복구본 삭제</button>
        </div>
      )}
      {s.saveState === 'conflict' && (
        <div role="dialog" aria-label="저장 충돌" style={{ padding: '8px 14px', background: 'color-mix(in srgb, var(--warning) 10%, transparent)', borderBottom: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', color: 'var(--warning)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 10 }}>
          서버에 더 최근 설계가 있습니다 (rev {s.conflictRevision}). 내 편집은 유지됩니다.
          {s.saveMessage && <span role="status">{s.saveMessage}</span>}
          <span style={{ flex: 1 }} />
          <button className="ui-btn ui-btn-sm" disabled={s.reloading} onClick={() => {
            if (confirm('저장하지 않은 변경을 버리고 서버 버전을 불러올까요?')) {
              edits.clear();
              void s.reloadServer();
            }
          }}>서버 버전 불러오기</button>
          <button className="ui-btn ui-btn-sm" disabled={s.reloading || !Number.isInteger(s.conflictRevision)} onClick={() => {
            if (confirm(`서버 rev ${s.conflictRevision}을 내 편집으로 덮어쓸까요?`)) {
              edits.flush();
              void s.overwrite();
            }
          }}>내 변경으로 덮어쓰기</button>
        </div>
      )}

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {s.panel === 'flows' && s.model ? <FlowPanel edits={edits} /> : <>
        {/* Palette */}
        {impact ? <FailureImpactPanel impact={impact} edits={edits} />
          : checkOpen ? <DesignCheckPanel key={projectId} projectId={projectId} baseViewId={baseViewId} edits={edits} onClose={() => setCheckOpen(false)} /> : paletteOpen && (
          <div style={{ width: 240, flexShrink: 0, borderRight: '1px solid var(--border)', background: 'var(--bg)', padding: 12, overflowY: 'auto' }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="검색 (postgres, redis, kafka…)" data-testid="aa-palette-search"
              onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); if (e.key === 'Enter' && items[0]) addAtCenter(items[0]); }}
              style={{ width: '100%', boxSizing: 'border-box', padding: '7px 9px', borderRadius: 8, fontSize: 12, background: 'var(--surface-raised)', color: 'var(--text)', borderStyle: 'solid', borderWidth: 1, borderColor: 'var(--border-strong)',  }} />
            {refs.length > 0 && (
              <div data-testid="aa-palette-refs">
                <div style={{ margin: '12px 0 6px', fontSize: 12, color: 'var(--text)', fontWeight: 600 }}>다른 View의 컴포넌트</div>
                {refs.map((r) => (
                  <div key={r.componentId} draggable role="button" tabIndex={0} data-testid="aa-palette-ref"
                    title={r.orphan ? '어느 View에도 없음 — 놓으면 다시 보입니다' : `있는 곳: ${r.views.map((v) => v.label).join(', ')}`}
                    onDragStart={(e) => { e.dataTransfer.setData(REF_MIME, r.componentId); e.dataTransfer.effectAllowed = 'move'; }}
                    onClick={() => addRefAtCenter(r.componentId)}
                    onKeyDown={(e) => { if (e.key === 'Enter') addRefAtCenter(r.componentId); }}
                    style={{ cursor: 'grab', userSelect: 'none' }} className="ui-nav">
                    <Icon name="copy" />
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.orphan ? '어느 View에도 없음' : r.views[0].label}</span>
                  </div>
                ))}
              </div>
            )}
            {CATEGORY_ORDER.map((cat) => {
              const list = items.filter((i) => i.category === cat);
              if (!list.length) return null;
              return (
                <div key={cat}>
                  <div style={{ margin: '12px 0 6px', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
                    {s.registry?.categories.find((c) => c.key === cat)?.label ?? cat}
                  </div>
                  {list.map((it) => (
                    <div key={it.type} draggable role="button" tabIndex={0} data-testid={`aa-palette-${it.type}`}
                      onDragStart={(e) => { e.dataTransfer.setData(DND_MIME, it.type); e.dataTransfer.effectAllowed = 'move'; }}
                      onClick={() => addAtCenter(it)}
                      onKeyDown={(e) => { if (e.key === 'Enter') addAtCenter(it); }}
                      style={{ cursor: 'grab', userSelect: 'none' }} className="ui-nav">
                      <Icon name={it.icon} color={CATEGORY_COLOR[cat]} />
                      {it.label}
                    </div>
                  ))}
                </div>
              );
            })}
            {items.length === 0 && <div style={{ marginTop: 14, fontSize: 12, color: 'var(--text-muted)' }}>“{query}”와 맞는 타입이 없습니다</div>}
            <div style={{ marginTop: 14, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 }}>
              끌어다 놓거나 클릭해서 추가 · 오른쪽 점 → 왼쪽 점으로 연결 · Boundary 위에 놓으면 그룹에 들어감<br />
              Ctrl+K 찾기 · Delete 삭제 · Ctrl+D 복제 · Shift+클릭 다중 선택 · F 화면 맞춤 · Esc 선택 해제 · [ ] 패널 · Ctrl+S 저장
            </div>
          </div>
        )}

        {/* Canvas */}
        <div ref={canvasRef} style={{ flex: 1, minWidth: 0, position: 'relative', ['--xy-background-color' as string]: 'var(--bg)', ['--xy-edge-stroke' as string]: 'var(--text-muted)', ['--xy-edge-stroke-selected' as string]: 'var(--text)' }}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }} onDrop={onDrop}>
          {s.model && (
            <ReactFlow
              nodes={flow.nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={s.applyNodeChanges}
              onEdgesChange={s.applyEdgeChanges}
              onConnect={s.connect}
              onNodeDragStart={() => setDragging(true)}
              onNodeDragStop={onNodeDragStop}
              deleteKeyCode={null}
              multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
              elevateNodesOnSelect={false}
              zIndexMode="manual"
              colorMode="dark"
              snapToGrid
              snapGrid={[16, 16]}
              fitView
              minZoom={0.1}
              fitViewOptions={FIT_OPTIONS}
            >
              <Background gap={16} />
              <MiniMap pannable zoomable nodeColor="var(--border-strong)" bgColor="var(--surface)" maskColor="var(--overlay)" />
              <Controls />
            </ReactFlow>
          )}
          {s.model && flow.nodes.length === 0 && (
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', color: 'var(--text-muted)', fontSize: 13 }}>
              {isDetailView(view) ? `왼쪽 팔레트에서 ${s.model.components[view!.ownerComponentId!]?.name ?? '이 컴포넌트'} 안에 들어갈 컴포넌트를 끌어다 놓으세요` : '왼쪽 팔레트에서 컴포넌트를 끌어다 놓으세요'}
            </div>
          )}
        </div>

        {inspectorOpen && <PropertyInspector edits={edits} onAssist={ASSIST_ENABLED ? setAssistFor : undefined} />}
        </>}
      </div>
      {s.model && <LayerStrip flush={() => edits.flush()} onOpenCoverage={() => setModal('coverage')} />}

      {finding && s.model && <QuickFind model={s.model} viewId={s.viewId} registry={s.registry} actions={commands.filter((c) => c.on)} onPick={pickFound} onClose={() => setFinding(false)} />}
      {presenting && s.model && <PresentMode projectName={s.projectName} model={s.model} startId={s.panel === 'flows' && s.selectedFlowId ? s.selectedFlowId : s.viewId} registry={s.registry}
        level={display.level} marks={presentMarks} hiddenLines={shownHidden} onClose={stopPresenting} />}
      {s.pendingDelete && <DeleteDialog />}
      {importOpen && (
        <ImportMermaidModal
          onClose={() => setImportOpen(false)}
          flushEdits={() => edits.flush()}
          onApplied={() => { setImportNotice(null); setTimeout(() => fitView({ maxZoom: 1, duration: 200 }), 50); }}
        />
      )}
      {modal === 'askai' && (
        <AskAiModal projectId={projectId} projectName={s.projectName}
          selectedComponentIds={selectedComponentIds(s.model, s.viewId, s.selectedNodeIds)}
          detailView={s.model && view && isDetailView(view) ? { id: view.id, title: viewTitle(s.model, view) } : null}
          unsaved={s.saveState === 'dirty' || s.saveState === 'error' || s.saveState === 'saving'}
          onClose={() => setModal(null)} />
      )}
      {assistFor && <DetailAssistModal projectId={projectId} ownerId={assistFor} flushEdits={edits.flush} onClose={() => setAssistFor(null)}
        onInserted={() => { setAssistFor(null); setImportNotice(null); }} />}
      {modal === 'coverage' && <LayerCoverageModal onClose={closeModal} onDraft={() => { edits.flush(); const kind = useStudio.getState().model?.views.find((v) => v.id === useStudio.getState().viewId)?.kind; openDraft(kind === 'aws' || kind === 'kubernetes' ? kind : 'deployment'); }} />}
      {modal === 'image' && s.model && view && <ExportImageModal projectName={s.projectName} model={s.model} viewId={s.viewId} registry={s.registry} level={display.level}
        showMarks={boundaryPrefs.show} baseViewId={baseViewId} hiddenLines={shownHidden} onClose={closeModal} />}
      {modal === 'excel' && s.model && <ExportExcelModal model={s.model} onClose={closeModal} />}
      {draftKind && <DraftViewsModal kind={draftKind} onClose={closeDraft} onInserted={closeDraft} />}
      {modal === 'servers' && <ServerTableModal flushEdits={edits.flush} onClose={closeModal} onInserted={() => { setImportNotice(null); closeModal(); }} />}
      {modal === 'pattern' && <PatternModal projectId={projectId} flushEdits={() => edits.flush()} onClose={closeModal} onInserted={closeModal} />}
      {modal === 'publish' && (
        <PublishModal projectId={projectId} onClose={() => setModal(null)}
          onPublished={(v) => { s.setBaseVersion(v); setModal(null); setImportNotice(`${v.label}을(를) 발행했습니다. [버전]에서 볼 수 있습니다.`); }} />
      )}
      {modal === 'paste' && (
        <PasteAnswerModal projectId={projectId} onClose={() => setModal(null)}
          onSaved={(r) => { setModal(null); setImportNotice(r.existing ? '이미 저장된 리뷰입니다.' : '리뷰를 저장했습니다. [리뷰]에서 볼 수 있습니다.'); }} />
      )}
      {(s.importUndo || importNotice) && (
        <div role="status" data-testid="aa-import-toast" style={{ position: 'fixed', left: '50%', bottom: 72, transform: 'translateX(-50%)', zIndex: 30, padding: '10px 14px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
          {s.importUndo
            ? <>{s.importUndo.summary.servers ? `서버 ${s.importUndo.summary.servers.toLocaleString()}대를 새 배치안에 넣었습니다`
                : s.importUndo.summary.draft ? `${s.importUndo.summary.draft}에 초안을 넣었습니다. 비어 있는 사양과 대수를 채우세요`
                : <>{s.importUndo.summary.pattern ? `${s.importUndo.summary.pattern} 패턴을 넣었습니다` : s.importUndo.summary.suggestedFor ? `${s.importUndo.summary.suggestedFor} 내부 구성에 AI 제안을 넣었습니다` : '가져오기 완료'} · 새 컴포넌트 {s.importUndo.summary.newComponents} · 기존 연결 {s.importUndo.summary.reused} · 새 관계 {s.importUndo.summary.newRelations}</>}
                <button className="ui-btn ui-btn-sm" data-testid="aa-import-undo" onClick={() => {
                  edits.flush();
                  const { pattern, servers, suggestedFor, draft } = s.importUndo!.summary;
                  if (s.undoImport()) setImportNotice(pattern ? '패턴을 넣기 전으로 되돌렸습니다. 등록한 요구사항은 남아 있습니다.' : servers ? '서버 표를 넣기 전으로 되돌렸습니다.' : suggestedFor ? 'AI 제안을 넣기 전으로 되돌렸습니다.' : draft ? '초안을 넣기 전으로 되돌렸습니다.' : '가져오기 전으로 되돌렸습니다.');
                }}>{s.importUndo.summary.pattern || s.importUndo.summary.servers || s.importUndo.summary.suggestedFor || s.importUndo.summary.draft ? '넣기 전으로 되돌리기' : '가져오기 전으로 되돌리기'}</button>
                <button className="ui-btn ui-btn-ghost ui-btn-sm" onClick={s.dismissImportUndo}>닫기</button></>
            : <>{importNotice}<button className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setImportNotice(null)}>닫기</button></>}
        </div>
      )}
    </div>
  );
}

/** 삭제 확인 (04 §6.8): 컴포넌트가 포함된 삭제만 묻는다 */
function DeleteDialog() {
  const p = useStudio((s) => s.pendingDelete)!;
  const confirmDelete = useStudio((s) => s.confirmDelete);
  const cancelDelete = useStudio((s) => s.cancelDelete);
  return (
    <div onClick={cancelDelete} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="aa-del-title" data-testid="aa-delete-dialog" onClick={(e) => e.stopPropagation()}
        style={{ width: 420, padding: 20, borderRadius: 12, background: 'var(--surface)', borderStyle: 'solid', borderWidth: 1, borderColor: 'var(--border)', color: 'var(--text)', fontSize: 13 }}>
        <div id="aa-del-title" style={{ fontWeight: 600, fontSize: 14 }}>컴포넌트도 삭제할까요?</div>
        <div style={{ marginTop: 10, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          컴포넌트 {p.componentCount}개{p.relationCount ? `와 연결된 관계 ${p.relationCount}개도 함께 삭제됩니다.` : '가 삭제됩니다.'}<br />
          {p.detailCount > 0 && <><b style={{ color: 'var(--warning)' }} data-testid="aa-delete-details">내부 구성 {p.detailCount}개와 그 안의 컴포넌트 {p.innerCount}개도 사라집니다.</b><br /></>}
          {p.otherViewCount > 0 && <><b style={{ color: 'var(--warning)' }}>다른 View {p.otherViewCount}곳에서도 사라집니다.</b><br /></>}
          {p.flowCount > 0 && <>API Flow {p.flowCount}개의 참여에서 빠집니다(본문은 고쳐야 한다고 표시됩니다).<br /></>}
          {p.flowsUnderTwo.length > 0 && <b style={{ color: 'var(--danger)' }} data-testid="aa-delete-flows-under-two">참여가 2개 미만이 되는 흐름 {p.flowsUnderTwo.length}개({p.flowsUnderTwo.join(', ')})는 함께 삭제됩니다.<br /></b>}
          {p.detachedClusters > 0 && <>K8s View {p.detachedClusters}개의 연결이 해제됩니다. 워크로드는 보존됩니다.<br /></>}
          {p.keepsDetail && <>내부 구성이 있어 노드만 뺄 수 없습니다. 먼저 내부 구성을 지우세요.</>}
          {!p.includesEks && !p.keepsDetail && <>“노드만 제거”는 화면에서만 지우고 컴포넌트·관계는 남깁니다 (저장 시 경고).</>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button className="ui-btn ui-btn-sm" onClick={cancelDelete}>취소</button>
          {!p.includesEks && !p.keepsDetail && <button className="ui-btn ui-btn-sm" onClick={() => confirmDelete('nodes')} data-testid="aa-delete-nodes">노드만 제거</button>}
          <button autoFocus style={{ ...btn(), background: 'var(--danger)', borderColor: 'var(--danger)', color: 'var(--text)', fontWeight: 600 }} onClick={() => confirmDelete('components')} data-testid="aa-delete-components">{p.flowsUnderTwo.length ? '컴포넌트·흐름 함께 삭제' : '컴포넌트 삭제'}</button>
        </div>
      </div>
    </div>
  );
}

function btn(ghost = false): React.CSSProperties {
  return {
    padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
    borderStyle: 'solid', borderWidth: 1, borderColor: ghost ? 'transparent' : 'var(--border)',
    background: ghost ? 'transparent' : 'var(--surface-raised)', color: 'var(--text)',
  };
}
