'use client';

// View 탭 (Sprint 7 · 04 SCR-06 `[Logical] [Deployment ▾]`, §6.10 배치안 메뉴).
// 배치안 = deployment View. 추가(빈 배치안 / 지금 배치안 복제)·이름 바꾸기·삭제(확인 창).
import { useState, type CSSProperties } from 'react';
import { eksPlacements, deploymentViewSummary, MAX_DEPLOYMENT_VIEWS, VARIANT_MAX, fallbackReferrers, detailSummary } from '@/lib/aa/model-ops';
import { STAGES } from '@/lib/aa/basis';
import { isDetailView, viewTitle } from '@/lib/aa/detail-views';
import { useStudio } from '@/lib/aa/studio-store';
import type { InspectorEdits } from './SchemaForm';
import Icon from '@/components/Icon';

const infraEnabled = process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false';

type ManagedKind = 'deployment' | 'aws' | 'kubernetes';

const kinds: { kind: ManagedKind; label: string }[] = [
  { kind: 'deployment', label: 'Deployment' },
  ...(infraEnabled ? [{ kind: 'aws' as const, label: 'AWS' }, { kind: 'kubernetes' as const, label: 'K8s' }] : []),
];

type Mode = null | 'menu' | 'new' | 'dup' | 'rename' | 'delete' | 'detail-delete';

export default function ViewTabs({ edits, right, onServerTable, onDraft, onCompare, onTransition, onAssist }: { edits: InspectorEdits; right?: React.ReactNode; onServerTable?: () => void; onDraft?: (kind: ManagedKind) => void; onTransition?: () => void; onCompare?: () => void; onAssist?: (ownerId: string) => void }) {
  const s = useStudio();
  const [emptyKind, setEmptyKind] = useState<ManagedKind | null>(null);
  const [lastViews, setLastViews] = useState<Partial<Record<ManagedKind, string>>>({});
  const [mode, setMode] = useState<Mode>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!s.model) return null;
  const model = s.model;
  const current = model.views.find((v) => v.id === s.viewId);
  const activeKind = s.panel === 'canvas' ? kinds.find(({ kind }) => kind === current?.kind)?.kind : undefined;
  const menuKind = emptyKind ?? activeKind;
  const infraKind = menuKind === 'aws' || menuKind === 'kubernetes' ? menuKind : undefined;
  const deps = model.views.filter((v) => v.kind === menuKind);
  const limit = menuKind === 'aws' ? 3 : menuKind === 'kubernetes' ? 5 : MAX_DEPLOYMENT_VIEWS;
  const menuLabel = menuKind === 'aws' ? 'AWS 배치안' : menuKind === 'kubernetes' ? 'K8s View' : '배치안';
  const inMenuView = current?.kind === menuKind;
  const clusters = infraEnabled && current?.kind === 'kubernetes' ? eksPlacements(s.model) : [];
  const cluster = clusters.find((p) => p.componentId === current?.clusterRef);
  const locked = Boolean(s.recovery) || s.saveState === 'loading' || s.importing;

  const open = (m: Mode, initial = '') => { edits.flush(); setMode(m); setName(initial); setError(null); };
  const close = () => { setMode(null); setEmptyKind(null); setError(null); };
  const submit = () => {
    const err = mode === 'new' ? s.addDeploymentView(name, infraKind ?? undefined) : mode === 'dup' ? s.duplicateDeploymentView(name) : mode === 'rename' ? s.renameDeploymentView(name) : null;
    if (err) setError(err); else close();
  };
  const showView = (viewId: string) => {
    edits.flush();
    if (activeKind && current) setLastViews((last) => ({ ...last, [activeKind]: current.id }));
    close();
    s.setView(viewId);
  };
  const showKind = (kind: ManagedKind) => {
    if (activeKind === kind && current) return;
    const views = model.views.filter((v) => v.kind === kind);
    const next = views.find((v) => v.id === lastViews[kind]) ?? views[0];
    if (next) showView(next.id);
    else { setEmptyKind(kind); open('new', kind === 'deployment' ? '현재 · PaaS' : ''); }
  };
  const detail = s.panel === 'canvas' && isDetailView(current) ? current : undefined;
  const details = detail ? model.views.filter((v) => isDetailView(v)) : [];
  const detailDelete = detail && mode === 'detail-delete' ? detailSummary(model, detail.id) : null;
  const summary = mode === 'delete' && inMenuView ? deploymentViewSummary(s.model, s.viewId) : null;
  const detached = summary && infraKind === 'aws'
    ? s.model.views.filter((v) => v.clusterRef && current?.nodes.some((n) => n.componentId === v.clusterRef)).length
    : 0;
  // Sprint 11 (C2): 이 배치안을 VM 복귀 대상으로 쓰는 전략
  const fallbackRefs = summary && s.model ? fallbackReferrers(s.model, s.viewId) : [];

  return (
    <div style={{ flexShrink: 0, padding: '0 16px', borderBottom: '1px solid var(--border)', background: 'var(--bg)', position: 'relative' }}
      data-testid="aa-view-tabs">
      <div aria-label="View 종류" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
        <button {...tab(s.panel === 'canvas' && current?.kind === 'logical')} onClick={() => showView('view_logical')} data-testid="aa-view-tab-logical">Logical</button>
        {kinds.map(({ kind, label }) => (
          <button key={kind} {...tab(activeKind === kind)} aria-pressed={activeKind === kind}
            disabled={locked} onClick={() => showKind(kind)} data-testid={`aa-view-tab-${kind}`}>{label}</button>
        ))}
        <button {...tab(s.panel === 'flows')} onClick={() => { edits.flush(); close(); s.openFlows(); }} data-testid="aa-view-tab-flows">API Flow</button>
        {right && <div style={{ marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', padding: '4px 0' }}>{right}</div>}
      </div>

      {activeKind && !emptyKind && current && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
          <label style={hint}>
            {menuLabel}{' '}
            <select aria-label={menuLabel} value={current.id} style={item} onChange={(event) => showView(event.target.value)}>
              {deps.map((v) => <option key={v.id} value={v.id}>{viewTitle(model, v)}</option>)}
            </select>
          </label>
          <select aria-label="이 배치안의 단계" title={STAGES.find((x) => x.key === current.stage)?.hint ?? '실제로 있던 구성인지, 제안인지 표시합니다'} value={current.stage ?? ''} disabled={locked} style={item} data-testid="aa-view-stage"
            onChange={(event) => { edits.flush(); s.setStage(event.target.value); }}>
            <option value="">단계 없음</option>
            {STAGES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
          <button style={item} disabled={locked || deps.length >= limit} onClick={() => open('new')} data-testid="aa-view-add">+ 새 {menuLabel}</button>
          {onDraft && <button style={item} disabled={locked} title="Logical 구성에서 정해진 규칙으로 초안 만들기"
            onClick={() => { edits.flush(); close(); onDraft(activeKind); }} data-testid="aa-draft-open">초안 만들기</button>}
          {activeKind === 'deployment' && onServerTable && <button style={item} disabled={locked} title="Excel에서 복사한 서버 목록을 새 배치안으로 만들기"
            onClick={() => { edits.flush(); close(); onServerTable(); }} data-testid="aa-server-table-open">서버 표 넣기</button>}
          {activeKind !== 'kubernetes' && onCompare && <button style={item} disabled={locked} title="배치안을 나란히 놓고 비교하고, 고른 이유를 결정 기록으로 남기기"
            onClick={() => { close(); onCompare(); }} data-testid="aa-plans-compare">대안 비교</button>}
          {onTransition && <button style={item} disabled={locked} title="지금 구성과 목표 구성을 컴포넌트마다 짝지어 달라지는 것을 보기"
            onClick={() => { close(); onTransition(); }} data-testid="aa-transition-open">AS-IS/TO-BE</button>}
          <button style={item} disabled={locked} aria-label={`${menuLabel} 관리`} aria-expanded={mode === 'menu'}
            onClick={() => { if (mode) close(); else open('menu'); }} data-testid="aa-view-menu"><Icon name="more" /></button>
          {activeKind === 'kubernetes' && (
            <>
              <select aria-label="K8s 클러스터" value={current.clusterRef ?? ''} disabled={locked} style={item}
                onChange={(event) => { edits.flush(); s.setClusterRef(event.target.value || undefined); }}>
                <option value="">클러스터 미지정</option>
                {clusters.filter((p) => !model.views.some((v) => v.id !== current.id && v.clusterRef === p.componentId))
                  .map((p) => <option key={p.componentId} value={p.componentId}>{p.variant} · {p.name}</option>)}
              </select>
              {cluster && <button style={item} onClick={() => { edits.flush(); close(); s.focusNode(cluster.viewId, cluster.nodeId); }}><Icon name="chevron-left" /> {cluster.name}</button>}
            </>
          )}
        </div>
      )}

      {detail && !emptyKind && (
        <nav aria-label="내부 구성 경로" data-testid="aa-detail-path" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}>
          <button className="ui-btn ui-btn-sm" onClick={() => showView('view_logical')} data-testid="aa-detail-back"><Icon name="arrow-left" size={12} /> Logical</button>
          <Icon name="chevron-right" size={12} color="var(--text-muted)" />
          {details.length > 1
            ? <select className="ui-input" aria-label="내부 구성" value={detail.id} style={{ height: 28, padding: '0 6px', fontSize: 13, maxWidth: 320 }}
                onChange={(e) => { const owner = details.find((v) => v.id === e.target.value)?.ownerComponentId; edits.flush(); close(); if (owner) s.openDetail(owner); }}>
                {details.map((v) => <option key={v.id} value={v.id}>{viewTitle(model, v)}</option>)}
              </select>
            : <b aria-current="page">{viewTitle(model, detail)}</b>}
          {onAssist && <button className="ui-btn ui-btn-sm" disabled={locked} onClick={() => { close(); onAssist(detail.ownerComponentId!); }} data-testid="aa-detail-assist"><Icon name="sparkles" size={12} /> AI 제안 받기</button>}
          <button className="ui-btn ui-btn-ghost ui-btn-sm" disabled={locked} onClick={() => open('detail-delete')} data-testid="aa-detail-delete">내부 구성 삭제</button>
        </nav>
      )}

      {mode && (
        <div role="dialog" aria-label="배치안 메뉴" data-testid="aa-view-menu-panel" onKeyDown={(e) => { if (e.key === 'Escape') close(); e.stopPropagation(); }}
          style={{ position: 'absolute', top: '100%', left: 12, zIndex: 40, width: 320, padding: 12, borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)', display: 'grid', gap: 8, fontSize: 13 }}>
          {mode === 'menu' && <>
            <b>{menuLabel} ({deps.length}/{limit})</b>
            {infraKind !== 'kubernetes' && <button style={item} disabled={!inMenuView || deps.length >= limit} onClick={() => open('dup', `${current?.variant ?? ''} 복제`.slice(0, VARIANT_MAX))} data-testid="aa-view-duplicate">지금 배치안 복제</button>}
            <button style={item} disabled={!inMenuView} onClick={() => open('rename', current?.variant ?? '')} data-testid="aa-view-rename">이름 바꾸기</button>
            <button style={{ ...item, color: 'var(--danger)' }} disabled={!inMenuView} onClick={() => open('delete')} data-testid="aa-view-delete">이 {menuLabel} 삭제</button>
            {!inMenuView && deps.length > 0 && <span style={hint}>먼저 관리할 {menuLabel} 탭을 여세요.</span>}
          </>}
          {(mode === 'new' || mode === 'dup' || mode === 'rename') && <>
            <b>{mode === 'new' ? (infraKind === 'aws' ? '새 AWS 배치안' : infraKind === 'kubernetes' ? '새 K8s View' : '새 배치안') : mode === 'dup' ? `${current?.variant} 복제` : '배치안 이름 바꾸기'}</b>
            <input autoFocus value={name} maxLength={VARIANT_MAX + 5} onChange={(e) => { setName(e.target.value); setError(null); }} data-testid="aa-view-name"
              onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} placeholder="예: 대안 · VM×2 + LB" style={input} />
            {mode === 'dup' && <span style={hint}>{infraKind === 'aws' ? '복제한 EKS는 클러스터 미지정 상태로 시작합니다.' : '복제본에서도 Logical 컴포넌트와의 구현 연결이 유지됩니다.'}</span>}
            {mode === 'new' && !infraKind && <span style={hint}>배포 전략은 템플릿으로 시작합니다. 아무것도 선택하지 않으면 오른쪽에서 편집합니다.</span>}
            {mode === 'new' && !deps.length && menuKind && onDraft && <button style={item} onClick={() => { close(); onDraft(menuKind); }} data-testid="aa-draft-start">빈 화면 대신 Logical에서 초안 만들기</button>}
            {mode === 'new' && !infraKind && !deps.length && onServerTable && <button style={item} onClick={() => { close(); onServerTable(); }}>빈 배치안 대신 서버 표로 만들기</button>}
            {error && <span role="alert" style={{ color: 'var(--danger)' }}>{error}</span>}
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button style={item} onClick={close}>취소</button>
              <button style={{ ...item, background: 'var(--action)', color: 'var(--on-action)', borderColor: 'var(--text)' }} onClick={submit} data-testid="aa-view-submit">확인</button>
            </div>
          </>}
          {detailDelete && detail && <>
            <b>{viewTitle(model, detail)} 삭제</b>
            <span>안에만 있는 컴포넌트 {detailDelete.components}개와 그 관계 {detailDelete.relations}개를 함께 지웁니다. {model.components[detail.ownerComponentId!]?.name}와 바깥 컴포넌트는 그대로입니다.</span>
            {detailDelete.requirementIds.length > 0 && <span>안쪽에 연결한 요구사항 {detailDelete.requirementIds.length}개의 연결이 사라집니다.</span>}
            {detailDelete.flowsUnderTwo.length > 0 && <span style={{ color: 'var(--danger)' }}>참여가 2개 미만이 되는 흐름({detailDelete.flowsUnderTwo.join(', ')})도 함께 지웁니다.</span>}
            <span style={hint}>되돌리기(Ctrl+Z)로 되살릴 수 있습니다.</span>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button style={item} onClick={close}>취소</button>
              <button style={{ ...item, color: 'var(--danger)', borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)' }} onClick={() => { close(); s.removeDetailView(detail.id); }} data-testid="aa-detail-delete-confirm">삭제</button>
            </div>
          </>}
          {mode === 'delete' && summary && <>
            <b>{summary.variant} 삭제</b>
            <span>이 View에만 있는 컴포넌트 {summary.ownComponents}개와 그 관계 {summary.relations}개(구현 연결 포함)를 함께 지웁니다. Logical 설계는 그대로입니다.</span>
            {detached > 0 && <span>K8s View {detached}개가 클러스터 미지정 상태가 됩니다. 워크로드는 보존됩니다.</span>}
            {fallbackRefs.length > 0 && <span data-testid="aa-view-delete-fallback">VM 복귀 대상 {fallbackRefs.length}건이 미지정이 됩니다({fallbackRefs.join(', ')}). 복귀 정책 문구는 그대로입니다.</span>}
            <span style={hint}>삭제는 자동 저장됩니다. 이미 발행한 버전의 구성은 유지됩니다.</span>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button style={item} onClick={close} data-testid="aa-view-delete-cancel">취소</button>
              <button style={{ ...item, color: 'var(--danger)', borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)' }} onClick={() => { s.removeDeploymentView(s.viewId); close(); }} data-testid="aa-view-delete-confirm">삭제</button>
            </div>
          </>}
        </div>
      )}
    </div>
  );
}

const tab = (active: boolean) => ({ className: 'ui-tab', 'aria-current': active ? 'page' as const : undefined });
const item: CSSProperties = { textAlign: 'left', padding: '6px 10px', borderRadius: 8, fontSize: 13, cursor: 'pointer', border: '1px solid var(--border)', background: 'var(--surface-raised)', color: 'var(--text)' };
const input: CSSProperties = { boxSizing: 'border-box', width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)', font: 'inherit' };
const hint: CSSProperties = { fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 };
