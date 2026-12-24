// 연간 자산 요약 계산. 순수 함수 (런타임 import 없음, Node 테스트 대상: test/my-ai/year-summary.test.mjs)

export type SnapshotLike = { snapshot_date: string; net_worth: unknown; total_assets?: unknown; total_debt?: unknown };

export type YearMonth = {
  month: number;           // 1~12
  date: string;            // 그 달의 마지막 스냅샷 날짜
  netWorth: number;
  change: number | null;   // 바로 앞 기록과의 차이. 비교할 기록이 없으면 null
  gapMonths: number;       // 앞 기록과 몇 달 떨어졌는지 (1이면 지난달)
};

export type YearSummary = {
  base: { date: string; netWorth: number };
  /** 기준이 지난해까지의 마지막 기록이면 true, 그런 기록이 없어 올해 첫 기록을 쓰면 false */
  baseIsPriorYear: boolean;
  end: { date: string; netWorth: number };
  /** 기록이 하나뿐이라 비교할 수 없으면 세 값 모두 null */
  change: number | null;
  assetChange: number | null;
  debtChange: number | null;
  /** 기준 순자산이 0 이하면 비율이 뜻이 없어 null */
  changePct: number | null;
  months: YearMonth[];     // 기록이 있는 달만, 1월부터
};

const num = (v: unknown) => Number(v) || 0;
const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));

/** 그 해에 기록이 없으면 null. 월별 변화를 모두 더하면 연간 변화와 같다 */
export function yearSummary(snapshots: readonly SnapshotLike[], year: number): YearSummary | null {
  const sorted = [...snapshots].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date));
  const inYear = sorted.filter(s => Number(s.snapshot_date.slice(0, 4)) === year);
  if (inYear.length === 0) return null;

  const prior = sorted.filter(s => Number(s.snapshot_date.slice(0, 4)) < year).at(-1);
  const base = prior ?? inYear[0];
  const end = inYear[inYear.length - 1];
  const comparable = base !== end;
  const diff = (key: 'net_worth' | 'total_assets' | 'total_debt') => (comparable ? num(end[key]) - num(base[key]) : null);
  const change = diff('net_worth');

  const lastOfMonth = new Map<number, SnapshotLike>();
  for (const s of inYear) lastOfMonth.set(Number(s.snapshot_date.slice(5, 7)), s);

  let prev = base;
  const months = [...lastOfMonth].map(([month, s]) => {
    const row: YearMonth = {
      month, date: s.snapshot_date, netWorth: num(s.net_worth),
      change: s === prev ? null : num(s.net_worth) - num(prev.net_worth),
      gapMonths: monthIndex(s.snapshot_date) - monthIndex(prev.snapshot_date),
    };
    prev = s;
    return row;
  });

  return {
    base: { date: base.snapshot_date, netWorth: num(base.net_worth) },
    baseIsPriorYear: prior !== undefined,
    end: { date: end.snapshot_date, netWorth: num(end.net_worth) },
    change,
    assetChange: diff('total_assets'),
    debtChange: diff('total_debt'),
    changePct: change !== null && num(base.net_worth) > 0 ? (change / num(base.net_worth)) * 100 : null,
    months,
  };
}
