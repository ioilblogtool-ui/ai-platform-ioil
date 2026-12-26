/** 리포트 기준의 표시 규칙 (화면과 무관한 순수 함수) */
export function formatPeriod({ from, to }: { from: string; to: string }): string {
  const text = (date: string) => date.replaceAll('-', '.');
  return from === to ? text(from) : `${text(from)} ~ ${text(to)}`;
}
