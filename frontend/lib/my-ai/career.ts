// 커리어 이력의 표시 규칙과 기간 계산 (순수 함수). 달은 'YYYY-MM' 글자다
export type Basis = 'proof' | 'self' | 'check';
export type CredentialKind = 'education' | 'certificate' | 'training' | 'award';
export interface CareerProfile { headline: string; goal: string }
export interface EmploymentFields { company: string; department: string; position: string; job: string; start_month: string; end_month: string | null; summary: string; basis: Basis }
export interface ProjectFields { name: string; public_name: string; role: string; start_month: string; end_month: string | null; overview: string; duties: string[]; outcomes: string[]; techs: string[]; basis: Basis }
export interface CredentialFields { kind: CredentialKind; name: string; issuer: string; start_month: string | null; end_month: string | null; note: string }
export interface Employment extends EmploymentFields { id: string }
export interface Project extends ProjectFields { id: string; employment_id: string }
export interface Credential extends CredentialFields { id: string }
export interface Career { profile: CareerProfile; employments: Employment[]; projects: Project[]; credentials: Credential[] }

export const BASIS_LABEL: Record<Basis, string> = { proof: '증빙 확인', self: '직접 적음', check: '확인 필요' };
export const KIND_LABEL: Record<CredentialKind, string> = { education: '학력', certificate: '자격증', training: '교육', award: '수상' };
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

/** 이력서로 쓰기 전에 채울 것 */
export function gaps(career: Career) {
  const out: string[] = [];
  const unsure = [...career.employments, ...career.projects].filter((x) => x.basis === 'check').length;
  if (unsure) out.push(`확인 필요로 표시한 항목 ${unsure}개`);
  const current = career.employments.filter((e) => !e.end_month);
  if (current.length > 1) out.push(`재직 중인 회사가 ${current.length}곳 — 퇴사 월을 확인하세요`);
  const without = career.projects.filter((p) => !p.outcomes.length).length;
  if (without) out.push(`성과를 적지 않은 프로젝트 ${without}개`);
  const plain = career.projects.filter((p) => p.outcomes.length && !p.outcomes.some((o) => /\d/.test(o))).length;
  if (plain) out.push(`성과에 숫자가 없는 프로젝트 ${plain}개`);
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
