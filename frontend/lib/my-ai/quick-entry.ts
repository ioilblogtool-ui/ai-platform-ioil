// 통합 입력의 확인 화면 규칙: 나눈 결과를 고칠 수 있는 칸으로 바꾸고, 저장할 요청을 만든다 (런타임 import 없음, Node 테스트 대상).
// 칸 이름과 고를 수 있는 값은 backend/lib/quickEntry.js와 같아야 한다 (test/my-ai/quick-entry.test.mjs가 견준다).

export type EntryModule = 'budget' | 'learning' | 'health' | 'career' | 'parenting';

export interface QuickEntry { module: EntryModule; date: string; source: string; [field: string]: string | number }
export interface EntryNames { categories: { expense: string[]; income: string[] }; subjects: string[]; children: string[] }
export interface QuickEntryResult extends EntryNames { entries: QuickEntry[]; skipped: { text: string; reason: string }[]; more: number }

/** 확인 화면의 한 줄. 입력 칸이라 숫자도 글자로 둔다 */
export interface EntryDraft { id: string; module: EntryModule; date: string; source: string; values: Record<string, string> }

export interface EntryField { key: string; label: string; kind: 'text' | 'number' | 'select'; options?: [string, string][]; wide?: boolean }

const same = (values: string[]): [string, string][] => values.map((v) => [v, v]);

export const ENTRY_MODULES: Record<EntryModule, { label: string; path: string; fields: EntryField[] }> = {
  budget: { label: '가계부', path: '/my-ai/budget', fields: [
    { key: 'type', label: '구분', kind: 'select', options: [['expense', '지출'], ['income', '수입']] },
    { key: 'amount', label: '금액(원)', kind: 'number' },
    { key: 'category', label: '카테고리', kind: 'text' },
    { key: 'memo', label: '메모', kind: 'text', wide: true },
  ] },
  learning: { label: '학습', path: '/my-ai/learning', fields: [
    { key: 'subject', label: '과목', kind: 'text' },
    { key: 'study_min', label: '시간(분)', kind: 'number' },
    { key: 'progress', label: '진도', kind: 'text' },
    { key: 'memo', label: '메모', kind: 'text', wide: true },
  ] },
  health: { label: '건강', path: '/my-ai/health', fields: [
    { key: 'weight', label: '체중(kg)', kind: 'number' },
    { key: 'sleep', label: '수면(시간)', kind: 'number' },
    { key: 'exercise_type', label: '운동', kind: 'select', options: [['', '선택 안 함'], ...same(['달리기', '걷기', '헬스', '수영', '자전거', '요가', '필라테스', '기타'])] },
    { key: 'exercise_min', label: '운동 시간(분)', kind: 'number' },
    { key: 'memo', label: '메모', kind: 'text', wide: true },
  ] },
  career: { label: '커리어', path: '/my-ai/career?tab=records', fields: [
    { key: 'type', label: '유형', kind: 'select', options: same(['업무', '성과', '아키텍처 결정', '제안', '기술 리딩', '장애 해결', '산출물', '피드백', '목표', '스킬 습득', '교육·자격증', '네트워킹', '기타']) },
    { key: 'title', label: '제목', kind: 'text', wide: true },
    { key: 'detail', label: '자세한 내용', kind: 'text', wide: true },
  ] },
  parenting: { label: '육아', path: '/my-ai/parenting', fields: [
    { key: 'type', label: '유형', kind: 'select', options: [['growth', '성장 기록'], ['milestone', '마일스톤'], ['health', '건강·접종'], ['daily', '일상 기록']] },
    { key: 'child_name', label: '아이 이름', kind: 'text' },
    { key: 'title', label: '제목', kind: 'text', wide: true },
    { key: 'detail', label: '자세한 내용', kind: 'text', wide: true },
  ] },
};
export const ENTRY_KEYS = Object.keys(ENTRY_MODULES) as EntryModule[];

/** 글을 그대로 옮겨 담을 칸. 모듈을 바꾸거나 직접 넣을 때 쓴다 */
const TEXT_FIELD: Record<EntryModule, string> = { budget: 'memo', learning: 'memo', health: 'memo', career: 'title', parenting: 'title' };
const DEFAULT_TYPE: Partial<Record<EntryModule, string>> = { budget: 'expense', career: '기타', parenting: 'daily' };

export function toDraft(entry: QuickEntry, id: string): EntryDraft {
  const values = Object.fromEntries(ENTRY_MODULES[entry.module].fields.map(({ key }) => [key, entry[key] ? String(entry[key]) : '']));
  return { id, module: entry.module, date: entry.date, source: entry.source, values };
}

/** 글만 가진 빈 줄. 아이가 한 명이면 이름을 채운다 */
export function textDraft(module: EntryModule, source: string, date: string, id: string, children: string[] = []): EntryDraft {
  const values = Object.fromEntries(ENTRY_MODULES[module].fields.map(({ key }) => [key, '']));
  values[TEXT_FIELD[module]] = source;
  if (DEFAULT_TYPE[module]) values.type = DEFAULT_TYPE[module];
  if (module === 'parenting' && children.length === 1) values.child_name = children[0];
  return { id, module, date, source, values };
}

/** 다른 모듈로 옮긴다. 적힌 글은 새 모듈의 글 칸으로 가져간다 */
export function moveDraft(draft: EntryDraft, module: EntryModule, children: string[] = []): EntryDraft {
  if (module === draft.module) return draft;
  return { ...textDraft(module, draft.source || draft.values[TEXT_FIELD[draft.module]], draft.date, draft.id, children), source: draft.source };
}

/** 저장할 수 없는 이유. 괜찮으면 null. 규칙은 각 모듈의 입력창과 같다 */
export function draftProblem({ module, date, values: v }: EntryDraft): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '날짜를 고르세요.';
  for (const f of ENTRY_MODULES[module].fields) {
    if (f.kind === 'number' && v[f.key] && !(Number(v[f.key]) >= 0)) return `${f.label}에 숫자를 적으세요.`;
  }
  if (module === 'budget' && !(Number(v.amount) > 0)) return '금액을 적으세요.';
  if (module === 'learning' && !v.subject.trim()) return '과목을 적으세요.';
  if (module === 'learning' && !(Number(v.study_min) > 0)) return '공부한 시간을 적으세요.';
  if (module === 'health' && !['weight', 'sleep', 'exercise_min'].some((k) => Number(v[k]) > 0)) return '체중, 수면, 운동 시간 중 하나를 적으세요.';
  if ((module === 'career' || module === 'parenting') && !v.title.trim()) return '제목을 적으세요.';
  return null;
}

/** 있던 저장 API에 보낼 내용. 칸 모양은 각 모듈의 입력창이 저장하는 것과 같다 */
export function draftRequest({ module, date, values }: EntryDraft): { api: 'budget' | 'parenting' | 'records'; body: Record<string, unknown> } {
  const text = (k: string) => values[k].trim() || null;
  const num = (k: string) => (Number(values[k]) > 0 ? Number(values[k]) : null);
  const recorded_at = date;
  switch (module) {
    case 'budget':
      return { api: 'budget', body: { record_type: values.type, category: text('category') ?? undefined, amount: num('amount'), memo: text('memo') ?? undefined, recorded_at } };
    case 'parenting':
      return { api: 'parenting', body: { child_name: text('child_name') ?? undefined, record_type: values.type, data: { title: values.title.trim(), detail: values.detail.trim() }, recorded_at } };
    case 'learning':
      return { api: 'records', body: { module_key: module, record_type: text('subject'), data: { subject: text('subject'), goal: null, study_min: num('study_min'), progress: text('progress'), memo: text('memo') }, recorded_at } };
    case 'health':
      return { api: 'records', body: { module_key: module, data: { weight: num('weight'), sleep: num('sleep'), exercise_type: text('exercise_type'), exercise_min: num('exercise_min'), memo: text('memo') }, recorded_at } };
    case 'career':
      return { api: 'records', body: { module_key: module, record_type: values.type, data: { title: text('title'), detail: text('detail'), salary: null }, recorded_at } };
  }
}

/** 칸에 추천할 이름 */
export function suggestionsFor(draft: EntryDraft, key: string, names: EntryNames): string[] {
  if (draft.module === 'budget' && key === 'category') return names.categories[draft.values.type === 'income' ? 'income' : 'expense'];
  if (draft.module === 'learning' && key === 'subject') return names.subjects;
  if (draft.module === 'parenting' && key === 'child_name') return names.children;
  return [];
}
