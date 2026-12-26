'use client';

// 결정 기록 만들기·고치기. 비교 값은 지금 Draft에서 계산해 함께 저장한다.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import Button from '@/components/Button';
import Card from '@/components/Card';
import Icon from '@/components/Icon';
import { RUN_LAYERS } from '@/components/aa/studio/LayerStrip';
import { createDecision, updateDecision } from '@/lib/aa/architecture-api';
import type { Decision, DecisionInput, DecisionOption, DraftResponse, TypeRegistry } from '@/lib/aa/architecture-types';
import { blankOption, comparablePlans, DECISION_LIMITS, factsOutdated, planOption, refreshFacts } from '@/lib/aa/compare-plans';
import CompareTable from './CompareTable';

const field: CSSProperties = { display: 'grid', gap: 6, fontSize: 13 };
const hint: CSSProperties = { fontSize: 12, color: 'var(--text-muted)' };
const area: CSSProperties = { width: '100%', height: 'auto', padding: '8px 10px', resize: 'vertical', lineHeight: 1.6 };

export const emptyDecision = (): DecisionInput => ({ title: '', context: '', options: [], decision: '', consequences: '', basisRevision: null, supersedesId: null });

export default function DecisionEditor({ projectId, decision, initial, draft, registry, decisions, onSaved, onCancel }: {
  projectId: string;
  /** 없으면 새로 만든다 */
  decision: Decision | null;
  initial: DecisionInput;
  draft: DraftResponse | null;
  registry: TypeRegistry | null;
  decisions: Decision[];
  onSaved: (saved: Decision) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<DecisionInput>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settings = useMemo(() => ({ registry, layers: RUN_LAYERS }), [registry]);
  const model = draft?.model ?? null;
  const set = (patch: Partial<DecisionInput>) => setForm((f) => ({ ...f, ...patch }));
  const setOptions = (options: DecisionOption[]) => set({ options });
  const dirty = JSON.stringify(form) !== JSON.stringify(decision ? initial : emptyDecision());

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const plans = model ? comparablePlans(model, RUN_LAYERS).filter((p) => !form.options.some((o) => o.viewId === p.viewId)) : [];
  const outdated = useMemo(() => Boolean(model && factsOutdated(form.options, model, settings)), [model, form.options, settings]);
  const add = (value: string) => {
    if (value === 'blank') setOptions([...form.options, blankOption()]);
    else if (model && draft) set({ options: [...form.options, planOption(model, value, settings)], basisRevision: outdated ? form.basisRevision : draft.revision });
  };
  // 대체할 수 있는 것: 지금 채택된 결정. 이미 고른 것은 상태가 바뀌었어도 보인다
  const previous = decisions.filter((d) => d.id !== decision?.id && (d.status === 'accepted' || d.id === form.supersedesId));

  async function save() {
    if (!form.title.trim()) { setError('제목을 적어 주세요.'); return; }
    if (form.options.some((o) => !o.name.trim())) { setError('이름이 빈 대안이 있습니다.'); return; }
    setSaving(true);
    setError(null);
    try {
      onSaved(decision ? await updateDecision(projectId, decision, form) : await createDecision(projectId, form));
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
      setSaving(false);
    }
  }

  const long = (label: string, key: 'context' | 'decision' | 'consequences', note: string) => (
    <label style={field}>
      <span>{label} <span style={hint}>{note}</span></span>
      <textarea className="ui-input" rows={4} style={area} maxLength={DECISION_LIMITS.text} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} data-testid={`aa-decision-${key}`} />
    </label>
  );

  return (
    <div style={{ display: 'grid', gap: 16, minWidth: 0 }} data-testid="aa-decision-editor">
      <Card style={{ display: 'grid', gap: 16 }}>
        <label style={field}>
          <span>제목</span>
          <input className="ui-input" autoFocus maxLength={DECISION_LIMITS.title} value={form.title} placeholder="예: 조회 서비스를 EKS로 옮긴다" onChange={(e) => set({ title: e.target.value })} data-testid="aa-decision-title" />
        </label>
        {long('배경', 'context', '왜 정해야 하는지, 지켜야 할 조건')}
      </Card>

      <Card style={{ display: 'grid', gap: 12, minWidth: 0 }}>
        <div className="ui-wrap" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 14, flex: 1 }}>대안 비교</b>
          {form.options.length < DECISION_LIMITS.options ? (
            <select className="ui-input" aria-label="대안 더하기" style={{ width: 'auto', maxWidth: '100%' }} value="" onChange={(e) => add(e.target.value)} data-testid="aa-decision-add-option">
              <option value="">+ 대안 더하기 ({form.options.length}/{DECISION_LIMITS.options})</option>
              {plans.map((p) => <option key={p.viewId} value={p.viewId}>{p.kind} · {p.name}</option>)}
              <option value="blank">배치안 없이 직접 적기</option>
            </select>
          ) : <span style={hint}>대안은 {DECISION_LIMITS.options}개까지 비교합니다</span>}
        </div>
        {outdated && draft && (
          <div role="status" data-testid="aa-decision-outdated" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--warning)' }}>
            <Icon name="alert" /> 비교 값을 계산한 뒤 설계가 바뀌었습니다.
            <Button size="sm" onClick={() => model && set({ options: refreshFacts(form.options, model, settings), basisRevision: draft.revision })}>지금 설계로 다시 계산</Button>
          </div>
        )}
        {form.options.length
          ? <CompareTable options={form.options} onRemove={(i) => setOptions(form.options.filter((_, at) => at !== i))}
              onChange={(i, patch) => setOptions(form.options.map((o, at) => (at === i ? { ...o, ...patch } : patch.chosen ? { ...o, chosen: false } : o)))} />
          : <div style={{ ...hint, fontSize: 13 }}>배치안을 고르면 서버 대수, CPU·메모리, 사용 기술, 점검 결과를 설계에서 계산해 나란히 보여 줍니다. 비교 없이 결정만 남겨도 됩니다.</div>}
      </Card>

      <Card style={{ display: 'grid', gap: 16 }}>
        {long('결정', 'decision', '무엇으로 정했고, 왜 그 안인지. 채택하려면 꼭 필요합니다')}
        {long('결과', 'consequences', '이 결정으로 좋아지는 것, 감수할 것, 이어서 할 일')}
        {previous.length > 0 && (
          <label style={field}>
            <span>대체할 이전 결정 <span style={hint}>이 결정을 채택하면 이전 결정은 ‘대체됨’이 됩니다</span></span>
            <select className="ui-input" value={form.supersedesId ?? ''} onChange={(e) => set({ supersedesId: e.target.value || null })} data-testid="aa-decision-supersedes">
              <option value="">없음</option>
              {previous.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.title}</option>)}
            </select>
          </label>
        )}
      </Card>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
        {error && <span role="alert" style={{ flex: 1, minWidth: 200, fontSize: 13, color: 'var(--danger)' }}>{error}</span>}
        <Button disabled={saving} onClick={() => { if (!dirty || confirm('적은 내용을 저장하지 않고 닫을까요?')) onCancel(); }}>취소</Button>
        <Button variant="primary" disabled={saving} onClick={() => void save()} data-testid="aa-decision-save">{saving ? '저장 중…' : decision ? '저장' : '제안으로 저장'}</Button>
      </div>
    </div>
  );
}
