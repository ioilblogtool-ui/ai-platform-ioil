'use client';

import { useId, useState } from 'react';
import { saveCareerItem, saveCareerProfile, deleteCareerItem, type CareerSection } from '@/lib/api';
import { BASIS_LABEL, KIND_LABEL, KINDS, linesOf, techsOf, type Career, type Credential, type Employment, type Project } from '@/lib/my-ai/career';
import Dialog from '../apartments/Dialog';

export type Editing =
  | { type: 'profile' }
  | { type: 'employments'; item?: Employment }
  | { type: 'projects'; item?: Project; employmentId?: string }
  | { type: 'credentials'; item?: Credential };

type Form = Record<string, string>;
interface Field { key: string; label: string; hint?: string; required?: boolean; kind?: 'month' | 'area' | 'select'; rows?: number; options?: [string, string][]; wide?: boolean }

const BASIS: Field = { key: 'basis', label: '확인 상태', kind: 'select', options: Object.entries(BASIS_LABEL) };
const TITLES = { profile: '프로필', employments: '회사', projects: '프로젝트', credentials: '학력·자격증' };

function fieldsOf(type: Editing['type'], career: Career): Field[] {
  if (type === 'profile') return [
    { key: 'headline', label: '한 줄 소개', wide: true, hint: '내보내는 글의 맨 위에 들어갑니다.' },
    { key: 'goal', label: '커리어 목표', kind: 'area', rows: 4, wide: true, hint: '나만 봅니다. 내보내는 글에는 넣지 않습니다.' },
  ];
  if (type === 'employments') return [
    { key: 'company', label: '회사', required: true, wide: true },
    { key: 'start_month', label: '입사 월', kind: 'month', required: true }, { key: 'end_month', label: '퇴사 월', kind: 'month', hint: '재직 중이면 비워 두세요.' },
    { key: 'department', label: '부서' }, { key: 'position', label: '직급' },
    { key: 'job', label: '직무' }, BASIS,
    { key: 'summary', label: '맡은 일 요약', kind: 'area', rows: 3, wide: true },
  ];
  if (type === 'projects') return [
    { key: 'name', label: '프로젝트 이름', required: true, wide: true },
    { key: 'public_name', label: '공개용 이름', wide: true, hint: '고객사 이름을 밖에 보이지 않으려면 적으세요. 내보낼 때 이 이름을 씁니다.' },
    { key: 'employment_id', label: '회사', kind: 'select', required: true, options: career.employments.map((e) => [e.id, e.company]) }, { key: 'role', label: '내 역할' },
    { key: 'start_month', label: '시작 월', kind: 'month', required: true }, { key: 'end_month', label: '종료 월', kind: 'month', hint: '진행 중이면 비워 두세요.' },
    { key: 'overview', label: '개요', kind: 'area', rows: 2, wide: true },
    { key: 'duties', label: '한 일', kind: 'area', rows: 5, wide: true, hint: '한 줄에 하나씩' },
    { key: 'outcomes', label: '성과', kind: 'area', rows: 4, wide: true, hint: '한 줄에 하나씩. 전과 후의 숫자를 함께 적으면 좋습니다.' },
    { key: 'techs', label: '기술', hint: '쉼표로 나눕니다.' }, BASIS,
  ];
  return [
    { key: 'kind', label: '종류', kind: 'select', required: true, options: KINDS.map((k) => [k, KIND_LABEL[k]]) }, { key: 'issuer', label: '기관' },
    { key: 'name', label: '이름', required: true, wide: true },
    { key: 'start_month', label: '시작 월', kind: 'month' }, { key: 'end_month', label: '취득·졸업 월', kind: 'month' },
    { key: 'note', label: '메모', wide: true, hint: '나만 봅니다. 내보내는 글에는 넣지 않습니다.' },
  ];
}

function toForm(editing: Editing, career: Career, fields: Field[]): Form {
  const defaults: Form = { basis: 'self', kind: 'certificate', employment_id: 'employmentId' in editing ? editing.employmentId ?? '' : '' };
  const source = (editing.type === 'profile' ? career.profile : editing.item ?? {}) as Record<string, unknown>;
  return Object.fromEntries(fields.map(({ key }) => {
    const v = source[key];
    return [key, Array.isArray(v) ? v.join(key === 'techs' ? ', ' : '\n') : (v as string) || defaults[key] || ''];
  }));
}
function toBody(form: Form) {
  const convert: Record<string, (v: string) => unknown> = { duties: linesOf, outcomes: linesOf, techs: techsOf, start_month: (v) => v || null, end_month: (v) => v || null };
  return Object.fromEntries(Object.entries(form).map(([k, v]) => [k, convert[k] ? convert[k](v) : v]));
}

export default function EditDialog({ editing, career, onClose, onSaved }: { editing: Editing; career: Career; onClose: () => void; onSaved: () => void }) {
  const fields = fieldsOf(editing.type, career);
  const [first] = useState(() => toForm(editing, career, fields));
  const [form, setForm] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hintId = useId();
  const id = 'item' in editing ? editing.item?.id ?? null : null;
  const missing = fields.filter((f) => f.required && !form[f.key].trim());

  function close() {
    const changed = fields.some((f) => form[f.key] !== first[f.key]);
    if (!busy && (!changed || confirm('저장하지 않은 내용이 있습니다. 닫을까요?'))) onClose();
  }
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); onSaved(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  const save = () => run(() => (editing.type === 'profile' ? saveCareerProfile({ headline: form.headline, goal: form.goal }) : saveCareerItem(editing.type, id, toBody(form))));
  function remove() {
    if (!id || editing.type === 'profile') return;
    const count = editing.type === 'employments' ? career.projects.filter((p) => p.employment_id === id).length : 0;
    if (confirm(count ? `이 회사와 프로젝트 ${count}개를 함께 지웁니다. 되돌릴 수 없습니다. 지울까요?` : '지우면 되돌릴 수 없습니다. 지울까요?')) run(() => deleteCareerItem(editing.type as CareerSection, id));
  }

  return (
    <Dialog title={`${TITLES[editing.type]}${editing.type === 'profile' || id ? ' 고치기' : ' 추가'}`} width={640} onClose={close} footer={<>
      {id && <button type="button" className="ui-btn ui-btn-danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={remove}>지우기</button>}
      <button type="button" className="ui-btn" disabled={busy} onClick={close}>취소</button>
      <button type="button" className="ui-btn ui-btn-primary" disabled={busy || missing.length > 0} aria-busy={busy} onClick={save}>{busy ? '저장 중' : '저장'}</button>
    </>}>
      <div className="ui-cols-2" style={{ gap: 12 }}>
        {fields.map((f) => {
          const props = {
            className: 'ui-input', value: form[f.key], required: f.required, 'aria-describedby': f.hint ? `${hintId}-${f.key}` : undefined,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((old) => ({ ...old, [f.key]: e.target.value })),
          };
          return (
            <div key={f.key} style={f.wide ? { gridColumn: '1 / -1' } : undefined}>
              <label>
                <span style={{ display: 'block', marginBottom: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-secondary)' }}>{f.label}{f.required && ' (필수)'}</span>
                {f.kind === 'area' ? <textarea {...props} rows={f.rows} style={{ height: 'auto', padding: '8px 12px', lineHeight: '20px', resize: 'vertical' }} />
                  : f.kind === 'select' ? <select {...props}>{!form[f.key] && <option value="">고르기</option>}{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    : <input {...props} type={f.kind === 'month' ? 'month' : 'text'} placeholder={f.kind === 'month' ? '2026-01' : undefined} />}
              </label>
              {f.hint && <div id={`${hintId}-${f.key}`} style={{ marginTop: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{f.hint}</div>}
            </div>
          );
        })}
      </div>
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
    </Dialog>
  );
}
