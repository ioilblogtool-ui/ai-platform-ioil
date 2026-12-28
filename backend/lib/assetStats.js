// 자산 기록(스냅샷)의 증감률 계산. 자산 화면(/snapshots/stats)과 AI 자산 리포트가 같은 숫자를 쓰도록 한 곳에 둔다.
// 부채 유형. 금액은 양수로 저장하고 순자산에서 뺀다. frontend/lib/my-ai/net-worth.ts와 같아야 한다
const DEBT_TYPES = ['loan_mortgage', 'loan_credit', 'loan_minus', 'debt'];
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;

/** 순자산 증감률(%). 기준 금액이 0 이하이면 비율에 뜻이 없어 null */
function growthRate(current, base) {
  const from = Number(base);
  return from > 0 ? ((Number(current) - from) / from) * 100 : null;
}

/** 스냅샷 전체(순서 무관) → 최신·직전·최초 기록과 증감률. 기록이 없으면 null */
function assetStats(snapshots) {
  if (!snapshots?.length) return null;
  const sorted = [...snapshots].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date));
  const first = sorted[0];
  const latest = sorted.at(-1);
  const prev = sorted.at(-2) ?? null;

  // 전년 동월: 기록 간격이 일정하지 않으므로 개수가 아니라 날짜로 찾는다. 그 달 기록이 없으면 비교하지 않는다
  const lastYearMonth = `${Number(latest.snapshot_date.slice(0, 4)) - 1}${latest.snapshot_date.slice(4, 7)}`;
  const lastYear = sorted.filter(s => s.snapshot_date.startsWith(lastYearMonth)).at(-1) ?? null;

  const current = Number(latest.net_worth);
  const start = Number(first.net_worth);
  const years = (new Date(latest.snapshot_date) - new Date(first.snapshot_date)) / YEAR_MS;

  return {
    first, latest, prev, lastYear,
    count: sorted.length,
    mom: prev && growthRate(current, prev.net_worth),
    yoy: lastYear && growthRate(current, lastYear.net_worth),
    cagr: years >= 0.1 && start > 0 && current > 0 ? (Math.pow(current / start, 1 / years) - 1) * 100 : null,
    totalGain: current - start,
    totalGainPct: growthRate(current, start),
  };
}

module.exports = { DEBT_TYPES, assetStats, growthRate };
