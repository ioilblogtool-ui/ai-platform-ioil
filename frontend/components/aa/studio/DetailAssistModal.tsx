'use client';

// AI 내부 구성 제안: 보낼 내용을 먼저 보이고, 받은 제안에서 고른 것만 내부 구성에 넣는다. 되돌리기 한 번으로 빠진다.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Button from '@/components/Button';
import { LoadError } from '@/components/Card';
import { StatusText } from '@/components/StatusBadge';
import { AaApiError, aaApi } from '@/lib/aa/architecture-api';
import type { DetailAssistPreview, DetailSuggestion, SensitiveScanDetails } from '@/lib/aa/architecture-types';
import { canLink, insertSuggestion, layoutPart, newChecks, suggestionPart, type SuggestionPart } from '@/lib/aa/detail-suggest';
import { newId } from '@/lib/aa/ids';
import { insertFailure } from '@/lib/aa/import-outcome';
import { runElk } from '@/lib/aa/layout-engine';
import { miniCanvasLayout } from '@/lib/aa/overview';
import type { PatternResult } from '@/lib/aa/pattern-ops';
import { useStudio } from '@/lib/aa/studio-store';
import MiniCanvas from '../MiniCanvas';
import { LEVEL as CHECK_LEVEL } from './DesignCheckPanel';
import { fieldStyle } from './SchemaForm';

const ASK_MAX = 500, SHOWN_CHECKS = 6;
const muted: CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 };
const names = (list?: { name: string }[]) => list?.map((c) => c.name).join(', ') || '없음';
const SCAN_LABEL: Record<string, string> = { ip_address: 'IP 주소', internal_domain: '내부 도메인', email: '이메일' };
const PLACE_LABEL: Record<string, string> = { target: '고른 컴포넌트', neighbors: '이웃', inside: '이미 안에 있는 것', insideRelations: '안쪽 관계', requirements: '요구사항', ask: '따로 부탁할 것' };
const costText = (usd: number) => (usd < 0.001 ? '이번 비용 $0.001 미만' : `이번 비용 약 $${usd.toFixed(3)}`);

/** 저장하지 않은 편집까지 서버에 있어야 화면과 같은 내용을 보낸다 */
async function saveFirst(flushEdits: () => void) {
  flushEdits();
  await useStudio.getState().save();
  for (let i = 0; i < 100 && useStudio.getState().saveState === 'saving'; i++) await new Promise((r) => setTimeout(r, 100));
  const { saveState } = useStudio.getState();
  if (saveState !== 'saved') throw new Error(saveState === 'conflict' ? '먼저 저장 충돌을 해결하세요.' : '설계를 저장하지 못했습니다. 저장한 뒤 다시 시도하세요.');
}

export default function DetailAssistModal({ projectId, ownerId, flushEdits, onClose, onInserted }: {
  projectId: string; ownerId: string; flushEdits: () => void; onClose: () => void; onInserted: () => void;
}) {
  const ownerName = useStudio((s) => s.model?.components[ownerId]?.name ?? '');
  const [preview, setPreview] = useState<DetailAssistPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState('');
  const [scan, setScan] = useState<SensitiveScanDetails | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [suggestion, setSuggestion] = useState<DetailSuggestion | null>(null);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      await saveFirst(flushEdits);
      setPreview(await aaApi.previewDetailAssist(projectId, ownerId));
    } catch (e) { setError(e instanceof Error ? e.message : ''); }
  }, [projectId, ownerId, flushEdits]);
  // 열 때 한 번. 이후에는 이 창이 떠 있는 동안 설계를 고칠 수 없다
  const loaded = useRef(false);
  useEffect(() => { if (!loaded.current) { loaded.current = true; void load(); } }, [load]);

  const close = useCallback(() => { if (applying) return; request.current?.abort(); onClose(); }, [applying, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  async function send() {
    if (!preview) return;
    const controller = new AbortController();
    request.current = controller;
    setAsking(true);
    setMessage(null);
    try {
      const result = await aaApi.suggestDetail(projectId, { componentId: ownerId, ask, revision: preview.revision, acknowledgedScan: scan?.confirmable ? scan.scanId : null }, controller.signal);
      setScan(null);
      setSuggestion(result);
    } catch (e) {
      if (controller.signal.aborted) return;
      const failure = e instanceof AaApiError ? e : null;
      setScan(failure?.code === 'SENSITIVE_DATA_DETECTED' ? failure.details as SensitiveScanDetails : null);
      setMessage(e instanceof Error ? e.message : 'AI 답을 받지 못했습니다.');
      if (failure?.code === 'STALE_BASIS') void load();
    } finally {
      if (request.current === controller) { request.current = null; setAsking(false); }
    }
  }

  const context = preview?.context;
  const omitted = preview ? preview.omitted.neighbors + preview.omitted.inside + preview.omitted.requirements : 0;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="AI 내부 구성 제안" data-testid="aa-assist"
        style={{ width: 'min(1040px, 94vw)', height: 'min(840px, 92vh)', display: 'flex', flexDirection: 'column', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 16 }}>AI 내부 구성 제안</b>
          <span style={{ ...muted, flex: 1 }}>{ownerName}의 안쪽을 어떻게 나눌지 제안받고, 고른 것만 넣습니다</span>
          <Button variant="ghost" onClick={close} disabled={applying}>닫기</Button>
        </div>
        {error !== null ? <LoadError what="보낼 내용을" message={error} onRetry={() => void load()} />
          : !context ? <p role="status" style={{ padding: 20, color: 'var(--text-secondary)' }}>보낼 내용을 모으는 중…</p>
            : suggestion ? <Review ownerId={ownerId} suggestion={suggestion} applying={applying} setApplying={setApplying} onBack={() => setSuggestion(null)} onInserted={onInserted} />
              : <>
                <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'grid', gap: 18, alignContent: 'start' }}>
                  <Section title="Claude에 보내는 것">
                    <dl data-testid="aa-assist-context" style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', gap: '6px 16px', lineHeight: 1.6 }}>
                      <dt style={muted}>고른 컴포넌트</dt><dd style={{ margin: 0 }}>{context.target.name}</dd>
                      <dt style={muted}>이웃</dt><dd style={{ margin: 0 }}>{names(context.neighbors)}</dd>
                      <dt style={muted}>이미 안에 있는 것</dt><dd style={{ margin: 0 }}>{names(context.inside)}</dd>
                      <dt style={muted}>연결된 요구사항</dt><dd style={{ margin: 0 }}>{context.requirements?.map((r) => `${r.code} ${r.title}`).join(', ') || '없음'}</dd>
                    </dl>
                    {omitted > 0 && <span style={{ ...muted, color: 'var(--warning)' }}>너무 많아 {omitted}개는 보내지 않습니다.</span>}
                    <span style={muted}>자유 속성, 노트, 다른 컴포넌트는 보내지 않습니다.</span>
                    <details><summary style={{ ...muted, cursor: 'pointer' }}>보낼 글 그대로 보기</summary>
                      <pre data-testid="aa-assist-raw" style={{ margin: '8px 0 0', padding: 12, maxHeight: 260, overflow: 'auto', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(ask.trim() ? { ...context, ask: ask.trim() } : context, null, 1)}</pre>
                    </details>
                  </Section>
                  <label style={{ display: 'grid', gap: 6 }}>
                    <b style={{ fontWeight: 600 }}>따로 부탁할 것 (선택)</b>
                    <textarea value={ask} maxLength={ASK_MAX} rows={3} disabled={asking} data-testid="aa-assist-ask" placeholder="예: 실패한 주문을 다시 처리하는 경로가 보이게 나눠 주세요"
                      onChange={(e) => { setAsk(e.target.value); setScan(null); setMessage(null); }} style={{ ...fieldStyle, resize: 'vertical' }} />
                  </label>
                  {scan && <ul data-testid="aa-assist-scan" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
                    {scan.issues.map((i) => <li key={`${i.rule}${i.path}${i.sample}`}>{SCAN_LABEL[i.rule] ?? '키·토큰'} {i.sample} <span style={muted}>{PLACE_LABEL[i.path.split(/[.[]/)[0]] ?? i.path}</span></li>)}
                  </ul>}
                </div>
                <Footer message={message}>
                  {asking && <span role="status" style={muted}>제안을 만드는 중… 15초쯤 걸립니다</span>}
                  <Button variant="primary" data-testid="aa-assist-send" disabled={asking || Boolean(scan && !scan.confirmable)} onClick={() => void send()}>
                    {asking ? '기다리는 중…' : scan?.confirmable ? '확인했고, 그대로 보내기' : '제안 받기'}</Button>
                </Footer>
              </>}
      </div>
    </div>
  );
}

function Review({ ownerId, suggestion, applying, setApplying, onBack, onInserted }: {
  ownerId: string; suggestion: DetailSuggestion; applying: boolean; setApplying: (on: boolean) => void; onBack: () => void; onInserted: () => void;
}) {
  const model = useStudio((s) => s.model);
  const registry = useStudio((s) => s.registry);
  const requirements = useStudio((s) => s.requirements);
  const placementWarnings = useStudio((s) => s.placementWarnings);
  const [picked, setPicked] = useState(() => new Set(suggestion.components.map((c) => c.key)));
  const [links, setLinks] = useState(() => new Set(suggestion.relations.map((_, i) => i)));
  const [message, setMessage] = useState<string | null>(null);
  const [laid, setLaid] = useState<{ from: SuggestionPart; value: SuggestionPart } | null>(null);

  const chosen = useMemo(() => (model ? suggestionPart(model, ownerId, suggestion, picked, links) : null), [model, ownerId, suggestion, picked, links]);
  useEffect(() => {
    if (!chosen) return;
    let stale = false;
    void layoutPart(chosen.part, registry, runElk).then((part) => { if (!stale) setLaid({ from: chosen, value: { ...chosen, part } }); });
    return () => { stale = true; };
  }, [chosen, registry]);
  const ready = laid && laid.from === chosen ? laid.value : null;

  const canvas = useMemo(() => (laid ? miniCanvasLayout(laid.value.part.modelFragment) : null), [laid]);
  const checks = useMemo(() => {
    if (!model || !ready) return [];
    const trial = insertSuggestion(model, ownerId, ready, registry, newId);
    return 'error' in trial ? [] : newChecks(model, trial.model, placementWarnings);
  }, [model, ready, ownerId, registry, placementWarnings]);

  const nameOf = (id: string) => suggestion.components.find((c) => c.key === id)?.name ?? model?.components[id]?.name ?? '?';
  const codeOf = (id: string) => requirements.find((r) => r.id === id)?.code;
  const flip = <T,>(set: Set<T>, value: T) => { const next = new Set(set); if (!next.delete(value)) next.add(value); return next; };

  async function apply() {
    if (!ready) return;
    setApplying(true);
    setMessage(null);
    try {
      let result: PatternResult | null = null;
      const outcome = await useStudio.getState().applyImport((latest) => {
        const built = insertSuggestion(latest, ownerId, ready, registry, newId);
        if (!('error' in built)) result = built;
        return built;
      });
      if (outcome.status !== 'saved' || !result) { setMessage(insertFailure(outcome)); return; }
      const { viewId, nodeIds } = result as PatternResult;
      useStudio.setState({ viewId, panel: 'canvas', selectedNodeIds: nodeIds, selectedEdgeIds: [], focusNodeId: nodeIds[0] ?? null });
      onInserted();
    } finally {
      setApplying(false);
    }
  }

  const { usage } = suggestion;
  return <>
    <div data-testid="aa-assist-review" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'grid', gap: 18, alignContent: 'start' }}>
      <div style={{ lineHeight: 1.6 }}>{suggestion.summary}</div>
      {canvas && <MiniCanvas layout={canvas} height={280} label="제안 미리보기" testId="aa-assist-preview" />}
      <Section title={`컴포넌트 ${picked.size}/${suggestion.components.length}`}>
        {!suggestion.components.length && <span style={muted}>쓸 수 있는 제안이 없습니다. 부탁할 내용을 적어 다시 받아 보세요.</span>}
        {suggestion.components.map((c) => (
          <Check key={c.key} testId="aa-assist-component" checked={picked.has(c.key)} disabled={applying} onChange={() => setPicked(flip(picked, c.key))}>
            <b style={{ fontWeight: 600 }}>{c.name}</b> <span style={muted}>{[registry?.types[c.type]?.label ?? c.type, c.technology, ...c.requirementIds.map(codeOf)].filter(Boolean).join(' · ')}</span>
            <span style={{ ...muted, display: 'block' }}>{c.description}{c.reason && <> 이유: {c.reason}</>}</span>
          </Check>
        ))}
      </Section>
      {suggestion.relations.length > 0 && <Section title={`관계 ${Object.keys(chosen?.part.modelFragment.relations ?? {}).length}/${suggestion.relations.length}`}>
        {suggestion.relations.map((r, i) => {
          const possible = canLink(r, suggestion, picked);
          return <Check key={i} testId="aa-assist-relation" checked={possible && links.has(i)} disabled={applying || !possible} onChange={() => setLinks(flip(links, i))}>
            {nameOf(r.from)} → {nameOf(r.to)} <span style={muted}>{[r.label, r.protocol, r.mode === 'async' ? '비동기' : '동기'].filter(Boolean).join(' · ')}</span>
          </Check>;
        })}
      </Section>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18 }}>
        {suggestion.assumptions.length > 0 && <Section title="가정한 것"><List items={suggestion.assumptions} /></Section>}
        {suggestion.cautions.length > 0 && <Section title="조심할 것"><List items={suggestion.cautions} /></Section>}
        {suggestion.dropped.length > 0 && <Section title="뺀 제안"><List items={suggestion.dropped} /></Section>}
      </div>
      <Section title="넣으면 설계 점검에 새로 걸리는 것">
        {!checks.length ? <span style={muted}>{ready ? '없습니다.' : '확인하는 중…'}</span> : <div data-testid="aa-assist-checks" style={{ display: 'grid', gap: 6 }}>
          {checks.slice(0, SHOWN_CHECKS).map((c) => <div key={c.id} style={{ lineHeight: 1.6 }}>
            <StatusText {...CHECK_LEVEL[c.level]} /> {c.title} <span style={muted}>{c.message}</span>
          </div>)}
          {checks.length > SHOWN_CHECKS && <span style={muted}>그 밖에 {checks.length - SHOWN_CHECKS}건. 넣은 뒤 [점검]에서 볼 수 있습니다.</span>}
        </div>}
      </Section>
    </div>
    <Footer message={message}>
      <span data-testid="aa-assist-cost" style={muted} title={`${usage.model} · 입력 ${usage.input.toLocaleString()} · 출력 ${usage.output.toLocaleString()} 토큰`}>
        {usage.costUsd === null ? '비용을 계산할 수 없습니다' : costText(usage.costUsd)}</span>
      <Button variant="ghost" disabled={applying} onClick={onBack}>다시 받기</Button>
      <Button variant="primary" data-testid="aa-assist-apply" disabled={applying || !ready || !picked.size} onClick={() => void apply()}>{applying ? '넣는 중…' : '고른 것 넣기'}</Button>
    </Footer>
  </>;
}

function Footer({ message, children }: { message: string | null; children: ReactNode }) {
  return (
    <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
      <span role={message ? 'alert' : undefined} style={{ flex: 1, minWidth: 0, color: 'var(--danger)', lineHeight: 1.5 }}>{message}</span>
      {children}
    </div>
  );
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section style={{ display: 'grid', gap: 8, alignContent: 'start' }}><h3 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{title}</h3>{children}</section>;
}
function List({ items }: { items: string[] }) {
  return <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4, lineHeight: 1.6, color: 'var(--text-secondary)' }}>{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}
function Check({ checked, disabled, onChange, testId, children }: { checked: boolean; disabled?: boolean; onChange: () => void; testId: string; children: ReactNode }) {
  return (
    <label data-testid={testId} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', lineHeight: 1.6 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} style={{ marginTop: 4 }} />
      <span>{children}</span>
    </label>
  );
}
