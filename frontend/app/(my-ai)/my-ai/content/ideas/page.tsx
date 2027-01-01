'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { createStudioTopic, deleteStudioTopic } from '@/lib/api';
import { useStudio } from '@/components/my-ai/content/StudioContext';
import { field, panel } from '@/components/my-ai/content/StudioFrame';
import TopicRow from '@/components/my-ai/content/TopicRow';
import { KEPT, STATUS_LABEL, countBy, keptTopics, searchTopics, type Topic, type TopicStatus } from '@/lib/my-ai/studio';

const EMPTY = { title: '', url: '', source: '', note: '', plan: '' };

export default function IdeasPage() {
  const { brand, topics, load, patchTopic } = useStudio();
  const [status, setStatus] = useState<TopicStatus | ''>('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState('');

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('s') as TopicStatus;
    if (KEPT.includes(wanted)) setStatus(wanted);
  }, []);
  function choose(next: TopicStatus | '') {
    setStatus(next);
    window.history.replaceState(null, '', next ? `?s=${next}` : window.location.pathname);
  }

  if (!brand) return null;
  const counts = countBy(topics);
  const shown = searchTopics(keptTopics(topics, status), query);

  return (
    <div>
      <div className="ui-wrap" style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <input className="ui-input ui-wide" type="search" aria-label="소재함 검색" placeholder="제목, 메모 검색" value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1, width: 'auto', minWidth: 0 }} />
        <button type="button" className="ui-btn" aria-expanded={adding} onClick={() => setAdding(!adding)}><Icon name="plus" /> 직접 넣기</button>
      </div>
      {adding && <AddTopic brandId={brand.id} onDone={async () => { setAdding(false); await load(); }} onCancel={() => setAdding(false)} />}
      <div role="group" aria-label="상태" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {(['', ...KEPT] as const).map((s) => (
          <button key={s} type="button" aria-pressed={status === s} className={`ui-btn ui-btn-sm ${status === s ? 'ui-btn-primary' : ''}`} onClick={() => choose(s)}>
            {s ? STATUS_LABEL[s] : '전체'} <span style={{ fontWeight: 400 }}>{s ? counts[s] : counts.waiting + counts.testing + counts.done}</span>
          </button>
        ))}
      </div>
      <ul style={{ ...panel, listStyle: 'none', margin: 0, padding: 0 }}>
        {shown.map((t) => (
          <TopicRow key={t.id} topic={t} below={editing === t.id
            ? <MemoForm topic={t} onClose={() => setEditing('')} onDeleted={load} />
            : (t.note || t.plan) && (
              <dl style={{ display: 'grid', gridTemplateColumns: '80px minmax(0, 1fr)', gap: '2px 8px', margin: '6px 0 0', fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {t.note && <><dt style={{ color: 'var(--text-muted)' }}>좋았던 점</dt><dd style={{ margin: 0 }}>{t.note}</dd></>}
                {t.plan && <><dt style={{ color: 'var(--text-muted)' }}>해볼 것</dt><dd style={{ margin: 0 }}>{t.plan}</dd></>}
              </dl>
            )}>
            <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" aria-expanded={editing === t.id} onClick={() => setEditing(editing === t.id ? '' : t.id)} aria-label={`메모 고치기: ${t.title}`}><Icon name="pencil" /> 메모</button>
            <select className="ui-input" aria-label={`상태: ${t.title}`} value={t.status} onChange={(e) => patchTopic(t, { status: e.target.value as TopicStatus })} style={{ width: 110 }}>
              {KEPT.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </TopicRow>
        ))}
        {shown.length === 0 && <li style={{ padding: 40, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>{query || status ? '조건에 맞는 소재가 없습니다.' : '담은 소재가 없습니다. 트렌드 발굴에서 담거나 직접 넣어 주세요.'}</li>}
      </ul>
    </div>
  );
}

function Memo({ note, plan, onChange }: { note: string; plan: string; onChange: (patch: { note?: string; plan?: string }) => void }) {
  return (
    <div className="ui-cols-2" style={{ gap: 12 }}>
      <label><span style={field}>무엇이 좋았나</span><textarea className="ui-input" rows={2} maxLength={500} value={note} onChange={(e) => onChange({ note: e.target.value })} style={area} /></label>
      <label><span style={field}>해볼 것</span><textarea className="ui-input" rows={2} maxLength={500} value={plan} onChange={(e) => onChange({ plan: e.target.value })} style={area} /></label>
    </div>
  );
}

function MemoForm({ topic, onClose, onDeleted }: { topic: Topic; onClose: () => void; onDeleted: () => Promise<void> }) {
  const { patchTopic, setNotice } = useStudio();
  const [memo, setMemo] = useState({ note: topic.note, plan: topic.plan });
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const saved = await patchTopic(topic, memo);
    setBusy(false);
    if (saved) onClose();
  }
  async function remove() {
    if (!window.confirm(`'${topic.title}' 소재를 지울까요? 되돌릴 수 없습니다.`)) return;
    setBusy(true);
    try { await deleteStudioTopic(topic.id); await onDeleted(); }
    catch (e) { setNotice(`지우지 못했습니다. ${(e as Error).message}`); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} style={{ marginTop: 12 }}>
      <Memo {...memo} onChange={(patch) => setMemo({ ...memo, ...patch })} />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button type="submit" className="ui-btn ui-btn-sm ui-btn-primary" disabled={busy}>저장</button>
        <button type="button" className="ui-btn ui-btn-sm" onClick={onClose}>취소</button>
        {topic.origin === 'manual' && <button type="button" className="ui-btn ui-btn-sm ui-btn-danger" style={{ marginLeft: 'auto' }} onClick={remove} disabled={busy}>지우기</button>}
      </div>
    </form>
  );
}

function AddTopic({ brandId, onDone, onCancel }: { brandId: string; onDone: () => Promise<void>; onCancel: () => void }) {
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof EMPTY>) => setForm({ ...form, ...patch });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await createStudioTopic({ ...form, brand_id: brandId }); await onDone(); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  }
  return (
    <form onSubmit={save} aria-label="소재 직접 넣기" style={{ ...panel, padding: 16, marginBottom: 12, display: 'grid', gap: 12 }}>
      <label><span style={field}>제목</span><input className="ui-input" required maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="ui-cols-2" style={{ gap: 12 }}>
        <label><span style={field}>주소 (없어도 됩니다)</span><input className="ui-input" type="url" maxLength={500} placeholder="https://" value={form.url} onChange={(e) => set({ url: e.target.value })} /></label>
        <label><span style={field}>어디서 봤나</span><input className="ui-input" maxLength={60} value={form.source} onChange={(e) => set({ source: e.target.value })} /></label>
      </div>
      <Memo note={form.note} plan={form.plan} onChange={set} />
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--danger)' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" className="ui-btn ui-btn-primary" disabled={busy}>{busy ? '넣는 중' : '소재함에 넣기'}</button>
        <button type="button" className="ui-btn" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}
const area: React.CSSProperties = { height: 'auto', padding: '8px 12px', resize: 'vertical' };
