// 채용 화면의 검색·필터·정렬. 공고 전체를 받아 브라우저에서 바로 거른다.

export type Career = 'experienced' | 'entry' | 'any' | 'unknown';
export type Mark = 'interest' | 'applied' | 'hidden';
export type Verdict = '추천' | '검토' | '확인 필요' | '낮음' | '제외';

export interface Judgement {
  verdict: Verdict;
  score: number | null;
  known: number;
  items: { name: string; max: number; got: number; quote: string; note: string }[];
  concerns: string[];
  unknown: string[];
  reason: string;
  techs: string[];
}

export interface RecruitJob {
  id: string;
  source_key: string;
  company: string;
  title: string;
  category: string;
  location: string;
  employment: string;
  career: Career;
  min_years: number | null;
  max_years: number | null;
  deadline: string | null;
  url: string;
  mark: Mark | null;
  judgement: Judgement | null;
  changes: { at: string; what: string }[];
  first_seen_at: string;
  last_seen_at: string;
  closed_at: string | null;
  /** 그 출처를 처음 수집했을 때 이미 있던 공고 (화면에서 계산) */
  initial?: boolean;
}

export interface RecruitSource {
  source_key: string;
  name: string;
  page_url: string;
  last_try_at: string | null;
  last_success_at: string | null;
  error: string;
  warning: string;
  item_count: number | null;
}

export interface RecruitStatus { sources: RecruitSource[]; running: boolean; enabled: boolean }
export interface RecruitLink { name: string; url: string; why: string }
export interface RecruitData extends RecruitStatus { jobs: RecruitJob[]; hasCriteria: boolean; links: RecruitLink[] }

export interface RecruitCriteria {
  years: number | null;
  fields: string[];
  roles: { name: string; keywords: string[]; fit: number; core: boolean }[];
  others: { name: string; keywords: string[] }[];
  techs: { name: string; keywords: string[]; points: number }[];
  places: { name: string; keywords: string[]; fit: number }[];
  avoid: { duties: string[]; titles: string[]; except: string[] };
  weights: { role: number; tech: number; career: number; place: number; work: number };
  thresholds: { recommend: number; consider: number };
  links: RecruitLink[];
}

export const MARK_LABEL: Record<Mark, string> = { interest: '관심', applied: '지원', hidden: '숨김' };
const GOOD: Verdict[] = ['추천', '검토', '확인 필요'];
const DAY = 864e5;
export const NEW_DAYS = 3;
export const SOON_DAYS = 7;
export const STALE_HOURS = 36;

/** 마감일은 한국 날짜라 브라우저 시간대와 상관없이 한국 날짜로 비교한다 */
export function kstToday(now = Date.now()): string {
  return new Date(now + 9 * 3600e3).toISOString().slice(0, 10);
}
export function daysLeft(deadline: string | null, today: string): number | null {
  return deadline ? Math.round((Date.parse(deadline) - Date.parse(today)) / DAY) : null;
}
export function isClosed(job: RecruitJob, today: string): boolean {
  const left = daysLeft(job.deadline, today);
  return !!job.closed_at || (left !== null && left < 0);
}
export function isSoon(job: RecruitJob, today: string): boolean {
  const left = daysLeft(job.deadline, today);
  return !isClosed(job, today) && left !== null && left <= SOON_DAYS;
}
export const isNew = (job: RecruitJob, now = Date.now()) => !job.initial && now - Date.parse(job.first_seen_at) < NEW_DAYS * DAY;

/** 출처를 처음 수집한 날에는 모든 공고가 새로 보이므로, 그 첫 묶음은 새 공고로 치지 않게 표시한다 */
export function markInitial(jobs: RecruitJob[]): RecruitJob[] {
  const first = new Map<string, string>();
  for (const j of jobs) if (j.first_seen_at < (first.get(j.source_key) ?? '~')) first.set(j.source_key, j.first_seen_at);
  return jobs.map((j) => ({ ...j, initial: j.first_seen_at === first.get(j.source_key) }));
}

export function deadlineLabel(job: RecruitJob, today: string): string {
  if (isClosed(job, today)) return '마감';
  const left = daysLeft(job.deadline, today);
  if (left === null) return '상시';
  return left === 0 ? '오늘 마감' : `D-${left}`;
}

export function careerLabel(job: Pick<RecruitJob, 'career' | 'min_years' | 'max_years'>): string {
  if (job.min_years !== null) return `경력 ${job.min_years}${job.max_years !== null ? `~${job.max_years}년` : '년 이상'}`;
  return { experienced: '경력', entry: '신입·인턴', any: '경력 무관', unknown: '경력 표시 없음' }[job.career];
}

// ── 검색 ──
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
/** 한글을 초성으로 바꾼다. 한글이 아닌 글자는 그대로 둔다 */
export function toChosung(text: string): string {
  return Array.from(text, (ch) => {
    const n = ch.charCodeAt(0) - 0xac00;
    return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : ch;
  }).join('');
}
const squash = (text: string) => text.toLowerCase().replace(/\s+/g, '');

export interface IndexedJob { job: RecruitJob; hay: string; cho: string }
export function indexJobs(jobs: RecruitJob[]): IndexedJob[] {
  return jobs.map((job) => {
    const j = job.judgement;
    const hay = [job.company, job.title, job.category, job.location, careerLabel(job), j?.techs?.join(' ') ?? '', j?.reason ?? ''].map(squash).join('|');
    return { job, hay, cho: toChosung([job.company, job.title].map(squash).join('|')) };
  });
}

export const searchTerms = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);
/** 모든 단어가 들어 있어야 맞는다. 자음만 적은 단어는 회사·제목의 초성과 비교한다 */
export function matches(item: IndexedJob, terms: string[]): boolean {
  return terms.every((t) => (/^[ㄱ-ㅎ]+$/.test(t) ? item.cho.includes(t) : item.hay.includes(t)));
}

/** 제목에서 검색어와 맞는 부분을 표시용으로 나눈다 */
export function splitMatches(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const lower = text.toLowerCase();
  const cho = toChosung(lower);
  const hits = new Array<boolean>(text.length).fill(false);
  // 소문자로 바꾸면 길이가 달라지는 글자가 있으면 위치가 어긋나므로 표시하지 않는다
  if (lower.length === text.length) {
    for (const t of terms) {
      const target = /^[ㄱ-ㅎ]+$/.test(t) ? cho : lower;
      for (let i = target.indexOf(t); i >= 0; i = target.indexOf(t, i + t.length)) hits.fill(true, i, i + t.length);
    }
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === hits[i]) last.text += text[i];
    else out.push({ text: text[i], hit: hits[i] });
  }
  return out;
}

// ── 필터·정렬 ──
export type FilterKey = 'good' | 'career' | 'new' | 'soon' | 'interest' | 'applied' | 'closed' | 'hidden';
export type SortKey = 'score' | 'due' | 'new';
export const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'good', label: '맞는 공고만' },
  { key: 'career', label: '경력직만' },
  { key: 'new', label: '새 공고' },
  { key: 'soon', label: `마감 ${SOON_DAYS}일 안` },
  { key: 'interest', label: '관심' },
  { key: 'applied', label: '지원' },
  { key: 'closed', label: '마감된 공고' },
  { key: 'hidden', label: '숨긴 공고' },
];

/** 숨긴 공고와 마감된 공고는 그 필터를 켰을 때만 보인다. 관심·지원 공고는 마감돼도 그 필터에서 계속 보인다 */
export function passes(job: RecruitJob, on: ReadonlySet<FilterKey>, company: string, today: string, now = Date.now()): boolean {
  if (company && job.company !== company) return false;
  if (on.has('hidden') !== (job.mark === 'hidden')) return false;
  const marked = on.has('interest') || on.has('applied');
  if (marked && !((on.has('interest') && job.mark === 'interest') || (on.has('applied') && job.mark === 'applied'))) return false;
  if (on.has('closed') ? !isClosed(job, today) : !marked && isClosed(job, today)) return false;
  if (on.has('good') && !marked && !(job.judgement && GOOD.includes(job.judgement.verdict))) return false;
  if (on.has('career') && job.career === 'entry') return false;
  if (on.has('new') && !isNew(job, now)) return false;
  if (on.has('soon') && !isSoon(job, today)) return false;
  return true;
}

export function sortJobs(jobs: RecruitJob[], sort: SortKey): RecruitJob[] {
  const score = (j: RecruitJob) => j.judgement?.score ?? -1;
  const due = (j: RecruitJob) => j.deadline ?? '9999';
  const recent = (a: RecruitJob, b: RecruitJob) => b.first_seen_at.localeCompare(a.first_seen_at);
  return [...jobs].sort((a, b) => {
    if (sort === 'due') return due(a).localeCompare(due(b)) || score(b) - score(a);
    if (sort === 'new') return recent(a, b) || score(b) - score(a);
    return score(b) - score(a) || due(a).localeCompare(due(b));
  });
}

// ── 수집 상태 ──
export function lastSuccess(sources: RecruitSource[]): string | null {
  return sources.reduce<string | null>((latest, s) => (s.last_success_at && (!latest || s.last_success_at > latest) ? s.last_success_at : latest), null);
}
export function isStale(sources: RecruitSource[], now = Date.now()): boolean {
  const last = lastSuccess(sources);
  return !!last && now - Date.parse(last) > STALE_HOURS * 3600e3;
}

// ── 관심 조건 화면: 한 줄에 하나씩 "이름 | 단어, 단어 | 점수" ──
export const splitWords = (text: string) => [...new Set(text.split(/[,\n]/).map((w) => w.trim()).filter(Boolean))];
export const joinWords = (words: string[]) => words.join(', ');
