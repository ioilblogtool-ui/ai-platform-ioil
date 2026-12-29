// 커리어 업무 기록의 입력·표시 규칙 (순수 함수). 유형 목록은 backend/lib/careerLog.js와 같아야 한다 (test/my-ai/career-log.test.mjs)
import { linesOf, techsOf, type Decision } from './career.ts';

export const LOG_TYPES = ['업무', '성과', '아키텍처 결정', '제안', '기술 리딩', '장애 해결', '산출물', '피드백', '목표', '스킬 습득', '교육·자격증', '네트워킹', '기타'];

export type Section = 'outcomes' | 'duties' | 'decisions';
export const SECTION_LABEL: Record<Section, string> = { outcomes: '성과', duties: '한 일', decisions: '의사결정' };

/** 저장된 기록의 data. 예전 기록과 통합 입력에는 title·detail·salary만 있다 */
export interface LogData {
  title?: string; detail?: string | null; salary?: number | null;
  role?: string; sentence?: string; outcomes?: string[]; skills?: string[]; techs?: string[]; questions?: string[];
  areas?: string[]; decisions?: Decision[];
  project_id?: string | null; applied?: { project_id: string; section: Section; text: string };
}
export interface Suggestion { type: string; title: string; role: string; sentence: string; outcomes: string[]; skills: string[]; techs: string[]; questions: string[]; unsupported: string[]; project_id: string | null; areas: string[]; decisions: Decision[] }
export interface Question { text: string; answer: string }
export interface LogForm {
  type: string; recorded_at: string; project_id: string; detail: string; title: string; role: string; sentence: string;
  outcomes: string; skills: string; techs: string; salary: string; questions: Question[]; areas: string[]; decisions: Decision[];
}

export function toForm(record: { record_type: string | null; recorded_at: string; data: LogData } | null, today: string): LogForm {
  const d = record?.data ?? {};
  return {
    type: record?.record_type ?? '업무', recorded_at: record?.recorded_at ?? today, project_id: d.project_id ?? '',
    detail: d.detail ?? '', title: d.title ?? '', role: d.role ?? '', sentence: d.sentence ?? '',
    outcomes: (d.outcomes ?? []).join('\n'), skills: (d.skills ?? []).join(', '), techs: (d.techs ?? []).join(', '),
    salary: d.salary ? String(d.salary) : '', questions: (d.questions ?? []).map((text) => ({ text, answer: '' })),
    areas: d.areas ?? [], decisions: d.decisions ?? [],
  };
}

/** 정리한 결과를 칸에 채운다. 적은 글·날짜·연봉과 이미 고른 프로젝트는 그대로 둔다 */
export const fillForm = (form: LogForm, s: Suggestion): LogForm => ({
  ...form, type: s.type, title: s.title, role: s.role, sentence: s.sentence,
  project_id: form.project_id || (s.project_id ?? ''), areas: s.areas, decisions: s.decisions,
  outcomes: s.outcomes.join('\n'), skills: s.skills.join(', '), techs: s.techs.join(', '), questions: s.questions.map((text) => ({ text, answer: '' })),
});

/** 질문에 적은 답을 글 뒤에 붙이고, 답한 질문은 목록에서 뺀다 */
export function takeAnswers(form: LogForm): LogForm {
  const answered = form.questions.filter((q) => q.answer.trim());
  return answered.length ? {
    ...form,
    detail: [form.detail.trim(), ...answered.map((q) => `${q.text} ${q.answer.trim()}`)].filter(Boolean).join('\n'),
    questions: form.questions.filter((q) => !q.answer.trim()),
  } : form;
}

/** 저장할 내용. 제목을 비우면 적은 글의 첫 줄을 쓴다 */
export function toBody(input: LogForm) {
  const form = takeAnswers(input);
  const { salary, project_id, questions, ...rest } = form;
  return {
    ...rest, title: form.title.trim() || form.detail.trim().split('\n')[0].slice(0, 200),
    outcomes: linesOf(form.outcomes), skills: techsOf(form.skills), techs: techsOf(form.techs),
    questions: questions.map((q) => q.text), project_id: project_id || null, salary: Number(salary) > 0 ? Number(salary) : null,
  };
}

/** 이력에 넣을 후보: 경력기술서 문장이 먼저, 그다음 성과. 없으면 제목 */
export function sentencesOf(d: LogData): string[] {
  const all = [d.sentence, ...(d.outcomes ?? [])].map((t) => (t ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return all.length ? [...new Set(all)] : [d.title ?? ''].filter(Boolean);
}
