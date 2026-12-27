'use client';

// 패턴 넣기: 참조 아키텍처를 고르고 미리 본 뒤 지금 설계 옆에 넣는다. 고른 NFR 후보만 요구사항으로 등록한다.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Button from '@/components/Button';
import { LoadError } from '@/components/Card';
import { aaApi } from '@/lib/aa/architecture-api';
import type { ArchitecturePattern } from '@/lib/aa/architecture-types';
import { isDetailView } from '@/lib/aa/detail-views';
import { newId } from '@/lib/aa/ids';
import { insertFailure } from '@/lib/aa/import-outcome';
import { miniCanvasLayout } from '@/lib/aa/overview';
import { checklistText, detailTargets, insertPattern, reusableComponents, sameRequirement, viewLimitError, type PatternChoice, type PatternResult } from '@/lib/aa/pattern-ops';
import { useStudio } from '@/lib/aa/studio-store';
import MiniCanvas from '../MiniCanvas';
import { fieldStyle } from './SchemaForm';
import { OPS_UI_ENABLED } from './palette-meta';

const INFRA = process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false';
const KIND_LABEL: Record<string, string> = { logical: 'Logical', aws: 'AWS', kubernetes: 'K8s', deployment: 'Deployment' };
const PRIORITY_LABEL = { must: '필수', should: '권장', could: '선택' } as const;
const viewName = (v: { kind: string; variant?: string }) => (v.variant ? `${KIND_LABEL[v.kind] ?? v.kind} · ${v.variant}` : KIND_LABEL[v.kind] ?? v.kind);
/** 숨긴 기능의 View는 고를 수 없게 한다 */
const usableViews = (p: ArchitecturePattern) => p.modelFragment.views.filter((v, i) => i === 0 || v.kind !== 'deployment' || OPS_UI_ENABLED);

export default function PatternModal({ projectId, flushEdits, onClose, onInserted }: {
  projectId: string; flushEdits: () => void; onClose: () => void; onInserted: () => void;
}) {
  const [patterns, setPatterns] = useState<ArchitecturePattern[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    aaApi.listPatterns().then((list) => setPatterns(list.filter((p) => INFRA || p.viewType === 'logical')), (e: unknown) => setError(e instanceof Error ? e.message : ''));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const selected = patterns?.find((p) => p.patternId === selectedId) ?? patterns?.[0];
  const categories = [...new Set(patterns?.map((p) => p.category))];

  return (
    <div onClick={() => { if (!busy) onClose(); }} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="패턴 넣기" data-testid="aa-pattern-dialog" onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(1120px, 94vw)', height: 'min(820px, 90vh)', display: 'flex', flexDirection: 'column', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 16 }}>패턴 넣기</b>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>지금 그림은 그대로 두고 옆에 넣습니다</span>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={onClose} disabled={busy} autoFocus>닫기</Button>
        </div>
        {error !== null ? <LoadError what="패턴을" message={error} onRetry={load} />
          : !patterns ? <p role="status" style={{ padding: 20, color: 'var(--text-secondary)' }}>패턴을 불러오는 중…</p> : (
            <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
              <nav aria-label="패턴 목록" style={{ width: 264, flexShrink: 0, overflowY: 'auto', padding: 12, borderRight: '1px solid var(--border)' }}>
                {categories.map((category) => (
                  <div key={category} style={{ marginBottom: 12 }}>
                    <div style={{ margin: '4px 10px 6px', fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>{category}</div>
                    {patterns.filter((p) => p.category === category).map((p) => (
                      <button key={p.patternId} type="button" className="ui-nav" disabled={busy} aria-current={p === selected ? 'page' : undefined} data-testid={`aa-pattern-${p.patternId}`}
                        onClick={() => setSelectedId(p.patternId)} style={{ width: '100%', height: 'auto', padding: '8px 10px', display: 'grid', gap: 2, textAlign: 'left' }}>
                        <b style={{ fontWeight: 600 }}>{p.name}</b>
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'normal' }}>{p.summary}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </nav>
              {selected && <PatternDetail key={selected.patternId} pattern={selected} projectId={projectId} flushEdits={flushEdits} busy={busy} setBusy={setBusy} onInserted={onInserted} />}
            </div>
          )}
      </div>
    </div>
  );
}

function PatternDetail({ pattern, projectId, flushEdits, busy, setBusy, onInserted }: {
  pattern: ArchitecturePattern; projectId: string; flushEdits: () => void; busy: boolean; setBusy: (busy: boolean) => void; onInserted: () => void;
}) {
  const model = useStudio((s) => s.model);
  const registry = useStudio((s) => s.registry);
  const requirements = useStudio((s) => s.requirements);
  const views = usableViews(pattern);
  const main = views[0];
  const awsViews = model?.views.filter((v) => v.kind === 'aws') ?? [];
  const canCreateMain = !model || pattern.viewType === 'logical' || !viewLimitError(model, main.kind);
  const [previewId, setPreviewId] = useState(main.id);
  const [viewIds, setViewIds] = useState(() => views.slice(1).filter((v) => !model || !viewLimitError(model, v.kind, views.filter((o) => o.kind === v.kind).length)).map((v) => v.id));
  const [targetViewId, setTargetViewId] = useState<string | null>(canCreateMain ? null : awsViews[0]?.id ?? null);
  const logical = pattern.viewType === 'logical';
  const owners = useMemo(() => (model && logical ? detailTargets(model, pattern.innerOf) : []), [model, logical, pattern]);
  // 내부 구성을 보고 있으면 그 안에, 내부용 패턴이면 고른 컴포넌트나 어울리는 컴포넌트 안에 넣는다
  const [ownerId, setOwnerId] = useState<string | null>(() => {
    const { viewId, selectedNodeIds } = useStudio.getState();
    const view = model?.views.find((v) => v.id === viewId);
    if (!logical || !view) return null;
    if (isDetailView(view)) return view.ownerComponentId ?? null;
    if (!pattern.innerOf) return null;
    const picked = selectedNodeIds.length === 1 ? view.nodes.find((n) => n.id === selectedNodeIds[0])?.componentId : undefined;
    return (owners.find((o) => o.id === picked) ?? owners.find((o) => o.fits))?.id ?? null;
  });
  const [reuse, setReuse] = useState(true);
  const [note, setNote] = useState(true);
  const [nfrs, setNfrs] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  // 저장에 실패해 다시 누를 때 같은 요구사항을 또 만들지 않는다
  const created = useRef<Record<string, string>>({});

  const layout = useMemo(() => miniCanvasLayout(pattern.modelFragment, previewId), [pattern, previewId]);
  const reusable = useMemo(() => (model ? reusableComponents(model, pattern, ownerId) : new Map()), [model, pattern, ownerId]);
  const owner = ownerId ? model?.components[ownerId] : undefined;
  const sameAsOwner = owner && Object.values(pattern.modelFragment.components).some((c) => c.type === owner.type);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function insert() {
    flushEdits();
    setMessage(null);
    setBusy(true);
    try {
      const choice: PatternChoice = { viewIds, targetViewId, ownerId, reuse, note, requirementIds: {} };
      // 요구사항을 만들기 전에, 넣을 수 있는지 먼저 확인한다
      const state = useStudio.getState();
      const trial = state.model ? insertPattern(state.model, pattern, choice, registry, newId) : { error: '설계를 불러오지 못했습니다.' };
      if ('error' in trial) { setMessage(trial.error); return; }
      if (state.saveState === 'conflict') { setMessage('먼저 저장 충돌을 해결하세요. 고른 내용은 그대로입니다.'); return; }

      for (const nfr of pattern.requirements.filter((r) => nfrs.includes(r.key))) {
        const existing = sameRequirement(useStudio.getState().requirements, nfr.title)?.id ?? created.current[nfr.key];
        const { title, category, description, target, metric, priority } = nfr;
        created.current[nfr.key] = existing ?? (await aaApi.createRequirement(projectId, { kind: 'nfr', title, category, description, target, metric, priority })).id;
        choice.requirementIds[nfr.key] = created.current[nfr.key];
      }

      let result: PatternResult | null = null;
      const outcome = await state.applyImport((latest) => {
        const built = insertPattern(latest, pattern, choice, registry, newId);
        if ('error' in built) return built;
        result = built;
        return built;
      });
      if (nfrs.length) void useStudio.getState().loadRequirements();
      if (outcome.status === 'saved' && result) {
        const { viewId, nodeIds } = result as PatternResult;
        useStudio.setState({ viewId, panel: 'canvas', selectedNodeIds: nodeIds, selectedEdgeIds: [], focusNodeId: nodeIds[0] ?? null });
        onInserted();
        return;
      }
      const kept = nfrs.length ? ' 등록한 요구사항은 남아 있고, 다시 넣으면 그대로 연결합니다.' : '';
      setMessage(insertFailure(outcome) + kept);
    } catch (e) {
      setMessage(`요구사항을 등록하지 못해 패턴을 넣지 않았습니다: ${e instanceof Error ? e.message : ''}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'grid', gap: 18, alignContent: 'start' }}>
        <div style={{ display: 'grid', gap: 6 }}>
          <div><b style={{ fontSize: 16 }}>{pattern.name}</b> <span style={muted}>v{pattern.version}</span></div>
          <div style={{ lineHeight: 1.6, color: 'var(--text-secondary)' }}>{pattern.purpose}</div>
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          {views.length > 1 && <div role="group" aria-label="미리 볼 View" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {views.map((v) => <Button key={v.id} size="sm" variant={v.id === previewId ? 'secondary' : 'ghost'} aria-pressed={v.id === previewId} onClick={() => setPreviewId(v.id)}>{viewName(v)}</Button>)}
          </div>}
          {layout && <MiniCanvas layout={layout} height={300} label={`${pattern.name} 미리보기`} testId="aa-pattern-preview" />}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18 }}>
          <Section title="이럴 때 씁니다"><List items={pattern.prerequisites} /></Section>
          <Section title="대표 장애"><List items={pattern.failures} /></Section>
          <Section title="장점"><List items={pattern.pros} /></Section>
          <Section title="단점"><List items={pattern.cons} /></Section>
          <Section title="바꿔 쓸 수 있는 기술">
            <List items={pattern.alternatives.map((a) => `${a.role}: ${a.technologies.join(', ')}`)} />
          </Section>
          <Section title="점검 항목"><List items={pattern.checklist} /></Section>
        </div>

        <Section title="NFR 후보">
          <div style={muted}>고른 것만 요구사항으로 등록하고 관련 컴포넌트에 연결합니다. 목표값은 예시이니 등록한 뒤 고치세요.</div>
          {pattern.requirements.map((r) => {
            const same = sameRequirement(requirements, r.title);
            return (
              <Check key={r.key} testId={`aa-pattern-nfr-${r.key}`} checked={nfrs.includes(r.key)} disabled={busy} onChange={() => setNfrs(toggle(nfrs, r.key))}>
                {r.title} · {r.target}
                <span style={{ ...muted, display: 'block' }}>{PRIORITY_LABEL[r.priority]} · {same ? `이미 있는 ${same.code}에 연결합니다` : r.description}</span>
              </Check>
            );
          })}
        </Section>

        <Section title="넣는 방법">
          {logical && <label style={{ display: 'grid', gap: 4, maxWidth: 360 }}>
            넣을 곳
            <select style={fieldStyle} value={ownerId ?? ''} disabled={busy} data-testid="aa-pattern-owner" onChange={(e) => setOwnerId(e.target.value || null)}>
              <option value="" disabled={Boolean(pattern.innerOf)}>{pattern.innerOf ? '컴포넌트를 고르세요' : 'Logical'}</option>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.name} 내부 구성</option>)}
            </select>
            {pattern.innerOf && !owners.length && <span style={muted}>먼저 Logical에 안쪽을 그릴 컴포넌트를 놓아 주세요.</span>}
            {!pattern.innerOf && sameAsOwner && <span style={muted}>{owner.name}과 같은 종류의 컴포넌트가 안에 또 생깁니다. 안쪽 구조를 그리려면 왼쪽의 내부 구성 패턴을 쓰세요.</span>}
          </label>}
          {pattern.viewType === 'aws' && <label style={{ display: 'grid', gap: 4, maxWidth: 360 }}>
            AWS 구성을 넣을 곳
            <select style={fieldStyle} value={targetViewId ?? ''} disabled={busy} onChange={(e) => setTargetViewId(e.target.value || null)}>
              {canCreateMain && <option value="">새 AWS 배치안</option>}
              {awsViews.map((v) => <option key={v.id} value={v.id}>{viewName(v)} 옆에</option>)}
            </select>
          </label>}
          {views.slice(1).map((v) => {
            const others = views.filter((o) => o.kind === v.kind && o.id !== v.id && viewIds.includes(o.id)).length;
            const blocked = model && !viewIds.includes(v.id) ? viewLimitError(model, v.kind, others + 1) : null;
            return <Check key={v.id} checked={viewIds.includes(v.id)} disabled={busy || Boolean(blocked)} onChange={() => setViewIds(toggle(viewIds, v.id))}>
              {viewName(v)}도 새로 만들기{blocked && <span style={{ ...muted, display: 'block' }}>{blocked}</span>}
            </Check>;
          })}
          {reusable.size > 0 && <Check testId="aa-pattern-reuse" checked={reuse} disabled={busy} onChange={() => setReuse(!reuse)}>
            이름과 종류가 같은 컴포넌트에 이어 붙이기
            <span style={{ ...muted, display: 'block' }}>{[...reusable.values()].map((c) => c.name).join(', ')}</span>
          </Check>}
          <Check testId="aa-pattern-note" checked={note} disabled={busy} onChange={() => setNote(!note)}>
            <span title={checklistText(pattern)}>점검 항목을 메모로 넣기</span>
          </Check>
        </Section>
      </div>
      <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
        <span role={message ? 'alert' : undefined} style={{ flex: 1, minWidth: 0, color: 'var(--danger)', lineHeight: 1.5 }}>{message}</span>
        <Button variant="primary" data-testid="aa-pattern-insert" disabled={busy || !model || Boolean(pattern.innerOf && !ownerId)} onClick={() => void insert()}>{busy ? '넣는 중…' : '설계에 넣기'}</Button>
      </div>
    </div>
  );
}

const muted: CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section style={{ display: 'grid', gap: 8, alignContent: 'start' }}><h3 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{title}</h3>{children}</section>;
}
function List({ items }: { items: string[] }) {
  return <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4, lineHeight: 1.6, color: 'var(--text-secondary)' }}>{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}
function Check({ checked, disabled, onChange, testId, children }: { checked: boolean; disabled?: boolean; onChange: () => void; testId?: string; children: ReactNode }) {
  return (
    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', lineHeight: 1.6 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} data-testid={testId} style={{ marginTop: 4 }} />
      <span>{children}</span>
    </label>
  );
}
