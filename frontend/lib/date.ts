/**
 * 브라우저 시간대의 "YYYY-MM-DD" (날짜 입력 칸의 오늘 기본값).
 * toISOString()은 UTC라서 한국 시간 오전 9시 전에는 어제 날짜가 나온다.
 */
export function localDateString(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
