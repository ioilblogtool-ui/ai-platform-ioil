'use client';

import { useId, useState } from 'react';
import { draftCareerLog, saveCareerLog, type ModuleRecord } from '@/lib/api';
import { localDateString } from '@/lib/date';
import { LOG_TYPES, fillForm, takeAnswers, toBody, toForm, type LogForm } from '@/lib/my-ai/career-log';
import type { Decision, Project } from '@/lib/my-ai/career';
import { AREAS } from '@/lib/my-ai/career-skills';
import Dialog from '../apartments/Dialog';
import { DECISION_PARTS } from './EditDialog';
import ItemsEditor from './ItemsEditor';

const label = { display: 'block', marginBottom: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-secondary)' } as const;
const hint = { marginTop: 4, fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' } as const;
const area = { height: 'auto', padding: '8px 12px', lineHeight: '20px', resize: 'vertical' } as const;
const wide = { gridColumn: '1 / -1' } as const;

/** 업무 기록 적기: 글 → (AI로 정리) → 확인하고 고치기 → 저장 */
export default function LogDialog({ record, projects, onClose, onSaved }: { record: ModuleRecord | null; projects: Project[]; onClose: () => void; onSaved: (saved: ModuleRecord) => void }) {
  const id = useId();
  const [first] = useState(() => toForm(record, localDateString()));
  const [form, setForm] = useState(first);
  const [filled, setFilled] = useState<LogForm | null>(null);   // AI가 채운 그대로의 값
  const [guessed, setGuessed] = useState('');                    // AI가 고른 프로젝트
  const [unsupported, setUnsupported] = useState<string[]>([]);
  const [busy, setBusy] = useState<'draft' | 'save' | null>(null);
  const [error, setError] = useState('');

  type TextKey = Exclude<keyof LogForm, 'questions' | 'areas' | 'decisions'>;
  const bind = (key: TextKey) => ({
    className: 'ui-input', value: form[key], disabled: !!busy,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((old) => ({ ...old, [key]: e.target.value })),
  });
  const setQuestions = (change: (q: LogForm['questions']) => LogForm['questions']) => setForm((old) => ({ ...old, questions: change(old.questions) }));
  const answered = form.questions.some((q) => q.answer.trim());
  const canSave = !!(form.title.trim() || form.detail.trim());

  async function draft() {
    const AI_KEYS = ['title', 'role', 'sentence', 'outcomes', 'skills', 'techs'] as const;
    const base = filled ?? first;
    const changed = AI_KEYS.some((k) => form[k] !== base[k] && form[k].trim()) || JSON.stringify([form.areas, form.decisions]) !== JSON.stringify([base.areas, base.decisions]);
    if (changed && !confirm('고친 칸을 새로 정리한 내용으로 바꿉니다. 계속할까요?')) return;
    const next = takeAnswers(form);
    const chosen = next.project_id === guessed ? '' : next.project_id;   // 앞서 AI가 고른 프로젝트는 다시 고르게 한다
    setBusy('draft'); setError(''); setForm(next);
    try {
      const { data } = await draftCareerLog(next.detail, next.recorded_at);
      const done = fillForm({ ...next, project_id: chosen }, data);
      setForm(done); setFilled(done); setUnsupported(data.unsupported); setGuessed(chosen ? '' : done.project_id);
    } catch (e) { setError((e as Error).message); }
    setBusy(null);
  }
  async function save() {
    setBusy('save'); setError('');
    try { onSaved((await saveCareerLog(record?.id ?? null, toBody(form))).data); } catch (e) { setError((e as Error).message); setBusy(null); }
  }
  function close() {
    if (busy !== 'save' && (JSON.stringify(form) === JSON.stringify(first) || confirm('저장하지 않은 내용이 있습니다. 닫을까요?'))) onClose();
  }

  return (
    <Dialog title={record ? '업무 기록 고치기' : '업무 기록'} width={680} onClose={close} footer={<>
      <button type="button" className="ui-btn" disabled={busy === 'save'} onClick={close}>취소</button>
      <button type="button" className="ui-btn ui-btn-primary" disabled={!!busy || !canSave} onClick={save}>{busy === 'save' ? '저장 중' : '저장'}</button>
    </>}>
      <div>
        <label><span style={label}>한 일</span>
          <textarea {...bind('detail')} rows={5} maxLength={2000} style={area} aria-describedby={`${id}-detail`} placeholder="무엇을 검토하고, 어떻게 정했고, 무엇이 달라졌는지 1~3줄로 적어 보세요." />
        </label>
        <div id={`${id}-detail`} style={hint}>회사·고객사 이름은 업종으로 바꿔 적어 주세요. 정리를 누르면 이 글과, 이 무렵 프로젝트의 공개용 이름·역할·기술을 AI로 보냅니다. 공개용이 아닌 프로젝트 이름, 회사 이름, 연봉은 보내지 않습니다.</div>
        <button type="button" className="ui-btn" style={{ marginTop: 8 }} disabled={!!busy || !form.detail.trim()} aria-busy={busy === 'draft'} onClick={draft}>
          {busy === 'draft' ? '정리 중' : answered ? '답을 넣어 다시 정리' : filled ? '다시 정리' : 'AI로 정리'}
        </button>
      </div>

      {form.questions.length > 0 && (
        <section aria-label="확인할 것" style={{ padding: 12, borderRadius: 8, background: 'var(--surface-raised)' }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>확인할 것</div>
          <div style={{ ...hint, marginTop: 0 }}>아는 것만 답하세요. 답은 위의 글에 붙습니다. 남은 질문은 기록에 함께 저장됩니다.</div>
          {form.questions.map((q, i) => (
            <div key={q.text} style={{ marginTop: 8 }}>
              <label htmlFor={`${id}-q${i}`} style={{ ...label, color: 'var(--text)' }}>{q.text}</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input id={`${id}-q${i}`} className="ui-input" value={q.answer} disabled={!!busy} maxLength={300} onChange={(e) => setQuestions((old) => old.map((x, n) => (n === i ? { ...x, answer: e.target.value } : x)))} />
                <button type="button" className="ui-btn" style={{ flexShrink: 0 }} disabled={!!busy} aria-label={`빼기: ${q.text}`} onClick={() => setQuestions((old) => old.filter((_, n) => n !== i))}>빼기</button>
              </div>
            </div>
          ))}
        </section>
      )}
      {unsupported.length > 0 && <div role="status" style={{ fontSize: 13, lineHeight: '20px', color: 'var(--warning)' }}>적은 글에 없는 숫자가 들어 있습니다: {unsupported.join(', ')}. 맞는지 확인하고 저장하세요.</div>}

      <div className="ui-cols-2" style={{ gap: 12 }}>
        <label style={wide}><span style={label}>제목</span><input {...bind('title')} maxLength={200} placeholder="비우면 글의 첫 줄을 씁니다" /></label>
        <label><span style={label}>유형</span><select {...bind('type')}>{LOG_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label><span style={label}>날짜</span><input {...bind('recorded_at')} type="date" /></label>
        <label><span style={label}>프로젝트</span>
          <select {...bind('project_id')}><option value="">연결 안 함</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          {!!guessed && form.project_id === guessed && <span role="note" style={{ display: 'block', ...hint, color: 'var(--warning)' }}>AI가 고른 프로젝트입니다. 맞는지 확인하세요.</span>}
        </label>
        <label><span style={label}>내 역할</span><input {...bind('role')} maxLength={200} /></label>
        <label style={wide}><span style={label}>성과 (한 줄에 하나씩)</span><textarea {...bind('outcomes')} rows={3} style={area} /></label>
        <label><span style={label}>역량 (쉼표로 나눔)</span><input {...bind('skills')} /></label>
        <label><span style={label}>기술 (쉼표로 나눔)</span><input {...bind('techs')} /></label>
        <fieldset style={{ ...wide, margin: 0, padding: 0, border: 0, minWidth: 0 }}>
          <legend style={label}>아키텍처 역량</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
            {AREAS.map(([key, name]) => (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 28, fontSize: 13 }}>
                <input type="checkbox" disabled={!!busy} checked={form.areas.includes(key)} onChange={(e) => setForm((old) => ({ ...old, areas: e.target.checked ? [...old.areas, key] : old.areas.filter((a) => a !== key) }))} />{name}
              </label>
            ))}
          </div>
        </fieldset>
        <label style={wide}><span style={label}>경력기술서 문장</span><textarea {...bind('sentence')} rows={2} maxLength={500} style={area} /></label>
        <label><span style={label}>연봉 (원, 선택)</span><input {...bind('salary')} type="number" min={0} /></label>
      </div>
      {(form.decisions.length > 0 || form.type === '아키텍처 결정') && (
        <section aria-label="의사결정">
          <div style={{ ...hint, margin: '0 0 8px' }}>무엇을 놓고 왜 골랐는지입니다. 저장한 뒤 [이력에 넣기]로 프로젝트에 더할 수 있습니다.</div>
          <ItemsEditor label="의사결정" parts={DECISION_PARTS} items={form.decisions as unknown as Record<string, string>[]} onChange={(items) => setForm((old) => ({ ...old, decisions: items as unknown as Decision[] }))} />
        </section>
      )}
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
    </Dialog>
  );
}
