// 포털 카드에 보여줄 값 계산. 순수 함수 (Node 테스트 대상: test/portal.test.mjs)

export interface PortalRow { label: string; value: string }

/** 콘텐츠 상태별 개수 → 포털에 보여줄 세 묶음 */
export function contentRows(stats: Record<string, number>): PortalRow[] {
  const sum = (...keys: string[]) => String(keys.reduce((n, k) => n + (Number(stats[k]) || 0), 0));
  return [
    { label: '기획 대기', value: sum('idea') },
    { label: '개발 진행', value: sum('ready_dev', 'in_dev') },
    { label: '배포됨', value: sum('deployed') },
  ];
}

/** 개선 항목 → 상태별 개수 (메모 내용은 포털에 보이지 않는다) */
export function improvementRows(items: { status: string }[]): PortalRow[] {
  const count = (status: string) => String(items.filter((i) => i.status === status).length);
  return [
    { label: '개선 제안', value: count('proposed') },
    { label: '승인됨', value: count('approved') },
    { label: '검증 대기', value: count('applied') },
  ];
}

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
