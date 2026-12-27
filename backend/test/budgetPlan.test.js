// 가계부의 저축 목표·예산·핵심 분석 계산 (lib/budgetPlan.js). 금액은 모두 가상이다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shiftMonth, readGoal, monthTargets, yearProgress, composition, categoryStatus, insights } = require('../lib/budgetPlan');

const spend = (category, memo, amount, extra) => ({ record_type: 'expense', category, memo, amount, ...extra });
const earn = (amount) => ({ record_type: 'income', category: '월급', memo: null, amount });
const total = (list) => list.reduce((a, b) => a + b, 0);

test('달 옮기기는 해를 넘어간다', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-12', -11), '2026-01');
});

test('월별 목표: 정한 달은 그대로, 나머지는 고르게 나누고 합은 연간 목표와 같다', () => {
  const targets = monthTargets({ annual_amount: 1000, month_amounts: { 2: 300 } });
  assert.equal(targets[1], 300);
  assert.equal(targets[0], 63);
  assert.equal(targets[11], 70);
  assert.equal(total(targets), 1000);
  const full = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i]));
  assert.equal(total(monthTargets({ annual_amount: 66, month_amounts: full })), 66);
});

test('목표 입력: 잘못된 값은 이유를 알린다', () => {
  assert.deepEqual(readGoal({ year: 2027, annual_amount: 100 }).goal, { year: 2027, annual_amount: 100, month_amounts: {} });
  const twelve = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 1]));
  for (const bad of [
    { year: '2027', annual_amount: 100 }, { year: 2027, annual_amount: 0 }, { year: 2027, annual_amount: 1.5 }, { year: 2027 },
    { year: 2027, annual_amount: 100, month_amounts: [] }, { year: 2027, annual_amount: 100, month_amounts: { 13: 1 } },
    { year: 2027, annual_amount: 100, month_amounts: { 1: -1 } }, { year: 2027, annual_amount: 100, month_amounts: { 1: 101 } },
    { year: 2027, annual_amount: 100, month_amounts: twelve },
  ]) assert.ok(readGoal(bad).error, JSON.stringify(bad));
});

test('연간 실적: 이번 달까지만 세고, 계획과 견주고, 남은 달에 필요한 금액을 구한다', () => {
  const months = Array.from({ length: 12 }, () => ({ income: 0, expense: 0 }));
  for (const i of [0, 1, 2]) months[i] = { income: 300, expense: 200 };
  months[5] = { income: 9999, expense: 0 }; // 앞날로 적은 내역
  const goal = { annual_amount: 2400, month_amounts: {} };
  const p = yearProgress({ year: 2027, months, goal, today: '2027-03-20' });
  assert.deepEqual([p.through, p.provisional, p.saved, p.planned, p.gap], [3, true, 300, 600, -300]);
  assert.equal(p.achieved_rate, 12.5);
  assert.equal(p.needed_per_month, Math.ceil(2100 / 9));
  assert.equal(p.forecast, 1200);
  assert.ok(Math.abs(p.savings_rate - 33.333) < 0.01);

  // 새 달이 시작됐지만 아직 내역이 없으면 지난달까지로 견준다
  assert.deepEqual([4].map((m) => yearProgress({ year: 2027, months, goal, today: `2027-0${m}-02` })).map((x) => [x.through, x.provisional, x.gap]), [[3, false, -300]]);
  // 끝난 해는 남은 달이 없고, 아직 오지 않은 해는 실적이 없다
  assert.equal(yearProgress({ year: 2026, months: months.map(() => ({ income: 2, expense: 1 })), goal, today: '2027-03-20' }).needed_per_month, null);
  const future = yearProgress({ year: 2028, months, goal, today: '2027-03-20' });
  assert.deepEqual([future.through, future.saved, future.gap, future.forecast, future.needed_per_month], [0, 0, null, null, 200]);
  // 목표가 없어도 실적과 예상은 나온다
  const none = yearProgress({ year: 2027, months, goal: null, today: '2027-03-20' });
  assert.deepEqual([none.saved, none.targets, none.gap, none.achieved_rate, none.needed_per_month], [300, null, null, null, null]);
});

test('구성: 직전 두 달에 모두 있던 지출과 고정비 적용으로 넣은 지출이 고정비다', () => {
  const month = [spend('주거', '대출', 100), spend('여행', '숙소', 50)];
  const now = [earn(500), spend('주거', '대출', 100), spend('여행', '숙소', 50), spend('식비', '장보기', 30), spend('보험', '새 보험', 20, { fixed_item_id: 'f' })];
  assert.deepEqual(composition(now, [month, [spend('주거', '대출', 90)], []]), { income: 500, expense: 200, fixed: 120, variable: 80, saving: 300 });
  assert.equal(composition(now, []).fixed, 20);
});

test('예산: 정한 예산이 먼저이고, 없으면 켜 둔 고정비의 합이다', () => {
  const rows = categoryStatus(
    [spend('식비', 'a', 70), spend('취미', 'b', 10), earn(5)],
    [{ category: '식비', amount: 50 }],
    [spend('식비', 'x', 999, { is_active: true }), spend('주거', 'y', 40, { is_active: true }), spend('주거', 'z', 40, { is_active: false })],
  );
  assert.deepEqual(rows, [
    { category: '식비', spent: 70, budget: 50, source: 'set' },
    { category: '취미', spent: 10, budget: null, source: null },
    { category: '주거', spent: 0, budget: 40, source: 'fixed' },
  ]);
});

const analyze = (records, previous, budgets = [], provisional = false) =>
  insights({ records, previous, categories: categoryStatus(records, budgets, []), provisional });

test('핵심 분석: 전월 대비, 예산 초과, 빠진 반복 지출을 알린다', () => {
  const before = [spend('교육', '어린이집', 500_000), spend('주거', '대출', 700_000), spend('문화', '외식', 200_000)];
  const found = analyze([spend('주거', '대출', 700_000), spend('문화', '외식', 300_000)], [before, before, before], [{ category: '문화', amount: 100_000 }], true);
  assert.deepEqual(found.map((f) => [f.kind, f.tone, f.text]), [
    ['change', 'good', '전월보다 지출 40만원 감소 (교육 50만원 감소)'],
    ['over', 'bad', '문화 예산보다 20만원 초과'],
    ['missing', 'check', '매달 있던 어린이집 50만원이 아직 없습니다'],
  ]);
});

test('핵심 분석: 이름만 바뀐 지출은 빠졌다고 하지 않고, 자료가 없으면 비운다', () => {
  const before = [spend('주거', '담보대출 24회차', 700_000)];
  assert.deepEqual(analyze([spend('주거', '대출', 700_000)], [before, before, before]).map((f) => f.kind), ['change']);
  assert.deepEqual(analyze([], [before, before, before]), []);
  assert.deepEqual(analyze([spend('주거', '대출', 700_000)], [[], [], []]), []);
});

test('핵심 분석: 3개월 평균보다 크게 늘어난 카테고리를 알린다. 작은 금액은 넘긴다', () => {
  const before = [spend('의료', '병원', 100_000), spend('간식', '과자', 1_000)];
  const texts = analyze([spend('의료', '수술', 400_000), spend('간식', '과자', 9_000)], [before, before, before]).map((f) => f.text);
  assert.ok(texts.includes('의료 지출이 최근 3개월 평균보다 30만원 많습니다'));
  assert.ok(!texts.some((t) => t.startsWith('간식')));
});
