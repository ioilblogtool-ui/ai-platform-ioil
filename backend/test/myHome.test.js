// 나만의 AI 홈에 무엇을 언제 보일지 (lib/myHome.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { categoryStatus } = require('../lib/budgetPlan');
const {
  snapshotDue, recordGaps, budgetOver, monthNumbers, netWorth, goalProgress, newTrades,
  assetTrend, budgetTrend, learningWidget, healthWidget, portfolioWidget, realestateWidget,
} = require('../lib/myHome');

test('자산 스냅샷: 지난달 것이 없거나 월말 닷새 안이면 알린다', () => {
  const due = (last, today) => snapshotDue(last, today).items[0];
  assert.equal(due('2026-12-02', '2026-12-31'), undefined);
  assert.equal(due('2026-11-30', '2026-12-26'), undefined);
  assert.deepEqual(due('2026-11-30', '2026-12-27'), { month: '2026-12', last: '2026-11-30', closing: true });
  assert.deepEqual(due('2026-10-31', '2026-12-10'), { month: '2026-11', last: '2026-10-31', closing: false });
  assert.deepEqual(due('2025-11-30', '2026-01-10'), { month: '2025-12', last: '2025-11-30', closing: false });
  assert.equal(due('2026-01-31', '2026-02-24')?.closing, true);  // 28일까지인 달
  assert.equal(due(undefined, '2026-12-31'), undefined);         // 한 번도 넣지 않았으면 알리지 않는다
});

test('끊긴 기록: 7일(커리어 30일)부터 알리고, 오래 안 쓴 모듈은 알리지 않는다', () => {
  const days = (module, last) => recordGaps({ [module]: last }, '2026-12-28').items[0]?.days;
  assert.equal(days('learning', '2026-12-22'), undefined);
  assert.equal(days('learning', '2026-12-21'), 7);
  assert.equal(days('learning', '2026-10-29'), 60);
  assert.equal(days('learning', '2026-10-28'), undefined);
  assert.equal(days('career', '2026-11-29'), undefined);
  assert.equal(days('career', '2026-11-28'), 30);
  assert.equal(days('health', null), undefined);
});

test('예산 초과는 가장 많이 넘긴 카테고리로 묶고, 딱 맞으면 알리지 않는다', () => {
  const spent = (category, amount) => ({ record_type: 'expense', category, amount });
  const budgets = [{ category: '식비', amount: 100 }, { category: '교통', amount: 50 }, { category: '의류', amount: 10 }];
  const over = (records) => budgetOver(categoryStatus(records, budgets, []));
  assert.deepEqual(over([spent('식비', 130), spent('교통', 100), spent('의류', 10)]).items, [{ category: '교통', over: 50, count: 2 }]);
  assert.equal(over([spent('의류', 10)]).total, 0);
});

test('이번 달 저축과 그달 목표', () => {
  const records = [{ record_type: 'income', amount: '300' }, { record_type: 'expense', category: '식비', amount: 100 }];
  assert.deepEqual(monthNumbers(records, null, '2026-12-28'), { income: 300, expense: 100, saving: 200, target: null, budget: null });
  // 예산을 정하지 않은 카테고리의 지출은 예산 사용률에 넣지 않는다
  const categories = [{ category: '식비', spent: 100, budget: 400 }, { category: '의류', spent: 50, budget: null }];
  assert.deepEqual(monthNumbers(records, null, '2026-12-28', categories).budget, { total: 400, spent: 100 });
  assert.equal(monthNumbers(records, { annual_amount: 1200, month_amounts: { 12: 500 } }, '2026-12-28').target, 500);
});

test('순자산은 마지막 스냅샷을 쓰고, 하나도 없을 때만 항목을 더한다', () => {
  const assets = [{ asset_type: 'cash', amount: '1000' }, ...['loan_mortgage', 'loan_credit', 'loan_minus', 'debt'].map((asset_type) => ({ asset_type, amount: 100 })), { asset_type: 'gold', amount: null }];
  assert.deepEqual(netWorth([], assets), { value: 600, date: null, mom: null });
  assert.deepEqual(netWorth([{ snapshot_date: '2026-11-30', net_worth: '110' }, { snapshot_date: '2026-10-31', net_worth: 100 }], assets), { value: 110, date: '2026-11-30', mom: 10 });
  assert.equal(netWorth([{ snapshot_date: '2026-11-30', net_worth: 0 }], assets).value, 0);
});

test('자산 목표는 올해 연간 목표만 본다', () => {
  const goal = (over) => ({ goal_type: 'annual', name: '올해', target_amount: '200', target_year: 2026, is_achieved: false, ...over });
  assert.deepEqual(goalProgress([goal({ target_year: 2025 }), goal()], 150, '2026-12-28'), { name: '올해', target: 200, rate: 75, achieved: false });
  assert.equal(goalProgress([goal({ goal_type: 'longterm' })], 150, '2026-12-28'), null);
  assert.equal(goalProgress([goal()], -50, '2026-12-28').rate, 0);
});

test('관심 단지의 새 거래를 한 줄로 묶는다', () => {
  const watch = (name, n) => ({ name, summary: { newTrades: n } });
  assert.deepEqual(newTrades([watch('가', 0), watch('나', 2), watch('다', 1)]).items, [{ count: 3, title: '나', more: 1 }]);
  assert.equal(newTrades([watch('가', 0)]).total, 0);
});

test('자산 추이: 달마다 마지막 스냅샷, 빠진 달은 null, 기록이 한 달뿐이면 그리지 않는다', () => {
  const snap = (snapshot_date, net_worth) => ({ snapshot_date, net_worth });
  assert.deepEqual(assetTrend([snap('2026-11-30', '40'), snap('2026-11-01', 30), snap('2026-09-30', 20)]), [
    { month: '2026-09', value: 20 }, { month: '2026-10', value: null }, { month: '2026-11', value: 40 },
  ]);
  assert.deepEqual(assetTrend([snap('2026-11-30', 1), snap('2026-11-01', 1)]), []);
  assert.equal(assetTrend(Array.from({ length: 20 }, (_, i) => snap(`20${25 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-28`, i))).length, 12);
});

test('가계부 추이는 이번 달까지 여섯 달이다', () => {
  const trend = budgetTrend([{ record_type: 'income', amount: 10, recorded_at: '2026-01-05' }, { record_type: 'expense', category: '식비', amount: 4, recorded_at: '2026-01-06' }, { record_type: 'income', amount: 9, recorded_at: '2025-08-31' }], '2026-01-28');
  assert.deepEqual(trend.map((m) => m.month), ['2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01']);
  assert.deepEqual(trend.at(-1), { month: '2026-01', income: 10, expense: 4, balance: 6 });
  assert.equal(trend[0].income, 9);
});

test('학습·건강 위젯은 최근 7일을 센다', () => {
  const r = (recorded_at, data) => ({ recorded_at, data });
  assert.deepEqual(learningWidget([r('2026-12-28', { study_min: 30 }), r('2026-12-22', { study_min: '40' }), r('2026-12-22', {}), r('2026-12-21', { study_min: 90 })], '2026-12-28'), { minutes: 70, days: 2, before: 90 });
  assert.deepEqual(healthWidget([r('2026-12-27', { exercise_min: 30, sleep: 6 }), r('2026-12-27', { exercise_min: 10, weight: 71 }), r('2026-12-28', { sleep: 8, weight: '70.5' })]), { exerciseDays: 1, sleep: 7, weight: 70.5 });
  assert.deepEqual(healthWidget([]), { exerciseDays: 0, sleep: null, weight: null });
});

test('투자·부동산 위젯', () => {
  const holding = (qty, avg_price, cur_price) => ({ recorded_at: '2026-12-01', data: { qty, avg_price, cur_price } });
  assert.deepEqual(portfolioWidget([holding(2, 100, 120), holding(1, 100, 90)]), { count: 2, value: 330, profit: 30, rate: 10 });
  assert.equal(portfolioWidget([]), null);
  const watch = (name, lastSale) => ({ name, summary: { lastSale } });
  assert.deepEqual(realestateWidget([watch('가', { price: 1, date: '2026-10-01' }), watch('나', { price: 2, date: '2026-12-01' }), watch('다', null)]), { count: 3, sale: { name: '나', price: 2, date: '2026-12-01' } });
  assert.deepEqual(realestateWidget([watch('다', null)]), { count: 1, sale: null });
});
