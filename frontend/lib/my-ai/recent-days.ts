/** 오늘을 포함한 최근 days일의 기록. 날짜는 "YYYY-MM-DD", 앞날의 기록은 뺀다 */
export function withinDays<T extends { recorded_at: string }>(records: T[], today: string, days = 7): T[] {
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  const start = from.toISOString().slice(0, 10);
  return records.filter(r => r.recorded_at >= start && r.recorded_at <= today);
}

/** 기록이 있는 날짜 수. 하루에 여러 번 기록해도 1일로 센다 */
export function countDays(records: { recorded_at: string }[]): number {
  return new Set(records.map(r => r.recorded_at)).size;
}
