// 커리어 이력의 표시 규칙과 기간 계산 (순수 함수). 달은 'YYYY-MM' 글자다
export type Basis = 'proof' | 'self' | 'guess' | 'check';
export type CredentialKind = 'education' | 'certificate' | 'training' | 'award';
export type GoalStatus = 'planned' | 'doing' | 'done';
export interface CareerProfile { headline: string; goal: string; stages: string[]; stage: string }
export interface Decision { title: string; options: string; choice: string; reason: string; result: string }
export interface Problem { title: string; action: string; result: string }
export interface Interview { question: string; answer: string }
export interface GoalFields { title: string; due_month: string | null; status: GoalStatus; note: string; area: string; subject: string; study_hours: number | null }
export interface EmploymentFields { company: string; department: string; position: string; job: string; start_month: string; end_month: string | null; summary: string; basis: Basis }
export interface ProjectFields {
  name: string; public_name: string; role: string; start_month: string; end_month: string | null; overview: string; duties: string[]; outcomes: string[]; techs: string[]; basis: Basis;
  category: string; scope: string; own_techs: string[]; decisions: Decision[]; problems: Problem[]; evidence: string[]; retro: string; interview: Interview[];
}
export interface CredentialFields { kind: CredentialKind; name: string; issuer: string; start_month: string | null; end_month: string | null; note: string }
export interface Employment extends EmploymentFields { id: string }
export interface Project extends ProjectFields { id: string; employment_id: string }
export interface Credential extends CredentialFields { id: string }
export interface Goal extends GoalFields { id: string }
export interface Skill { area: string; level: number | null; target: number | null; note: string; updated_at: string }
/** 학습 기록에서 모은 과목별 공부 시간 */
export interface Study { subject: string; minutes: number; last: string }
/** 프로젝트에 이어 둔 AA Workbench 설계 */
export interface Design { id: string; name: string; career_project_id: string }
export interface Career { profile: CareerProfile; employments: Employment[]; projects: Project[]; credentials: Credential[]; goals: Goal[]; skills: Skill[]; study: Study[]; designs: Design[] }

export const BASIS_LABEL: Record<Basis, string> = { proof: '증빙 확인', self: '직접 적음', guess: '추정', check: '확인 필요' };
export const KIND_LABEL: Record<CredentialKind, string> = { education: '학력', certificate: '자격증', training: '교육', award: '수상' };
export const GOAL_LABEL: Record<GoalStatus, string> = { planned: '예정', doing: '진행 중', done: '달성' };
export const KINDS = Object.keys(KIND_LABEL) as CredentialKind[];

const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
export const showMonth = (month: string | null) => (month ? month.replace('-', '.') : '');
export const showPeriod = (from: string | null, to: string | null, open = '현재') => (from ? `${showMonth(from)} ~ ${to ? showMonth(to) : open}` : showMonth(to));

/** 시작한 달과 끝난 달을 모두 세고, 겹친 달은 한 번만 센다. 아직 오지 않은 달은 세지 않는다 */
export function countMonths(periods: { start_month: string; end_month: string | null }[], today: string) {
  const now = index(today);
  const months = new Set<number>();
  for (const p of periods) {
    const to = Math.min(p.end_month ? index(p.end_month) : now, now);
    for (let m = index(p.start_month); m <= to; m += 1) months.add(m);
  }
  return months.size;
}
export function showMonths(count: number) {
  const years = Math.floor(count / 12);
  const rest = count % 12;
  return [years && `${years}년`, (rest || !years) && `${rest}개월`].filter(Boolean).join(' ');
}

type Dated = { start_month: string | null; end_month: string | null };
/** 최근 것부터: 진행 중이 먼저, 그다음 늦게 끝난 것, 늦게 시작한 것 */
export function byRecent(a: Dated, b: Dated) {
  const end = (d: Dated) => d.end_month ?? (d.start_month ? '9999-12' : '');
  return end(b).localeCompare(end(a)) || (b.start_month ?? '').localeCompare(a.start_month ?? '');
}

export function timeline(career: Career) {
  return [...career.employments].sort(byRecent).map((employment) => ({
    employment, projects: career.projects.filter((p) => p.employment_id === employment.id).sort(byRecent),
  }));
}

/** 프로젝트마다 적어 두면 좋은 것 */
const CHECKS: [string, string, (p: Project) => boolean][] = [
  ['role', '역할', (p) => !!p.role],
  ['outcomes', '성과', (p) => p.outcomes.length > 0],
  ['numbers', '성과의 숫자', (p) => p.outcomes.some((o) => /\d/.test(o))],
  ['techs', '기술', (p) => p.techs.length > 0],
  ['decisions', '의사결정', (p) => p.decisions.length > 0],
  ['problems', '문제 해결', (p) => p.problems.length > 0],
  ['evidence', '근거', (p) => p.evidence.length > 0],
];
export const missingOf = (p: Project) => CHECKS.filter(([, , ok]) => !ok(p)).map(([key, label]) => ({ key, label }));
/** 항목마다 몇 개 프로젝트에 적었는지 */
export const coverage = (projects: Project[]) => CHECKS.map(([key, label, ok]) => ({ key, label, done: projects.filter(ok).length, total: projects.length }));

/** 여러 프로젝트에 자주 나온 기술부터. 직접 설계한 기술을 앞에 둔다 */
export function mainTechs(projects: Project[], limit = 5) {
  const score = new Map<string, number>();
  for (const p of projects) {
    for (const t of new Set([...p.own_techs, ...p.techs])) score.set(t, (score.get(t) ?? 0) + (p.own_techs.includes(t) ? 100 : 1));
  }
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([t]) => t);
}

/** 달성한 것은 뒤로, 기한이 가까운 것부터, 기한이 없으면 그다음 */
export const sortGoals = (goals: Goal[]) => [...goals].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done')
  || (a.due_month ?? '9999').localeCompare(b.due_month ?? '9999') || a.title.localeCompare(b.title));
export const isLate = (g: Goal, today: string) => g.status !== 'done' && !!g.due_month && g.due_month < today.slice(0, 7);

const flat = (text: string) => text.replace(/\s/g, '').toLowerCase();
/** 목표에 이은 과목의 공부 시간. 과목을 잇지 않았으면 null */
export function studyOf(goal: Goal, study: Study[]) {
  if (!goal.subject) return null;
  const found = study.find((s) => flat(s.subject) === flat(goal.subject));
  const minutes = found?.minutes ?? 0;
  return { minutes, last: found?.last ?? null, percent: goal.study_hours ? Math.min(100, Math.floor((minutes / (goal.study_hours * 60)) * 100)) : null };
}
export const showHours = (minutes: number) => `${Math.floor(minutes / 6) / 10}시간`;

/** 이력에서 확인할 것 */
export function gaps(career: Career) {
  const out: string[] = [];
  for (const basis of ['check', 'guess'] as const) {
    const count = [...career.employments, ...career.projects].filter((x) => x.basis === basis).length;
    if (count) out.push(`${basis === 'check' ? '확인 필요로' : '추정으로'} 표시한 항목 ${count}개`);
  }
  const current = career.employments.filter((e) => !e.end_month);
  if (current.length > 1) out.push(`재직 중인 회사가 ${current.length}곳 — 퇴사 월을 확인하세요`);
  return out;
}

export const linesOf = (text: string) => text.split('\n').map((l) => l.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean);
/** 쉼표로 나눈다. 괄호 안의 쉼표는 두고, 같은 이름은 한 번만 */
export function techsOf(text: string) {
  const out: string[] = [];
  let depth = 0;
  let word = '';
  for (const ch of `${text},`) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ',' && !depth) || ch === '\n') { if (word.trim()) out.push(word.trim()); word = ''; } else word += ch;
  }
  if (word.trim()) out.push(word.replace(/,$/, '').trim());
  return out.filter((t, i) => out.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === i);
}
