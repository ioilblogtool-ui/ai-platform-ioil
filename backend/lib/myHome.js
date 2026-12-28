// 나만의 AI 홈의 '확인할 일'과 숫자를 고르는 규칙. AI와 DB를 부르지 않는 순수 함수 (조회는 routes/my-ai/home.js)
const { DEBT_TYPES, growthRate } = require('./assetStats');
const { composition, monthTargets, shiftMonth } = require('./budgetPlan');
const { portfolioSummary, recentRange } = require('./reportBasis');

const MONTH_END_DAYS = 5;  // 월말 며칠 전부터 이번 달 자산 정산을 알릴지
/**
 * 마지막 기록에서 며칠이 지나면 알리고, 며칠이 넘으면 그만 쓰는 것으로 보고 알리지 않을지.
 * 시작 날짜는 리포트가 읽는 기간과 같다 (이때부터 리포트를 만들 자료가 없다)
 */
const GAPS = { budget: [7, 60], learning: [7, 60], health: [7, 60], parenting: [7, 60], career: [30, 180] };

const TREND_MONTHS = { assets: 12, budget: 6 };

const sum = (list, pick) => list.reduce((total, x) => total + (Number(pick(x)) || 0), 0);
const countDays = (records) => new Set(records.map((r) => r.recorded_at.slice(0, 10))).size;
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
const one = (kind, item) => ({ kind, total: item ? 1 : 0, items: item ? [item] : [] });

/** 자산 스냅샷을 넣을 때인지. 한 번도 넣지 않았으면 알리지 않는다 */
function snapshotDue(latestDate, today) {
  const thisMonth = today.slice(0, 7);
  const latest = latestDate?.slice(0, 7);
  if (!latest || latest >= thisMonth) return one('snapshot_due');
  const [year, month, day] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > lastDay - MONTH_END_DAYS) return one('snapshot_due', { month: thisMonth, last: latestDate, closing: true });
  const lastMonth = shiftMonth(thisMonth, -1);
  return one('snapshot_due', latest < lastMonth && { month: lastMonth, last: latestDate, closing: false });
}

/** 정한 기간 동안 기록이 없는 모듈. lastDates: { 모듈: 마지막 기록 날짜 | null } */
function recordGaps(lastDates, today) {
  const items = Object.entries(lastDates)
    .map(([module, last]) => ({ module, last, days: last ? daysBetween(last, today) : -1 }))
    .filter(({ module, days }) => days >= GAPS[module][0] && days <= GAPS[module][1])
    .sort((a, b) => b.days - a.days);
  return { kind: 'record_gap', total: items.length, items };
}

/** 이번 달 예산을 넘긴 카테고리. 많이 넘긴 순서로 한 줄에 묶는다. categories: budgetPlan의 categoryStatus() */
function budgetOver(categories) {
  const over = categories
    .filter((c) => c.budget !== null && c.spent > c.budget)
    .map((c) => ({ category: c.category, over: c.spent - c.budget }))
    .sort((a, b) => b.over - a.over);
  return one('budget_over', over.length && { ...over[0], count: over.length });
}

/** 이번 달 수입·지출과 저축 가능액, 그달 목표. budget은 예산이 있는 카테고리의 예산 합과 거기에 쓴 금액이다 */
function monthNumbers(records, goal, today, categories = []) {
  const { income, expense, saving } = composition(records, []);
  const budgeted = categories.filter((c) => c.budget > 0);
  return {
    income, expense, saving,
    target: goal ? monthTargets(goal)[Number(today.slice(5, 7)) - 1] : null,
    budget: budgeted.length ? { total: sum(budgeted, (c) => c.budget), spent: sum(budgeted, (c) => c.spent) } : null,
  };
}

/** 마지막 스냅샷의 달까지 12달의 순자산. 달마다 마지막 스냅샷을 쓰고, 없는 달은 null */
function assetTrend(snapshots) {
  const byMonth = new Map();
  for (const s of [...snapshots].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))) byMonth.set(s.snapshot_date.slice(0, 7), Number(s.net_worth) || 0);
  if (byMonth.size < 2) return [];
  const last = [...byMonth.keys()].at(-1);
  const months = Array.from({ length: TREND_MONTHS.assets }, (_, i) => shiftMonth(last, i + 1 - TREND_MONTHS.assets));
  const first = months.findIndex((m) => byMonth.has(m));
  return months.slice(first).map((month) => ({ month, value: byMonth.get(month) ?? null }));
}

/** 이번 달까지 여섯 달의 수입·지출·저축 가능액 */
function budgetTrend(records, today) {
  return Array.from({ length: TREND_MONTHS.budget }, (_, i) => {
    const month = shiftMonth(today.slice(0, 7), i + 1 - TREND_MONTHS.budget);
    const { income, expense, saving } = composition(records.filter((r) => r.recorded_at.startsWith(month)), []);
    return { month, income, expense, balance: saving };
  });
}

/** 최근 7일 학습 시간과 그 앞 7일. records: 최근 14일 */
function learningWidget(records, today) {
  const { from } = recentRange(today, 7);
  const recent = records.filter((r) => r.recorded_at >= from);
  const minutes = (list) => sum(list, (r) => r.data?.study_min);
  return { minutes: minutes(recent), days: countDays(recent), before: minutes(records.filter((r) => r.recorded_at < from)) };
}

/** 최근 7일 운동한 날, 평균 수면, 마지막 체중. records: 최근 7일 */
function healthWidget(records) {
  const sleeps = records.filter((r) => Number(r.data?.sleep) > 0);
  const weighed = records.filter((r) => Number(r.data?.weight) > 0).sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))[0];
  return {
    exerciseDays: countDays(records.filter((r) => Number(r.data?.exercise_min) > 0)),
    sleep: sleeps.length ? sum(sleeps, (r) => r.data.sleep) / sleeps.length : null,
    weight: weighed ? Number(weighed.data.weight) : null,
  };
}

/** 보유 종목의 평가액과 수익률(%). 현재가는 직접 적은 값이다 */
function portfolioWidget(records) {
  if (!records.length) return null;
  const { holdings, cost, value } = portfolioSummary(records);
  return { count: holdings.length, value, profit: value - cost, rate: growthRate(value, cost) };
}

/** 관심 단지 수와, 매매가 가장 최근에 있던 단지의 마지막 매매 */
function realestateWidget(watches) {
  if (!watches.length) return null;
  const [latest] = watches.filter((w) => w.summary.lastSale).sort((a, b) => b.summary.lastSale.date.localeCompare(a.summary.lastSale.date));
  return { count: watches.length, sale: latest ? { name: latest.name, price: latest.summary.lastSale.price, date: latest.summary.lastSale.date } : null };
}

/**
 * 순자산. 자산 화면과 같게 가장 최근 스냅샷을 쓰고, 하나도 없을 때만 자산 항목을 더한다 (이때 date는 null).
 * @param snapshots 최신순. mom은 바로 앞 스냅샷과 비교한 증감률(%)
 */
function netWorth(snapshots, assets) {
  const [latest, prev] = snapshots;
  if (latest) return { value: Number(latest.net_worth) || 0, date: latest.snapshot_date, mom: prev ? growthRate(latest.net_worth, prev.net_worth) : null };
  const value = assets.reduce((sum, a) => sum + (DEBT_TYPES.includes(a.asset_type) ? -1 : 1) * (Number(a.amount) || 0), 0);
  return { value, date: null, mom: null };
}

/** 올해 자산 목표의 달성률. 이루었는지는 저장된 달성 표시(syncAssetGoals)를 따른다 */
function goalProgress(goals, current, today) {
  const goal = goals.find((g) => g.goal_type === 'annual' && g.target_year === Number(today.slice(0, 4)));
  if (!goal || !(Number(goal.target_amount) > 0)) return null;
  const target = Number(goal.target_amount);
  return { name: goal.name, target, rate: Math.max(0, (current / target) * 100), achieved: Boolean(goal.is_achieved) };
}

/** 관심 단지에 최근 7일 동안 새로 확인된 거래 */
function newTrades(watches) {
  const fresh = watches.filter((w) => w.summary.newTrades > 0);
  const count = fresh.reduce((sum, w) => sum + w.summary.newTrades, 0);
  return one('apt_new', count && { count, title: fresh[0].name, more: fresh.length - 1 });
}

module.exports = {
  GAPS, TREND_MONTHS, snapshotDue, recordGaps, budgetOver, monthNumbers, netWorth, goalProgress, newTrades,
  assetTrend, budgetTrend, learningWidget, healthWidget, portfolioWidget, realestateWidget,
};
