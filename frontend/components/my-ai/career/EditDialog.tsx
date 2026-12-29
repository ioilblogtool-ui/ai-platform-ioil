'use client';

import { useId, useState } from 'react';
import { saveCareerItem, saveCareerProfile, saveCareerSkill, deleteCareerItem, type CareerSection } from '@/lib/api';
import { BASIS_LABEL, GOAL_LABEL, KIND_LABEL, KINDS, linesOf, techsOf, type Career, type Credential, type Employment, type Goal, type Project } from '@/lib/my-ai/career';
import { AREAS, LEVELS, areaName } from '@/lib/my-ai/career-skills';
import Dialog from '../apartments/Dialog';
import ItemsEditor, { type Item, type Part } from './ItemsEditor';

/** 프로젝트는 구역마다 따로 고친다 */
export type ProjectPart = 'decisions' | 'problems' | 'review' | 'interview';
export type Editing =
  | { type: 'profile' }
  | { type: 'employments'; item?: Employment }
  | { type: 'projects'; item?: Project; employmentId?: string }
  | { type: 'projects'; item: Project; part: ProjectPart }
  | { type: 'goals'; item?: Goal; values?: Partial<Goal> }   // values: 새 목표에 미리 채울 값
  | { type: 'skills'; area: string; values: { level: string; target: string; note: string } }
  | { type: 'credentials'; item?: Credential };

type Value = string | Item[];
type Form = Record<string, Value>;
interface Field { key: string; label: string; hint?: string; required?: boolean; kind?: 'month' | 'number' | 'area' | 'select' | 'items'; list?: string[]; rows?: number; options?: [string, string][] | ((form: Form) => [string, string][]); parts?: Part[]; wide?: boolean }

const BASIS: Field = { key: 'basis', label: '확인 상태', kind: 'select', options: Object.entries(BASIS_LABEL) };
const TITLES = { profile: '프로필', employments: '회사', projects: '프로젝트', credentials: '학력·자격증', goals: '목표', skills: '역량' };
const PART_TITLES: Record<ProjectPart, string> = { decisions: '기술적 의사결정', problems: '문제 해결', review: '근거와 회고', interview: '면접 준비' };
const CARE = '회사 기밀, 내부 주소, 고객 정보는 적지 않습니다.';

const LEVEL_OPTIONS: [string, string][] = [['', '정하지 않음'], ...LEVELS.map((name, i) => [String(i + 1), `L${i + 1} ${name}`] as [string, string])];

export const DECISION_PARTS: Part[] = [
  { key: 'title', label: '정한 것' }, { key: 'options', label: '검토한 대안', rows: 2 }, { key: 'choice', label: '선택' }, { key: 'reason', label: '이유', rows: 3 }, { key: 'result', label: '결과', rows: 2 },
];
const PART_FIELDS: Record<ProjectPart, Field[]> = {
  decisions: [{ key: 'decisions', label: '의사결정', kind: 'items', wide: true, hint: `내보내는 글에 들어갑니다. ${CARE}`, parts: DECISION_PARTS }],
  problems: [{ key: 'problems', label: '문제', kind: 'items', wide: true, hint: `내보내는 글에 들어갑니다. ${CARE}`, parts: [
    { key: 'title', label: '문제' }, { key: 'action', label: '내가 한 조치', rows: 3 }, { key: 'result', label: '결과', rows: 2 },
  ] }],
  review: [
    { key: 'evidence', label: '근거', kind: 'area', rows: 4, wide: true, hint: `산출물 이름이나 수치를 확인한 방법을 한 줄에 하나씩. 나만 봅니다. ${CARE}` },
    { key: 'retro', label: '회고', kind: 'area', rows: 5, wide: true, hint: '배운 점과 다음에 바꿀 점. 나만 봅니다.' },
  ],
  interview: [{ key: 'interview', label: '질문', kind: 'items', wide: true, hint: '나만 봅니다. 상황 → 과제 → 행동 → 결과 순서로 적으면 답하기 쉽습니다.', parts: [
    { key: 'question', label: '예상 질문' }, { key: 'answer', label: '답변', rows: 5 },
  ] }],
};

function fieldsOf(editing: Editing, career: Career): Field[] {
  const { type } = editing;
  if ('part' in editing) return PART_FIELDS[editing.part];
  if (type === 'skills') return [
    { key: 'level', label: '지금 수준', kind: 'select', options: LEVEL_OPTIONS }, { key: 'target', label: '목표 수준', kind: 'select', options: LEVEL_OPTIONS },
    { key: 'note', label: '이렇게 정한 이유', kind: 'area', rows: 4, wide: true, hint: `어떤 경험을 보고 정했는지 적어 두면 다음에 견주기 쉽습니다. 나만 봅니다. ${CARE}` },
  ];
  if (type === 'goals') return [
    { key: 'title', label: '목표', required: true, wide: true },
    { key: 'due_month', label: '기한', kind: 'month', hint: '1분기까지면 3월을 고르세요. 비워 두면 중장기 목표입니다.' }, { key: 'status', label: '상태', kind: 'select', options: Object.entries(GOAL_LABEL) },
    { key: 'subject', label: '학습 과목', list: career.study.map((s) => s.subject), hint: '학습 기록의 과목 이름과 같게 적으면 공부한 시간을 모아 보여 드립니다.' },
    { key: 'study_hours', label: '목표 공부 시간', kind: 'number', hint: '적으면 몇 %까지 공부했는지 보입니다.' },
    { key: 'area', label: '키울 역량', kind: 'select', wide: true, options: [['', '고르지 않음'], ...AREAS.map(([key, name]) => [key, name] as [string, string])] },
    { key: 'note', label: '메모', kind: 'area', rows: 2, wide: true },
  ];
  if (type === 'profile') return [
    { key: 'headline', label: '한 줄 소개', wide: true, hint: '내보내는 글의 맨 위에 들어갑니다.' },
    { key: 'stages', label: '커리어 경로', kind: 'area', rows: 3, wide: true, hint: '한 줄에 한 단계씩, 지나온 것부터 적습니다.' },
    { key: 'stage', label: '지금 단계', kind: 'select', wide: true, options: (form) => linesOf(form.stages as string).map((s) => [s, s]) },
    { key: 'goal', label: '커리어 방향', kind: 'area', rows: 4, wide: true, hint: '나만 봅니다. 내보내는 글에는 넣지 않습니다.' },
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
    { key: 'category', label: '사업 유형', hint: '예: 구축, 고도화, 운영, 제안' }, { key: 'scope', label: '담당 범위와 기여도' },
    { key: 'overview', label: '개요', kind: 'area', rows: 2, wide: true },
    { key: 'duties', label: '한 일', kind: 'area', rows: 5, wide: true, hint: '한 줄에 하나씩' },
    { key: 'outcomes', label: '성과', kind: 'area', rows: 4, wide: true, hint: '한 줄에 하나씩. 전과 후의 숫자를 함께 적으면 좋습니다.' },
    { key: 'techs', label: '기술', hint: '쉼표로 나눕니다.' }, { key: 'own_techs', label: '직접 설계한 기술', hint: '쓰기만 한 것은 빼고 적습니다.' }, BASIS,
  ];
  return [
    { key: 'kind', label: '종류', kind: 'select', required: true, options: KINDS.map((k) => [k, KIND_LABEL[k]]) }, { key: 'issuer', label: '기관' },
    { key: 'name', label: '이름', required: true, wide: true },
    { key: 'start_month', label: '시작 월', kind: 'month' }, { key: 'end_month', label: '취득·졸업 월', kind: 'month' },
    { key: 'note', label: '메모', wide: true, hint: '나만 봅니다. 내보내는 글에는 넣지 않습니다.' },
  ];
}

function toForm(editing: Editing, career: Career, fields: Field[]): Form {
  const defaults: Form = { basis: 'self', kind: 'certificate', status: 'planned', employment_id: 'employmentId' in editing ? editing.employmentId ?? '' : '' };
  const source = (editing.type === 'profile' ? career.profile : editing.type === 'skills' ? editing.values : editing.item ?? ('values' in editing ? editing.values : null) ?? {}) as Record<string, unknown>;
  return Object.fromEntries(fields.map(({ key, kind }) => {
    const v = source[key];
    if (kind === 'items') return [key, (v as Item[]) ?? []];
    return [key, Array.isArray(v) ? v.join(key === 'techs' || key === 'own_techs' ? ', ' : '\n') : v ? String(v) : defaults[key] || ''];
  }));
}
const numberOf = (v: string) => (v ? Number(v) : null);
function toBody(form: Form) {
  const convert: Record<string, (v: string) => unknown> = { duties: linesOf, outcomes: linesOf, techs: techsOf, own_techs: techsOf, evidence: linesOf, stages: linesOf, start_month: (v) => v || null, end_month: (v) => v || null, due_month: (v) => v || null, study_hours: numberOf, level: numberOf, target: numberOf };
  const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof v === 'string' && convert[k] ? convert[k](v) : v]));
  // 경로에서 지운 단계는 지금 단계로 남기지 않는다
  if (Array.isArray(body.stages) && !body.stages.includes(body.stage)) body.stage = '';
  return body;
}

export default function EditDialog({ editing, career, onClose, onSaved }: { editing: Editing; career: Career; onClose: () => void; onSaved: () => void }) {
  const fields = fieldsOf(editing, career);
  const [first] = useState(() => toForm(editing, career, fields));
  const [form, setForm] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hintId = useId();
  const id = 'item' in editing ? editing.item?.id ?? null : null;
  const missing = fields.filter((f) => f.required && !(form[f.key] as string).trim());

  function close() {
    const changed = JSON.stringify(form) !== JSON.stringify(first);
    if (!busy && (!changed || confirm('저장하지 않은 내용이 있습니다. 닫을까요?'))) onClose();
  }
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); onSaved(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  const save = () => run(() => {
    if (editing.type === 'profile') return saveCareerProfile(toBody(form));
    return editing.type === 'skills' ? saveCareerSkill(editing.area, toBody(form)) : saveCareerItem(editing.type, id, toBody(form));
  });
  function remove() {
    if (!id || editing.type === 'profile' || editing.type === 'skills') return;
    const count = editing.type === 'employments' ? career.projects.filter((p) => p.employment_id === id).length : 0;
    if (confirm(count ? `이 회사와 프로젝트 ${count}개를 함께 지웁니다. 되돌릴 수 없습니다. 지울까요?` : '지우면 되돌릴 수 없습니다. 지울까요?')) run(() => deleteCareerItem(editing.type as CareerSection, id));
  }

  return (
    <Dialog title={'part' in editing ? PART_TITLES[editing.part] : editing.type === 'skills' ? areaName(editing.area) : `${TITLES[editing.type]}${editing.type === 'profile' || id ? ' 고치기' : ' 추가'}`} width={640} onClose={close} footer={<>
      {id && !('part' in editing) && <button type="button" className="ui-btn ui-btn-danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={remove}>지우기</button>}
      <button type="button" className="ui-btn" disabled={busy} onClick={close}>취소</button>
      <button type="button" className="ui-btn ui-btn-primary" disabled={busy || missing.length > 0} aria-busy={busy} onClick={save}>{busy ? '저장 중' : '저장'}</button>
    </>}>
      <div className="ui-cols-2" style={{ gap: 12 }}>
        {fields.map((f) => {
          const options = typeof f.options === 'function' ? f.options(form) : f.options;
          if (f.kind === 'items') return (
            <div key={f.key} style={{ gridColumn: '1 / -1' }}>
              <div style={{ marginBottom: 8, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{f.hint}</div>
              <ItemsEditor label={f.label} parts={f.parts!} items={form[f.key] as Item[]} onChange={(items) => setForm((old) => ({ ...old, [f.key]: items }))} />
            </div>
          );
          const props = {
            className: 'ui-input', value: form[f.key] as string, required: f.required, 'aria-describedby': f.hint ? `${hintId}-${f.key}` : undefined,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((old) => ({ ...old, [f.key]: e.target.value })),
          };
          return (
            <div key={f.key} style={f.wide ? { gridColumn: '1 / -1' } : undefined}>
              <label>
                <span style={{ display: 'block', marginBottom: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-secondary)' }}>{f.label}{f.required && ' (필수)'}</span>
                {f.kind === 'area' ? <textarea {...props} rows={f.rows} style={{ height: 'auto', padding: '8px 12px', lineHeight: '20px', resize: 'vertical' }} />
                  : f.kind === 'select' ? <select {...props}>{!form[f.key] && !options!.some(([v]) => !v) && <option value="">고르기</option>}{options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    : <input {...props} type={f.kind === 'month' || f.kind === 'number' ? f.kind : 'text'} min={f.kind === 'number' ? 1 : undefined} list={f.list?.length ? `${hintId}-${f.key}-list` : undefined} placeholder={f.kind === 'month' ? '2026-01' : undefined} />}
              </label>
              {!!f.list?.length && <datalist id={`${hintId}-${f.key}-list`}>{f.list.map((v) => <option key={v} value={v} />)}</datalist>}
              {f.hint && <div id={`${hintId}-${f.key}`} style={{ marginTop: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{f.hint}</div>}
            </div>
          );
        })}
      </div>
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
    </Dialog>
  );
}
