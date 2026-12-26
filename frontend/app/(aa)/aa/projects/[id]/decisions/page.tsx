'use client';

// 결정 기록(ADR): 목록과 상세, 배치안 비교에서 바로 만들기.
// 주소: ?id=<결정> 상세, ?compare=<viewId,viewId> 비교 편집(Studio의 '대안 비교')
import { use, useCallback, useEffect, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Card, { EmptyState, LoadError } from '@/components/Card';
import Icon from '@/components/Icon';
import MarkdownPreview from '@/components/MarkdownPreview';
import PageHeader from '@/components/PageHeader';
import { StatusText } from '@/components/StatusBadge';
import CompareTable from '@/components/aa/decisions/CompareTable';
import DecisionEditor, { emptyDecision } from '@/components/aa/decisions/DecisionEditor';
import { RUN_LAYERS } from '@/components/aa/studio/LayerStrip';
import { usePhoneDetail } from '@/hooks/usePhoneDetail';
import { AaApiError, deleteDecision, getAaProject, getDraft, getTypeRegistry, listDecisions, setDecisionStatus } from '@/lib/aa/architecture-api';
import type { ArchitectureModel, Decision, DecisionInput, DecisionStatus, DraftResponse, TypeRegistry } from '@/lib/aa/architecture-types';
import { comparablePlans, DECISION_LIMITS, planOption } from '@/lib/aa/compare-plans';
import { DECISION_STATUS, linkedComponents, replacedBy } from '@/lib/aa/decision-format';

const muted: CSSProperties = { color: 'var(--text-muted)', fontSize: 13 };
const day = (iso: string) => new Date(iso).toLocaleDateString('ko-KR');
const errorText = (e: unknown) => (e instanceof AaApiError && e.status === 404 ? '프로젝트나 결정 기록을 찾을 수 없습니다.' : e instanceof Error ? e.message : '알 수 없는 오류');

type Editing = { decision: Decision | null; initial: DecisionInput };

export default function DecisionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Decisions key={id} id={id} />;
}

function Decisions({ id }: { id: string }) {
  const router = useRouter();
  const base = `/aa/projects/${id}`;
  const [name, setName] = useState('');
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const [draft, setDraft] = useState<DraftResponse | null>(null);
  const [registry, setRegistry] = useState<TypeRegistry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; failed?: boolean } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const phone = usePhoneDetail();

  const load = useCallback(async () => {
    try {
      const [list, d, types] = await Promise.all([listDecisions(id), getDraft(id), getTypeRegistry()]);
      setDecisions(list); setDraft(d); setRegistry(types); setError(null);
      return { list, d, types };
    } catch (e) { setError(errorText(e)); return null; }
  }, [id]);

  // 처음 한 번만 주소를 읽는다. 저장·취소한 뒤 다시 편집이 열리지 않게 주소도 비운다
  const start = useCallback(async () => {
    const loaded = await load();
    if (!loaded) return;
    const query = new URLSearchParams(window.location.search);
    const wanted = query.get('id');
    setSelectedId(loaded.list.find((d) => d.id === wanted)?.id ?? loaded.list[0]?.id ?? null);
    const model = loaded.d.model;
    const known = new Set(comparablePlans(model, RUN_LAYERS).map((p) => p.viewId));
    const views = [...new Set((query.get('compare') ?? '').split(','))].filter((v) => known.has(v)).slice(0, DECISION_LIMITS.options);
    if (views.length) {
      const options = views.map((v) => planOption(model, v, { registry: loaded.types, layers: RUN_LAYERS }));
      setEditing({ decision: null, initial: { ...emptyDecision(), options, basisRevision: loaded.d.revision } });
    }
  }, [load]);
  useEffect(() => {
    getAaProject(id).then((p) => setName(p.name)).catch(() => {});
    void start();   // eslint-disable-line react-hooks/set-state-in-effect
  }, [id, start]);

  const selected = decisions?.find((d) => d.id === selectedId) ?? null;
  const select = (decisionId: string | null) => {
    setSelectedId(decisionId);
    window.history.replaceState(null, '', decisionId ? `${base}/decisions?id=${decisionId}` : `${base}/decisions`);
  };
  const edit = (next: Editing) => { setNotice(null); setEditing(next); window.scrollTo(0, 0); };

  async function run(work: () => Promise<string>, after: string | null) {
    setBusy(true);
    setNotice(null);
    try {
      const text = await work();
      await load();
      select(after);
      setNotice({ text });
    } catch (e) {
      setNotice({ text: errorText(e), failed: true });
      // 다른 곳에서 바뀐 것이면 지금 상태를 다시 보여 준다
      if (e instanceof AaApiError && e.status === 409) await load();
    } finally { setBusy(false); }
  }
  const changeStatus = (d: Decision, status: DecisionStatus) => void run(async () => {
    await setDecisionStatus(id, d, status);
    return status === 'accepted' ? `${d.code}을(를) 채택했습니다.` : `${d.code}의 채택을 취소했습니다.`;
  }, d.id);
  const remove = (d: Decision) => {
    if (!confirm(`${d.code} “${d.title}”을(를) 삭제할까요? 되돌릴 수 없습니다.`)) return;
    void run(async () => { await deleteDecision(id, d.id); return `${d.code}을(를) 삭제했습니다.`; }, decisions?.find((x) => x.id !== d.id)?.id ?? null);
  };

  return (
    <>
      <PageHeader title={editing ? (editing.decision ? `${editing.decision.code} 고치기` : '새 결정 기록') : '결정 기록'} badge={name || undefined}
        breadcrumbs={[{ label: 'AA Workbench', href: '/aa/projects' }, { label: name || '프로젝트', href: base }]}
        actions={!editing && <div className="ui-page-actions">
          <Button onClick={() => router.push(`${base}/architecture`)}>Studio</Button>
          <Button variant="primary" disabled={!decisions} onClick={() => edit({ decision: null, initial: emptyDecision() })} data-testid="aa-decision-new">새 결정</Button>
        </div>}
      />
      <main style={{ padding: '20px 28px', maxWidth: 1280 }}>
        {error && <Card><LoadError what="결정 기록을" message={error} onRetry={() => void start()} /></Card>}
        {notice && <div role={notice.failed ? 'alert' : 'status'} data-testid="aa-decision-notice" style={{ marginBottom: 12, fontSize: 13, color: notice.failed ? 'var(--danger)' : 'var(--success)' }}>{notice.text}</div>}
        {!decisions && !error && <Card><span style={muted}>불러오는 중…</span></Card>}
        {decisions && editing && (
          <DecisionEditor projectId={id} decision={editing.decision} initial={editing.initial} draft={draft} registry={registry} decisions={decisions}
            onCancel={() => { setEditing(null); select(selectedId); }}
            onSaved={(saved) => {
              setDecisions((list) => [saved, ...(list ?? []).filter((d) => d.id !== saved.id)].sort((a, b) => b.code.localeCompare(a.code, 'en', { numeric: true })));
              setEditing(null); select(saved.id); setNotice({ text: `${saved.code}을(를) 저장했습니다.` });
            }} />
        )}
        {decisions && !editing && (decisions.length === 0
          ? <Card><EmptyState icon="scale" text="아직 결정 기록이 없습니다. Studio의 배치안에서 [대안 비교]를 누르거나, [새 결정]으로 바로 적으세요." /></Card>
          : <div className="ui-pair ui-grid" data-open={phone.open || undefined} style={{ '--cols': '300px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
              <div style={{ display: 'grid', gap: 6 }} data-testid="aa-decision-list">
                {decisions.map((d) => (
                  <button key={d.id} type="button" className="ui-card-link" aria-current={d.id === selectedId || undefined} onClick={() => { select(d.id); phone.show(); }} data-testid="aa-decision-item"
                    style={{ display: 'grid', gap: 4, padding: '10px 12px', textAlign: 'left', cursor: 'pointer', font: 'inherit', fontSize: 13, color: 'var(--text)', boxShadow: d.id === selectedId ? 'inset 2px 0 0 var(--text)' : undefined }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={muted}>{d.code}</span><StatusText {...DECISION_STATUS[d.status]} /></span>
                    <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{d.title}</span>
                  </button>
                ))}
              </div>
              <div style={{ minWidth: 0 }}>
                <button ref={phone.backRef} type="button" className="ui-btn ui-btn-ghost ui-phone-only" onClick={phone.close}><Icon name="arrow-left" /> 목록</button>
                {selected && <DecisionDetail decision={selected} decisions={decisions} model={draft?.model ?? null} busy={busy} onSelect={select}
                  onOpenComponent={(componentId) => router.push(`${base}/architecture?focus=${encodeURIComponent(componentId)}`)}
                  onStatus={(status) => changeStatus(selected, status)} onRemove={() => remove(selected)}
                  onEdit={() => {
                    const { title, context, options, decision, consequences, basisRevision, supersedesId } = selected;
                    edit({ decision: selected, initial: { title, context, options, decision, consequences, basisRevision, supersedesId } });
                  }}
                  onReplace={() => edit({ decision: null, initial: { ...emptyDecision(), supersedesId: selected.id } })} />}
              </div>
            </div>)}
      </main>
    </>
  );
}

function DecisionDetail({ decision: d, decisions, model, busy, onSelect, onOpenComponent, onStatus, onEdit, onRemove, onReplace }: {
  decision: Decision; decisions: Decision[]; model: ArchitectureModel | null; busy: boolean;
  onSelect: (id: string) => void; onOpenComponent: (id: string) => void; onStatus: (status: DecisionStatus) => void; onEdit: () => void; onRemove: () => void; onReplace: () => void;
}) {
  const previous = decisions.find((x) => x.id === d.supersedesId);
  const next = replacedBy(decisions, d.id);
  const components = model ? linkedComponents(model, d.id) : [];
  const block = (title: string, text: string, empty: string) => (
    <section><h3 style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600 }}>{title}</h3>{text ? <MarkdownPreview content={text} mermaid={false} /> : <span style={muted}>{empty}</span>}</section>
  );
  const link = (x: Decision) => <button type="button" className="ui-link" onClick={() => onSelect(x.id)}>{x.code} {x.title}</button>;
  return (
    <Card style={{ display: 'grid', gap: 20, minWidth: 0 }}>
      <div style={{ display: 'grid', gap: 8 }} data-testid="aa-decision-detail">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <span style={muted}>{d.code}</span><StatusText {...DECISION_STATUS[d.status]} />
          <span style={muted}>{d.decidedAt ? `${day(d.decidedAt)} 채택` : `${day(d.createdAt)} 작성`}</span>
        </div>
        <h2 style={{ margin: 0, fontSize: 18, lineHeight: '26px', fontWeight: 600, overflowWrap: 'anywhere' }}>{d.title}</h2>
        {previous && <div style={muted}>{d.status === 'proposed' ? '채택하면 대체할 결정' : '대체한 결정'}: {link(previous)}</div>}
        {next && d.status === 'superseded' && <div style={muted}>이 결정을 대체한 결정: {link(next)}</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
          {d.status === 'proposed' && <>
            <Button size="sm" variant="primary" disabled={busy || !d.decision} onClick={() => onStatus('accepted')} data-testid="aa-decision-accept">채택</Button>
            <Button size="sm" disabled={busy} onClick={onEdit} data-testid="aa-decision-edit">고치기</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onRemove} data-testid="aa-decision-delete">삭제</Button>
          </>}
          {d.status === 'accepted' && <>
            <Button size="sm" disabled={busy} onClick={onReplace} data-testid="aa-decision-replace">이 결정을 대체할 새 결정</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onStatus('proposed')} data-testid="aa-decision-reopen">채택 취소</Button>
          </>}
        </div>
        {d.status === 'proposed' && !d.decision && <span style={{ ...muted, fontSize: 12 }}>채택하려면 [고치기]에서 결정 내용을 적어 주세요.</span>}
      </div>
      {block('배경', d.context, '적지 않음')}
      {d.options.length > 0 && <section style={{ minWidth: 0 }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600 }}>대안 비교 {d.basisRevision && d.options.some((o) => o.facts.length) && <span style={{ ...muted, fontSize: 12, fontWeight: 400 }}>Draft rev {d.basisRevision}에서 계산한 값</span>}</h3>
        <CompareTable options={d.options} />
      </section>}
      {block('결정', d.decision, '아직 정하지 않음')}
      {block('결과', d.consequences, '적지 않음')}
      <section>
        <h3 style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600 }}>관련 컴포넌트</h3>
        {components.length
          ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{components.map((c) => <button key={c.id} type="button" className="ui-btn ui-btn-sm" onClick={() => onOpenComponent(c.id)}>{c.name}</button>)}</div>
          : <span style={muted}>Studio에서 컴포넌트를 고르고 오른쪽 ‘설계 결정’에서 연결합니다.</span>}
      </section>
    </Card>
  );
}
