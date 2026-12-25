// Casebook 타입과 표시 규칙. 순수 함수 (런타임 import 없음, Node 테스트 대상: test/casebook/format.test.mjs)
// 코드 값(패키지·단계·스텝 등)은 여기 적지 않는다. 사용자 설정(cb_settings)에서 읽어 라벨로 바꾼다.

export type CaseKind = 'real' | 'pilot' | 'test';
export type TargetType = 'rubric' | 'pattern' | 'command' | 'template';
export type ImprovementStatus = 'proposed' | 'approved' | 'applied' | 'verified';
export type CodeListKey = 'package' | 'stage' | 'step' | 'career_band' | 'role_group' | 'result';

export interface CodeItem { code: string; label: string }
export type CodeLists = Record<CodeListKey, CodeItem[]>;

export interface CbCase {
  id: string;
  kind: CaseKind;
  package_code: string;
  career_band: string | null;
  role_group: string | null;
  stage: string;
  ai_used: boolean;
  started_month: string;
  purchase_confirmed_at: string | null;
  raw_delete_due_at: string | null;
  deleted_at: string | null;
  local_ref_removed: boolean;
  created_at: string;
  updated_at: string;
  event_count?: number;
  total_minutes?: number;
}

export interface CbEvent {
  id: string;
  case_id: string;
  step_code: string;
  occurred_at: string;
  tool_version: string | null;
  pattern_version: string | null;
  minutes: number | null;
  result_code: string | null;
}

export interface CbRetro { went_well: string | null; blocked: string | null; next_change: string | null }

export interface CbImprovement {
  id: string;
  source_case_id: string | null;
  target_type: TargetType;
  status: ImprovementStatus;
  applied_version: string | null;
  before_metric: number | null;
  after_metric: number | null;
  method_note: string;
  created_at: string;
  updated_at: string;
}

export interface CbVersion {
  id: string;
  target_type: TargetType;
  version: string;
  released_at: string;
  change_note: string | null;
  created_at: string;
}

/** GET /api/casebook/summary. 평균은 그 스텝에 시간을 적은 케이스당 분 */
export interface CbSummary {
  case_count: number;
  steps: { step_code: string; case_count: number; event_count: number; total_minutes: number; avg_minutes: number }[];
  months: { month: string; total: number; real: number; pilot: number; test: number; total_minutes: number }[];
}

export const CODE_LIST_KEYS: CodeListKey[] = ['package', 'stage', 'step', 'career_band', 'role_group', 'result'];
export const CODE_LIST_LABEL: Record<CodeListKey, string> = {
  package: '패키지', stage: '단계', step: '스텝', career_band: '구간', role_group: '그룹', result: '결과',
};

export const KIND_LABEL: Record<CaseKind, string> = { real: '실제', pilot: '파일럿', test: '시험' };
export const KIND_COLOR: Record<CaseKind, string> = { real: 'var(--success)', pilot: 'var(--info)', test: 'var(--text-secondary)' };

export const TARGET_TYPES: TargetType[] = ['rubric', 'pattern', 'command', 'template'];
export const TARGET_LABEL: Record<TargetType, string> = { rubric: '채점 기준', pattern: '패턴', command: '명령', template: '템플릿' };

export const IMPROVEMENT_STATUSES: ImprovementStatus[] = ['proposed', 'approved', 'applied', 'verified'];
export const STATUS_LABEL: Record<ImprovementStatus, string> = { proposed: '제안', approved: '승인', applied: '반영', verified: '검증' };
export const STATUS_COLOR: Record<ImprovementStatus, string> = { proposed: 'var(--text-secondary)', approved: 'var(--info)', applied: 'var(--warning)', verified: 'var(--success)' };

/** 백엔드 lib/casebook/rules.js의 IMPROVEMENT_TRANSITIONS와 같다 */
export const IMPROVEMENT_TRANSITIONS: Record<ImprovementStatus, ImprovementStatus[]> = {
  proposed: ['approved'],
  approved: ['applied', 'proposed'],
  applied: ['verified', 'approved'],
  verified: ['applied'],
};

export const NOTE_MAX = 300;

/** 설정이 비었을 때도 모든 키가 있는 목록 */
export function emptyCodeLists(): CodeLists {
  return { package: [], stage: [], step: [], career_band: [], role_group: [], result: [] };
}

/** 코드 → 라벨. 설정에 없으면 코드를 그대로, 빈 값은 '—' */
export function codeLabel(lists: Partial<CodeLists> | null | undefined, key: CodeListKey, code: string | null | undefined): string {
  if (!code) return '—';
  const found = lists?.[key]?.find(i => i.code === code);
  return found ? found.label : code;
}

/** 분 → "1시간 5분" / "45분" / "—" */
export function formatMinutes(min: number | null | undefined): string {
  if (min === null || min === undefined) return '—';
  if (min < 60) return `${min}분`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

/** 단계(스텝)별 소요 분 합계. 설정 순서대로, 설정에 없는 코드는 뒤에 붙인다 */
export function minutesByStep(events: Pick<CbEvent, 'step_code' | 'minutes'>[], steps: CodeItem[] = []): { code: string; minutes: number; count: number }[] {
  const map = new Map<string, { minutes: number; count: number }>();
  for (const e of events) {
    const t = map.get(e.step_code) || { minutes: 0, count: 0 };
    t.minutes += e.minutes || 0;
    t.count += 1;
    map.set(e.step_code, t);
  }
  return inStepOrder([...map].map(([code, t]) => ({ code, ...t })), steps, r => r.code);
}

/** 설정한 스텝 순서대로. 설정에 없는 코드는 뒤에 코드 이름순으로 붙인다 */
export function inStepOrder<T>(rows: readonly T[], steps: CodeItem[], codeOf: (row: T) => string): T[] {
  const rank = (row: T) => {
    const i = steps.findIndex(s => s.code === codeOf(row));
    return i < 0 ? steps.length : i;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b) || codeOf(a).localeCompare(codeOf(b)));
}

/** 반영 전후 지표 변화: "40 → 32 (-8)" */
export function metricChange(before: number | null, after: number | null): string {
  if (before === null && after === null) return '—';
  if (before === null) return `— → ${after}`;
  if (after === null) return `${before} → —`;
  const d = Math.round((after - before) * 100) / 100;
  return `${before} → ${after} (${d > 0 ? '+' : ''}${d})`;
}

/** 개선 로그에 보일 항목과 상태별 개수. 개수는 상태 필터와 관계없이 고른 대상 전체로 센다 */
export function improvementView<T extends Pick<CbImprovement, 'status' | 'target_type'>>(items: T[], filter: { status: string; target_type: string }): { rows: T[]; counts: Record<ImprovementStatus, number> } {
  const inTarget = items.filter(i => !filter.target_type || i.target_type === filter.target_type);
  const counts: Record<ImprovementStatus, number> = { proposed: 0, approved: 0, applied: 0, verified: 0 };
  for (const i of inTarget) counts[i.status] += 1;
  return { rows: inTarget.filter(i => !filter.status || i.status === filter.status), counts };
}

/** 원문 삭제 기한 상태: done(삭제 완료) / overdue / soon(7일 이내) / ok / none */
export function rawDeleteState(c: Pick<CbCase, 'raw_delete_due_at' | 'deleted_at'>, today: string): 'done' | 'overdue' | 'soon' | 'ok' | 'none' {
  if (c.deleted_at) return 'done';
  if (!c.raw_delete_due_at) return 'none';
  if (c.raw_delete_due_at < today) return 'overdue';
  const days = (Date.parse(c.raw_delete_due_at) - Date.parse(today)) / 86400000;
  return days <= 7 ? 'soon' : 'ok';
}

/** 원문을 지워야 하는 케이스(기한 지남·7일 이내)를 기한이 빠른 순서로 */
export function rawDeleteDue<T extends Pick<CbCase, 'raw_delete_due_at' | 'deleted_at'>>(cases: T[], today: string): { items: T[]; overdue: number; soon: number } {
  const states = cases.map(c => ({ c, state: rawDeleteState(c, today) }));
  const items = states.filter(s => s.state === 'overdue' || s.state === 'soon').map(s => s.c)
    .sort((a, b) => a.raw_delete_due_at!.localeCompare(b.raw_delete_due_at!));
  const count = (state: string) => states.filter(s => s.state === state).length;
  return { items, overdue: count('overdue'), soon: count('soon') };
}

/** 클라이언트 쪽 미리 검사 (서버가 최종 판단). 문제가 없으면 null */
export function noteProblem(text: string): string | null {
  const s = text.trim();
  if (s.length > NOTE_MAX) return `${NOTE_MAX}자 이하로 적어 주세요.`;
  if (/[A-Za-z0-9._%+-]+\s*@\s*[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/.test(s)) return '이메일 주소 형태는 적을 수 없습니다.';
  const stripped = s.replace(/\b\d{4}[-./]\d{1,2}[-./]\d{1,2}\b|\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ');
  for (const m of stripped.matchAll(/\+?\(?\d[\d\s().-]*\d/g)) {
    if (m[0].replace(/\D/g, '').length >= 9) return '전화번호 형태(9자리 이상 숫자)는 적을 수 없습니다.';
  }
  return null;
}

/** 이번 달 "YYYY-MM" */
export function currentMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** ISO 시각 → 브라우저 시간대의 "YYYY-MM-DD HH:mm" */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
