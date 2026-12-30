// 커리어 월간 리포트의 표시 규칙 (순수 함수). 숫자는 backend/lib/careerReport.js가 계산해 리포트와 함께 저장한다
import { showHours } from './career.ts';
import { areaName, showLevel } from './career-skills.ts';

export interface ReportFacts {
  logs: number; prev_logs: number; outcomes: number; questions: number; decisions: number;
  types: { name: string; count: number }[]; projects: { name: string; count: number }[];
  areas: { area: string; count: number; level: number | null; target: number | null }[];
  study: { minutes: number; prev_minutes: number; subjects: { subject: string; minutes: number }[] };
  goals: { title: string; due_month: string | null; overdue: boolean; area: string | null; study_hours: number | null; minutes: number | null }[];
  gap: { scope: string; jobs: number; areas: { area: string; must: number; level: number | null; status: string; missing: string[] }[] } | null;
}

/** 고를 수 있는 달 (최근부터): 업무 기록이나 리포트가 있는 달. 앞날은 뺀다 */
export const reportMonths = (dates: string[], periods: (string | null | undefined)[], today: string) =>
  [...new Set([...dates.map((d) => d.slice(0, 7)), ...periods.filter((p): p is string => !!p)])].filter((m) => m <= today.slice(0, 7)).sort().reverse();
export const showMonth = (month: string) => `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`;

const names = (list: { name: string; count: number }[]) => list.map((x) => `${x.name} ${x.count}`).join(', ');

/** 계산한 숫자를 [이름, 내용] 줄로. 없는 것은 넣지 않는다 */
export function factRows(f: ReportFacts): [string, string][] {
  const rows: [string, string | false][] = [
    ['업무 기록', `${f.logs}건 (전월 ${f.prev_logs}건) · ${names(f.types)}`],
    ['성과를 적은 기록', `${f.logs}건 중 ${f.outcomes}건${f.questions ? ` · 확인할 것이 남은 기록 ${f.questions}건` : ''}`],
    ['의사결정', f.decisions > 0 && `${f.decisions}건`],
    ['프로젝트', f.projects.length > 0 && names(f.projects)],
    ['역량', f.areas.length > 0 && f.areas.map((a) => `${areaName(a.area)} ${a.count}건 (${a.level ? showLevel(a.level) : '수준을 정하지 않음'})`).join(', ')],
    ['공부', (f.study.minutes > 0 || f.study.prev_minutes > 0) && `${showHours(f.study.minutes)} (전월 ${showHours(f.study.prev_minutes)})${f.study.subjects.length ? ` · ${f.study.subjects.map((s) => `${s.subject} ${showHours(s.minutes)}`).join(', ')}` : ''}`],
    ...f.goals.map((g): [string, string] => ['목표', [g.title, g.due_month && `${g.due_month}까지${g.overdue ? ' (지남)' : ''}`, g.minutes !== null && `공부 ${showHours(g.minutes)}${g.study_hours ? ` / ${g.study_hours}시간` : ''}`].filter(Boolean).join(' · ')]),
    ...(f.gap?.areas ?? []).map((a): [string, string] => ['공고 비교', `${areaName(a.area)}: ${f.gap!.jobs}곳 중 ${a.must}곳이 필수로 요구${a.missing.length ? ` · 내 기록에 없는 것 ${a.missing.join(', ')}` : ''}`]),
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}
