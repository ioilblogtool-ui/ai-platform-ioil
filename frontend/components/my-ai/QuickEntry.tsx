'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { localDateString } from '@/lib/date';
import { parseQuickEntry, createBudgetRecord, createModuleRecord, createParentingRecord } from '@/lib/api';
import {
  ENTRY_KEYS, ENTRY_MODULES, draftProblem, draftRequest, moveDraft, suggestionsFor, textDraft, toDraft,
  type EntryDraft, type EntryModule, type EntryNames,
} from '@/lib/my-ai/quick-entry';

const MAX_TEXT = 1000;
const NO_NAMES: EntryNames = { categories: { expense: [], income: [] }, subjects: [], children: [] };
const messageOf = (e: unknown) => (e instanceof Error ? e.message : '알 수 없는 오류');

async function saveDraft(draft: EntryDraft) {
  const { api, body } = draftRequest(draft);
  if (api === 'budget') return createBudgetRecord(body as Parameters<typeof createBudgetRecord>[0]);
  if (api === 'parenting') return createParentingRecord(body as Parameters<typeof createParentingRecord>[0]);
  return createModuleRecord(body as Parameters<typeof createModuleRecord>[0]);
}

/** 한 칸에 적은 글을 AI가 모듈별 기록으로 나누고, 확인하고 고친 것만 저장한다 */
export default function QuickEntry({ activeModules, onSaved }: { activeModules: string[]; onSaved: () => void }) {
  const modules = ENTRY_KEYS.filter((k) => activeModules.includes(k));
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<EntryDraft[]>([]);
  const [skipped, setSkipped] = useState<{ text: string; reason: string }[]>([]);
  const [names, setNames] = useState<EntryNames>(NO_NAMES);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'parse' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState<EntryModule[]>([]);
  const nextId = useRef(0);
  const newId = () => `d${nextId.current++}`;

  if (!modules.length) return null;

  async function parse() {
    if (busy || !text.trim()) return;
    if (drafts.length && !confirm('아직 저장하지 않은 기록이 있습니다. 버리고 다시 나눌까요?')) return;
    setBusy('parse'); setError(''); setNotice(''); setSaved([]);
    try {
      const { data } = await parseQuickEntry(text.trim());
      setDrafts(data.entries.map((e) => toDraft(e, newId())));
      setSkipped(data.skipped);
      setNames(data);
      setProblems({});
      if (!data.entries.length) setNotice('기록으로 나눌 내용을 찾지 못했습니다.');
      else if (data.more) setNotice(`한 번에 ${data.entries.length}건까지 나눕니다. ${data.more}건은 빠졌으니 따로 적어 주세요.`);
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(null); }
  }

  const clearProblem = (id: string) => setProblems((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)));

  function change(id: string, next: (d: EntryDraft) => EntryDraft) {
    setDrafts((list) => list.map((d) => (d.id === id ? next(d) : d)));
    clearProblem(id);
  }

  function remove(id: string) {
    setDrafts((list) => list.filter((d) => d.id !== id));
    clearProblem(id);
  }

  async function save() {
    if (busy) return;
    const found = Object.fromEntries(drafts.map((d) => [d.id, draftProblem(d)] as const).filter((p): p is [string, string] => p[1] !== null));
    setProblems(found);
    if (Object.keys(found).length) return;
    setBusy('save'); setError(''); setNotice('');
    // 하나씩 저장하고, 저장한 줄은 바로 뺀다. 도중에 실패해도 다시 누를 때 두 번 저장되지 않는다
    const done: EntryModule[] = [];
    const failed: Record<string, string> = {};
    for (const draft of drafts) {
      try {
        await saveDraft(draft);
        done.push(draft.module);
        setDrafts((list) => list.filter((d) => d.id !== draft.id));
      } catch (e) { failed[draft.id] = `저장하지 못했습니다. ${messageOf(e)}`; }
    }
    setProblems(failed);
    if (done.length) {
      setText('');   // 저장한 글을 다시 나눠 두 번 넣지 않게 비운다
      setSaved([...new Set(done)]);
      setNotice(`${done.length}건을 저장했습니다.`);
      onSaved();
    }
    setBusy(null);
  }

  const problemCount = Object.keys(problems).length;

  return (
    <section aria-label="통합 입력" style={{ marginBottom: 24, padding: 20, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 }}>
      <label htmlFor="quick-entry" style={{ display: 'block', marginBottom: 8, fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>무엇을 기록할까요?</label>
      <textarea
        id="quick-entry" className="ui-input" rows={2} maxLength={MAX_TEXT} value={text} disabled={busy !== null}
        placeholder="예: 점심 12,000원, 어제 CKA 공부 40분, 저녁에 30분 걷기"
        style={{ height: 'auto', minHeight: 64, padding: '10px 12px', resize: 'vertical' }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void parse(); } }}
      />
      <div className="ui-wrap" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8 }}>
        <span className="ui-wide" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>
          {modules.map((m) => ENTRY_MODULES[m].label).join('·')} 기록으로 나눕니다. 적은 글은 AI(Claude)로 보내며, 확인하기 전에는 저장하지 않습니다.
        </span>
        <button type="button" className={`ui-btn ${drafts.length ? '' : 'ui-btn-primary'}`} onClick={parse} disabled={busy !== null || !text.trim()} aria-busy={busy === 'parse'}>
          {busy === 'parse' ? '나누는 중' : drafts.length ? '다시 나누기' : '기록 나누기'}
        </button>
      </div>

      {error && <div role="alert" style={{ marginTop: 12, fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
      <div role="status" style={{ marginTop: notice ? 12 : 0, fontSize: 13, color: 'var(--text-secondary)' }}>
        {notice}
        {saved.map((m) => <Link key={m} href={ENTRY_MODULES[m].path} className="ui-link" style={{ marginLeft: 8 }}>{ENTRY_MODULES[m].label} 보기</Link>)}
      </div>

      {drafts.length > 0 && (
        <div style={{ marginTop: 16, borderTop: '1px solid var(--border)' }}>
          {drafts.map((d, i) => (
            <DraftRow
              key={d.id} index={i + 1} draft={d} modules={modules} names={names} problem={problems[d.id]} disabled={busy !== null}
              onChange={(next) => change(d.id, next)} onRemove={() => remove(d.id)}
            />
          ))}
          <div className="ui-wrap" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 12, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
            {problemCount > 0 && <span role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>확인할 줄이 {problemCount}개 있습니다.</span>}
            <button type="button" className="ui-btn ui-btn-primary" onClick={save} disabled={busy !== null} aria-busy={busy === 'save'}>
              <Icon name="check" /> {busy === 'save' ? '저장하는 중' : `${drafts.length}건 저장`}
            </button>
          </div>
        </div>
      )}

      {skipped.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 13, lineHeight: '20px', fontWeight: 600 }}>기록으로 나누지 않은 글</div>
          {skipped.map((s, i) => (
            <div key={`${i}-${s.text}`} className="ui-wrap" style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8, fontSize: 13, lineHeight: '20px' }}>
              <span className="ui-wide" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{s.text}{s.reason && <span style={{ color: 'var(--text-muted)' }}> · {s.reason}</span>}</span>
              <button type="button" className="ui-btn ui-btn-sm" disabled={busy !== null} onClick={() => {
                setDrafts((list) => [...list, textDraft(modules[0], s.text, localDateString(), newId(), names.children)]);
                setSkipped((list) => list.filter((x) => x !== s));
              }}>직접 넣기</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DraftRow({ index, draft, modules, names, problem, disabled, onChange, onRemove }: {
  index: number; draft: EntryDraft; modules: EntryModule[]; names: EntryNames; problem?: string; disabled: boolean;
  onChange: (next: (d: EntryDraft) => EntryDraft) => void; onRemove: () => void;
}) {
  const set = (key: string, value: string) => onChange((d) => ({ ...d, values: { ...d.values, [key]: value } }));
  return (
    <fieldset disabled={disabled} style={{ margin: 0, padding: '16px 0', border: 0, borderTop: index > 1 ? '1px solid var(--border)' : 0, minWidth: 0 }}>
      <legend style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>기록 {index}</legend>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{draft.source ? `“${draft.source}”` : '적은 글에서 같은 문장을 찾지 못했습니다. 내용을 확인하세요.'}</span>
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm" aria-label={`기록 ${index} 빼기`} title="빼기" onClick={onRemove}><Icon name="x" /></button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))', gap: 8 }}>
        <Field label="종류">
          <select className="ui-input" value={draft.module} onChange={(e) => { const m = e.target.value as EntryModule; onChange((d) => moveDraft(d, m, names.children)); }}>
            {modules.map((m) => <option key={m} value={m}>{ENTRY_MODULES[m].label}</option>)}
          </select>
        </Field>
        <Field label="날짜">
          <input className="ui-input" type="date" value={draft.date} onChange={(e) => { const date = e.target.value; onChange((d) => ({ ...d, date })); }} />
        </Field>
        {ENTRY_MODULES[draft.module].fields.map((f) => {
          const list = suggestionsFor(draft, f.key, names);
          const listId = list.length ? `quick-${draft.id}-${f.key}` : undefined;
          return (
            <Field key={`${draft.module}-${f.key}`} label={f.label} wide={f.wide}>
              {f.kind === 'select' ? (
                <select className="ui-input" value={draft.values[f.key]} onChange={(e) => set(f.key, e.target.value)}>
                  {f.options?.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              ) : (
                <input className="ui-input" type={f.kind} min={f.kind === 'number' ? 0 : undefined} step={f.kind === 'number' ? 'any' : undefined} list={listId} value={draft.values[f.key]} onChange={(e) => set(f.key, e.target.value)} />
              )}
              {listId && <datalist id={listId}>{list.map((n) => <option key={n} value={n} />)}</datalist>}
            </Field>
          );
        })}
      </div>
      {problem && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--danger)' }}>{problem}</div>}
    </fieldset>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block', minWidth: 0, gridColumn: wide ? 'span 2' : undefined }}>
      <span style={{ display: 'block', marginBottom: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{label}</span>
      {children}
    </label>
  );
}
