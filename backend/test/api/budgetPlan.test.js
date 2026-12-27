// 저축 목표·카테고리 예산 저장과 월별·연간 요약 API. 금액은 모두 가상이다.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');

const as = (user) => (method, url) => http(method, url).set(auth(user));
const [asA, asB] = [as(USERS.A), as(USERS.B)];
let n = 0;
const record = (user, recorded_at, record_type, category, amount, memo = null) => ({ id: `r${++n}`, user_id: user.id, recorded_at, record_type, category, amount, memo });

beforeEach(() => {
  supabase.reset(); resetDb();
  supabase.seed('budget_records', [
    ...['2025-01-31', '2025-02-28', '2025-03-31'].flatMap((d) => [record(USERS.A, d, 'income', '월급', 1000), record(USERS.A, d, 'expense', '식비', 400, '장보기')]),
    record(USERS.A, '2024-04-30', 'income', '월급', 77), record(USERS.A, '2024-03-31', 'income', '월급', 88),
    record(USERS.B, '2025-03-01', 'income', '월급', 999999),
  ]);
  supabase.seed('budget_fixed_items', [{ id: 'f1', user_id: USERS.A.id, record_type: 'expense', category: '식비', memo: '장보기', amount: 300, is_active: true }]);
});

test('저축 목표를 저장하고 고치고 지운다. 다른 사용자에게는 보이지 않는다', async () => {
  assert.equal((await asA('get', '/api/my-ai/budget/goal?year=2025')).body.data, null);
  const put = (body) => asA('put', '/api/my-ai/budget/goal').send(body);
  assert.equal((await put({ year: 2025, annual_amount: 12000, month_amounts: { 1: 6500 } })).body.data.targets[1], 500);
  await put({ year: 2025, annual_amount: 2400 });
  assert.equal(supabase.rows('budget_savings_goals').length, 1);
  const { data } = (await asA('get', '/api/my-ai/budget/goal?year=2025')).body;
  assert.deepEqual([data.annual_amount, data.month_amounts, data.targets[0]], [2400, {}, 200]);

  assert.equal((await asB('get', '/api/my-ai/budget/goal?year=2025')).body.data, null);
  await asB('delete', '/api/my-ai/budget/goal/2025');
  assert.equal(supabase.rows('budget_savings_goals').length, 1);

  for (const bad of [{}, { year: 2025, annual_amount: -1 }, { year: 2025, annual_amount: 10, month_amounts: { 1: 11 } }]) assert.equal((await put(bad)).status, 400);
  assert.equal((await asA('delete', '/api/my-ai/budget/goal/2025')).status, 200);
  assert.equal(supabase.rows('budget_savings_goals').length, 0);
});

test('연간 요약에 목표 대비 실적이 들어간다', async () => {
  await asA('put', '/api/my-ai/budget/goal').send({ year: 2025, annual_amount: 2400 });
  const { progress, total } = (await asA('get', '/api/my-ai/budget/yearly?year=2025')).body;
  assert.equal(total.balance, 1800);
  assert.deepEqual([progress.through, progress.saved, progress.planned, progress.gap, progress.achieved_rate], [3, 1800, 600, 1200, 75]);
});

test('월별 요약: 달 목표, 예산, 최근 12개월, 핵심 분석', async () => {
  await asA('put', '/api/my-ai/budget/goal').send({ year: 2025, annual_amount: 2400 });
  const overview = async (q = 'year=2025&month=3') => (await asA('get', `/api/my-ai/budget/overview?${q}`)).body.data;
  let data = await overview();
  assert.equal(data.target, 200);
  assert.deepEqual(data.composition, { income: 1000, expense: 400, fixed: 400, variable: 0, saving: 600 });
  assert.deepEqual(data.categories, [{ category: '식비', spent: 400, budget: 300, source: 'fixed' }]);
  assert.deepEqual([data.trend.length, data.trend[0].month, data.trend[0].income, data.trend[11].balance], [12, '2024-04', 77, 600]);
  assert.deepEqual(data.insights.map((i) => i.kind), ['change', 'over']);

  const save = (items) => asA('put', '/api/my-ai/budget/category-budgets').send({ items });
  assert.deepEqual((await save([{ category: ' 식비 ', amount: 500 }, { category: '여행', amount: 100 }])).body.data.map((b) => b.category).sort(), ['식비', '여행'].sort());
  data = await overview();
  assert.deepEqual(data.categories[0], { category: '식비', spent: 400, budget: 500, source: 'set' });
  await save([{ category: '식비', amount: null }]);
  assert.equal((await overview()).categories[0].source, 'fixed');
  for (const items of [undefined, [], [null], [{ category: '', amount: 1 }], [{ category: '식비', amount: '1' }], [{ category: '식비', amount: 1 }, { category: '식비 ', amount: 2 }]]) assert.equal((await save(items)).status, 400);

  // 앞날은 분석하지 않는다
  assert.deepEqual((await overview('year=2099&month=1')).insights, []);
});

test('목표를 읽지 못하면 목표가 없는 것처럼 보이지 않고 오류로 알린다', async () => {
  const realFrom = supabase.from;
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    if (table === 'budget_savings_goals') qb._execute = () => ({ data: null, error: { message: '읽기 실패' } });
    return qb;
  };
  const errorLog = console.error;
  console.error = () => {};
  try {
    for (const path of ['overview?year=2025&month=3', 'yearly?year=2025', 'goal?year=2025']) assert.equal((await asA('get', `/api/my-ai/budget/${path}`)).status, 500);
  } finally { supabase.from = realFrom; console.error = errorLog; }
});
