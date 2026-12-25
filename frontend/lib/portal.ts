// 포털 카드에 보여줄 값 계산. 순수 함수 (Node 테스트 대상: test/portal.test.mjs)

export type ServiceKey = 'ops' | 'my' | 'aa' | 'casebook';
export type HomeKind = 'job_failed' | 'recruit_deadline' | 'document_pending' | 'recruit_new' | 'improvement_approved';

export interface HomeItem { id?: string; contentId?: string; title?: string; type?: string; at?: string; deadline?: string; daysLeft?: number; count?: number }
export interface HomeGroup { kind: HomeKind; total: number; items: HomeItem[] }
/** GET /api/home. 불러오지 못한 서비스는 null */
export type HomeServices = Record<ServiceKey, { count: number; groups: HomeGroup[] } | null>;

export interface HomeRow { key: string; service: ServiceKey; label: string; tone: 'danger' | 'warning' | 'normal'; title: string; when: string; href: string }

const JOB_LABEL: Record<string, string> = { idea_expand: '아이디어 생성', plan_gen: '기획 문서 생성', design_gen: '디자인 문서 생성', dev_request_gen: '개발 요청 문서 생성' };
const DOC_LABEL: Record<string, string> = { plan: '기획 문서', design: '디자인 문서', dev_request: '개발 요청 문서' };
const DOC_TAB: Record<string, string> = { plan: 'plan', design: 'design', dev_request: 'dev-request' };
const joinTitle = (title: string | undefined, what: string) => (title ? `${title}: ${what}` : what);
const shortDate = (date = '') => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

/** 급한 순서. 목록은 이 순서로 보인다 */
const KINDS: { kind: HomeKind; list: string; row: (i: HomeItem, now: Date) => Pick<HomeRow, 'label' | 'title' | 'when'> & Partial<Pick<HomeRow, 'tone' | 'href'>> }[] = [
  { kind: 'job_failed', list: '/jobs?status=failed',
    row: (i, now) => ({ label: '작업 실패', tone: 'danger', title: joinTitle(i.title, JOB_LABEL[i.type ?? ''] ?? 'AI 작업'), when: relativeTime(i.at ?? '', now) }) },
  { kind: 'recruit_deadline', list: '/my-ai/recruit?f=interest&sort=due',
    row: (i) => ({ label: i.daysLeft ? `마감 ${i.daysLeft}일 전` : '오늘 마감', tone: 'warning', title: i.title ?? '', when: shortDate(i.deadline) }) },
  { kind: 'document_pending', list: '/documents',
    row: (i, now) => ({ label: '승인 대기', title: joinTitle(i.title, DOC_LABEL[i.type ?? ''] ?? '문서'), when: relativeTime(i.at ?? '', now), href: `/contents/${i.contentId}/${DOC_TAB[i.type ?? ''] ?? 'overview'}` }) },
  { kind: 'recruit_new', list: '/my-ai/recruit?f=good.new&sort=new',
    row: (i, now) => ({ label: '새 추천 공고', title: `마지막으로 수집한 날 들어온 추천 공고 ${i.count}건`, when: relativeTime(i.at ?? '', now) }) },
  { kind: 'improvement_approved', list: '/casebook/improvements?status=approved',
    row: (i, now) => ({ label: '개선 반영 대기', title: `승인했지만 반영하지 않은 개선 ${i.count}건`, when: relativeTime(i.at ?? '', now) }) },
];

/** 네 서비스의 묶음 → 급한 순서의 목록. 다 보여 주지 못한 종류는 끝에 '외 n건'을 붙인다 */
export function homeRows(services: HomeServices, now: Date = new Date()): HomeRow[] {
  const groups = (Object.keys(services) as ServiceKey[]).flatMap((service) => (services[service]?.groups ?? []).map((g) => ({ ...g, service })));
  return KINDS.flatMap(({ kind, list, row }) => groups.filter((g) => g.kind === kind).flatMap((g) => {
    const rows = g.items.map((item, i): HomeRow => ({ key: `${kind}-${item.id ?? i}`, service: g.service, tone: 'normal', href: list, ...row(item, now) }));
    const more = g.total - rows.length;
    if (more > 0) rows.push({ key: `${kind}-more`, service: g.service, tone: 'normal', label: rows[0]?.label ?? '', title: `외 ${more}건`, when: '', href: list });
    return rows;
  }));
}

export const homeTotal = (services: HomeServices) =>
  Object.values(services).reduce((sum, s) => sum + (s?.groups ?? []).reduce((n, g) => n + g.total, 0), 0);

/** 방금 / n분 전 / n시간 전 / 어제 / n일 전 / 12월 8일 / 2025년 12월 8일 */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(then)) / 86_400_000);
  if (days <= 0) {
    const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
    if (minutes < 1) return '방금';
    return minutes < 60 ? `${minutes}분 전` : `${Math.floor(minutes / 60)}시간 전`;
  }
  if (days === 1) return '어제';
  if (days < 7) return `${days}일 전`;
  const date = `${then.getMonth() + 1}월 ${then.getDate()}일`;
  return then.getFullYear() === now.getFullYear() ? date : `${then.getFullYear()}년 ${date}`;
}

/** Supabase 로그인 오류(영문) → 사용자에게 보여줄 문장 */
export function loginErrorMessage(message: string): string {
  if (/invalid login credentials/i.test(message)) return '이메일 또는 비밀번호가 맞지 않습니다.';
  if (/email not confirmed/i.test(message)) return '이메일 인증이 끝나지 않은 계정입니다. 관리자에게 문의하세요.';
  if (/rate limit|too many/i.test(message)) return '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하세요.';
  if (/failed to fetch|network/i.test(message)) return '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
  return `로그인하지 못했습니다. ${message}`;
}

/** 인증번호 재요청 대기 시간(초). Supabase 기본값(60초)과 같다 */
export const CODE_RESEND_SECONDS = 60;

/** 메일에서 복사한 인증번호의 공백 등을 빼고 숫자만 남긴다 (Supabase 설정에 따라 6~10자리) */
export function cleanLoginCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 10);
}

/** 인증번호 보내기·확인 오류 → 오류 문장. 백엔드가 보낸 문장은 그대로 쓴다 */
export function codeErrorMessage(message: string): string {
  return /failed to fetch|network/i.test(message) ? loginErrorMessage(message) : message;
}
