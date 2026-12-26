/** 가계부 화면의 표시 규칙 (화면과 무관한 순수 함수) */

/** 리포트가 다루는 달. 대상 달을 알 수 없는 예전 리포트만 만든 날짜로 정한다 */
export function reportMonth(report: { period?: string | null; generated_at: string }): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(report.period ?? '');
  if (match) return { year: Number(match[1]), month: Number(match[2]) };
  const made = new Date(report.generated_at);
  return { year: made.getFullYear(), month: made.getMonth() + 1 };
}

export function isReportOf(report: { period?: string | null; generated_at: string }, year: number, month: number): boolean {
  const target = reportMonth(report);
  return target.year === year && target.month === month;
}

/** 전월 대비 변화가 좋은 쪽인지. 수입은 늘면, 지출은 줄면 좋다 */
export function changeTone(pct: number, type: 'income' | 'expense'): 'good' | 'bad' | 'same' {
  if (pct === 0) return 'same';
  return (pct > 0) === (type === 'income') ? 'good' : 'bad';
}

/** 도넛 조각의 SVG 경로. 한 바퀴를 꽉 채우면 시작점과 끝점이 같아 그려지지 않으므로 아주 조금 덜 채운다 */
export function donutArc(cx: number, cy: number, r: number, ir: number, start: number, end: number): string {
  const e = Math.min(end, start + 2 * Math.PI - 0.001);
  const large = e - start > Math.PI ? 1 : 0;
  const { cos, sin } = Math;
  return [
    `M${cx + r * cos(start)},${cy + r * sin(start)}`,
    `A${r},${r},0,${large},1,${cx + r * cos(e)},${cy + r * sin(e)}`,
    `L${cx + ir * cos(e)},${cy + ir * sin(e)}`,
    `A${ir},${ir},0,${large},0,${cx + ir * cos(start)},${cy + ir * sin(start)}`,
    'Z',
  ].join(' ');
}
