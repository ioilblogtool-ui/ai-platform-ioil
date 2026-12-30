'use client';

// 배치 초안: Logical 컴포넌트마다 어디에 놓을지 보고 고른 뒤 Deployment·AWS·K8s 구성도를 만든다. 규칙은 lib/aa/draft-views.ts.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import Button from '@/components/Button';
import type { ArchitectureModel } from '@/lib/aa/architecture-types';
import { buildDraft, DRAFT_FORMS, draftForm, draftRows, draftTargets, placeDraft, placeLabel, STAGES, type DraftForm, type DraftKind, type DraftOptions, type DraftPlace } from '@/lib/aa/draft-views';
import { newId } from '@/lib/aa/ids';
import { insertFailure } from '@/lib/aa/import-outcome';
import { VARIANT_MAX } from '@/lib/aa/model-ops';
import { useStudio } from '@/lib/aa/studio-store';
import { RUN_LAYERS } from './LayerStrip';
import { fieldStyle } from './SchemaForm';

const muted: CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 };
const cell: CSSProperties = { padding: '6px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left', verticalAlign: 'middle', overflowWrap: 'anywhere' };
const head: CSSProperties = { ...cell, position: 'sticky', top: 0, background: 'var(--surface)', fontWeight: 600 };
const title: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 600 };
const FORMS = DRAFT_FORMS.filter((f) => RUN_LAYERS.includes(f.kind));
const DEFAULT_FORM: Record<DraftKind, DraftForm> = { deployment: 'vm', aws: 'eks', kubernetes: 'k8s' };

/** 겹치지 않는 배치안 이름 */
function variantFor(model: ArchitectureModel, form: DraftForm) {
  const { kind, variant } = draftForm(form), used = new Set(model.views.filter((v) => v.kind === kind).map((v) => v.variant));
  for (let i = 1; ; i++) { const name = i === 1 ? variant : `${variant} ${i}`; if (!used.has(name)) return name; }
}

export default function DraftViewsModal({ kind, onClose, onInserted }: { kind: DraftKind; onClose: () => void; onInserted: () => void }) {
  const model = useStudio((s) => s.model);
  const registry = useStudio((s) => s.registry);
  const viewId = useStudio((s) => s.viewId);
  const [form, setForm] = useState<DraftForm>(DEFAULT_FORM[kind]);
  // 지금 보고 있는 배치안이 비어 있으면 거기에 채운다
  const [target, setTarget] = useState<string | null>(() => (model && draftTargets(model, DEFAULT_FORM[kind]).find((v) => v.id === viewId && !v.nodes.length)?.id) || null);
  const [variant, setVariant] = useState(() => (model ? variantFor(model, DEFAULT_FORM[kind]) : ''));
  const [stage, setStage] = useState<DraftOptions['stage']>('prod');
  const [entry, setEntry] = useState<DraftOptions['entry']>(null);
  const [changes, setChanges] = useState<Record<string, DraftPlace>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const rows = useMemo(() => (model ? draftRows(model, form, target).map((r) => ({ ...r, picked: changes[r.id] ?? r.place })) : []), [model, form, target, changes]);
  const options = useMemo<DraftOptions>(() => ({ target, variant, stage, entry }), [target, variant, stage, entry]);
  // 미리 만들어 보고 개수와 넣지 못하는 이유를 보인다
  const preview = useMemo(() => (model ? buildDraft(model, form, rows.map((r) => ({ id: r.id, place: r.picked })), options, registry, newId) : null), [model, form, rows, options, registry]);
  if (!model || !preview) return null;

  const current = draftForm(form), targets = draftTargets(model, form);
  const total = Object.values(model.components).filter((c) => c.layer === 'logical').length;
  const own = rows.filter((r) => !r.external), placed = own.filter((r) => r.picked !== 'skip' && r.picked !== 'system').length;
  const error = 'error' in preview ? preview.error : null;
  const fresh = !targets.find((v) => v.id === target)?.nodes.length;

  function chooseForm(next: DraftForm) {
    setForm(next); setChanges({}); setMessage(null);
    if (draftForm(next).kind !== current.kind) setTarget(null);
    setVariant(variantFor(model!, next));
  }

  async function insert() {
    const base = useStudio.getState().model;
    if (!base) return;
    setMessage(null); setBusy(true);
    try {
      const draft = buildDraft(base, form, rows.map((r) => ({ id: r.id, place: r.picked })), options, registry, newId);
      if ('error' in draft) { setMessage(draft.error); return; }
      const { runElk } = await import('@/lib/aa/layout-engine');
      const result = await placeDraft(draft, registry, runElk).catch(() => null);
      if (!result) { setMessage('자리를 정하지 못해 넣지 않았습니다. 다시 누르거나 넣을 컴포넌트를 줄여 보세요.'); return; }
      const outcome = await useStudio.getState().applyImport((latest) => (latest === base ? { model: result, summary: draft.summary } : { error: '그사이 설계가 바뀌었습니다. 다시 만들어 주세요.' }));
      if (outcome.status !== 'saved') { setMessage(insertFailure(outcome)); return; }
      const [first] = draft.views;
      useStudio.setState({ viewId: first.viewId, panel: 'canvas', selectedNodeIds: [], selectedEdgeIds: [], focusNodeId: first.nodeIds[0] });
      onInserted();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="배치 초안 만들기" data-testid="aa-draft"
        style={{ width: 'min(960px, 94vw)', height: 'min(860px, 92vh)', display: 'flex', flexDirection: 'column', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 16 }}>배치 초안 만들기</b>
          <span style={{ ...muted, flex: 1 }}>Logical 구성에서 정해진 규칙으로 만듭니다. AI를 쓰지 않습니다</span>
          <Button variant="ghost" onClick={onClose} disabled={busy}>닫기</Button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'grid', gap: 18, alignContent: 'start' }}>
          <section style={{ display: 'grid', gap: 8 }}>
            <h3 style={title}>어디에 배치하나요</h3>
            <div role="group" aria-label="배치 형태" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {FORMS.map((f) => <button key={f.key} className={`ui-btn ui-btn-sm${form === f.key ? ' ui-btn-primary' : ''}`} aria-pressed={form === f.key} disabled={busy} data-testid={`aa-draft-form-${f.key}`} onClick={() => chooseForm(f.key)}>{f.label}</button>)}
            </div>
            <span style={muted}>{current.hint}</span>
          </section>

          <section style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            <label style={{ display: 'grid', gap: 4, width: 260 }}>넣을 곳
              <select value={target ?? ''} disabled={busy} style={fieldStyle} data-testid="aa-draft-target" onChange={(e) => { setTarget(e.target.value || null); setChanges({}); setMessage(null); }}>
                <option value="">새로 만들기</option>
                {targets.map((v) => <option key={v.id} value={v.id}>{v.variant ?? v.name}{v.nodes.length ? ' (빠진 것만 더하기)' : ' (비어 있음)'}</option>)}
              </select>
            </label>
            {!target && <label style={{ display: 'grid', gap: 4, width: 260 }}>배치안 이름
              <input value={variant} maxLength={VARIANT_MAX} disabled={busy} style={fieldStyle} data-testid="aa-draft-variant" onChange={(e) => { setVariant(e.target.value); setMessage(null); }} />
            </label>}
            {current.kind === 'deployment' && fresh && <label style={{ display: 'grid', gap: 4, width: 140 }}>환경
              <select value={stage} disabled={busy} style={fieldStyle} onChange={(e) => setStage(e.target.value as DraftOptions['stage'])}>{Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>}
            {rows.some((r) => r.picked === 'alb') && <label style={{ display: 'grid', gap: 4, width: 220 }}>ALB로 들어오는 곳
              <select value={entry ?? ''} disabled={busy} style={fieldStyle} data-testid="aa-draft-entry" onChange={(e) => setEntry((e.target.value || null) as DraftOptions['entry'])}>
                <option value="">아직 모름</option><option value="internet-facing">인터넷</option><option value="internal">사내망·VPC 안</option>
              </select>
            </label>}
          </section>

          <section style={{ display: 'grid', gap: 8 }}>
            <h3 style={title}>컴포넌트마다 놓을 곳</h3>
            {!rows.length ? <span style={muted}>{total ? '이 배치안에는 빠진 컴포넌트가 없습니다.' : 'Logical에 컴포넌트가 없습니다. 먼저 Logical 구성을 그려 주세요.'}</span> : (
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'auto', maxHeight: 420 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={head}>Logical</th><th style={head}>종류</th><th style={{ ...head, width: 190 }}>놓을 곳</th><th style={head}>참고</th></tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.id} data-testid="aa-draft-row">
                      <th scope="row" style={{ ...cell, fontWeight: 400, color: r.picked === 'skip' ? 'var(--text-muted)' : 'var(--text)' }}>{r.name}</th>
                      <td style={{ ...cell, color: 'var(--text-secondary)' }}>{registry?.types[r.type]?.label ?? r.type}</td>
                      <td style={cell}><select aria-label={`${r.name} 놓을 곳`} value={r.picked} disabled={busy || r.choices.length < 2} style={{ ...fieldStyle, fontSize: 12, padding: '5px 6px' }}
                        onChange={(e) => { setChanges({ ...changes, [r.id]: e.target.value as DraftPlace }); setMessage(null); }}>{r.choices.map((p) => <option key={p} value={p}>{placeLabel(p)}</option>)}</select></td>
                      <td style={{ ...cell, ...muted }}>{r.picked === r.place ? r.note : ''}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>

          <section style={{ display: 'grid', gap: 4 }}>
            <h3 style={title}>넣은 뒤 직접 채울 것</h3>
            <span style={muted}>사양{current.kind === 'aws' ? '·CIDR' : ''}과 대수는 Logical에 적힌 것만 옮기고 나머지는 비워 둡니다. 상자의 이름과 나눈 방식은 가정이니 실제와 맞는지 보세요.</span>
            <span style={muted}>연결선은 Logical의 호출을 따라 긋습니다. timeout과 인증은 Logical의 관계에만 둡니다.{form === 'k8s' || form === 'eks' ? ' K8s의 Service, Ingress, 노드, 볼륨은 넣지 않습니다.' : ''}</span>
          </section>
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span role="status" data-testid="aa-draft-summary" style={{ flex: 1, minWidth: 0, lineHeight: 1.5, color: message || (error && rows.length) ? 'var(--danger)' : 'var(--text-secondary)' }}>
            {message ?? (error ? (rows.length ? error : '') : `컴포넌트 ${own.length}개 중 ${placed}개를 배치합니다 · 새 상자 ${'error' in preview ? 0 : preview.summary.newComponents}개, 연결선 ${'error' in preview ? 0 : preview.summary.newRelations}개`)}
          </span>
          <Button variant="primary" data-testid="aa-draft-insert" disabled={busy || !!error} onClick={() => void insert()}>{busy ? '만드는 중…' : '초안 만들기'}</Button>
        </div>
      </div>
    </div>
  );
}
