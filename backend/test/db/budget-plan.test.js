// 저축 목표와 카테고리 예산을 실제 DB(로컬 Supabase)에 쓰고 API로 읽는다. 테스트 사용자 A의 먼 미래 연도와 [aa-test] 카테고리만 쓰고 지운다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, USER_A } = require('../helpers/aa-env');

const YEAR = 2098;
const CATEGORY = '[aa-test] 가상 예산';

describe('가계부 목표·예산 on local DB', { skip: dbSkipReason }, () => {
  let db, A;
  const clean = async () => {
    await db.from('budget_savings_goals').delete().eq('user_id', USER_A).eq('year', YEAR);
    await db.from('budget_category_budgets').delete().eq('user_id', USER_A).eq('category', CATEGORY);
  };
  before(async () => {
    const { api } = require('../helpers/aa-api');
    db = require('../../lib/supabase');
    A = api((await getTokens()).A);
    await clean();
  });
  after(async () => { if (db) await clean(); });

  it('목표를 저장·수정하고 숫자로 돌려받는다', async () => {
    for (const annual_amount of [50_000_000, 60_000_000]) {
      const res = await A.put('/api/my-ai/budget/goal').send({ year: YEAR, annual_amount, month_amounts: { 2: 16_000_000 } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
    const { data } = (await A.get(`/api/my-ai/budget/goal?year=${YEAR}`)).body;
    assert.deepEqual([data.annual_amount, data.month_amounts, data.targets[0], data.targets[1]], [60_000_000, { 2: 16_000_000 }, 4_000_000, 16_000_000]);
    assert.equal((await A.get(`/api/my-ai/budget/yearly?year=${YEAR}`)).body.progress.annual_amount, 60_000_000);
    assert.equal((await A.del(`/api/my-ai/budget/goal/${YEAR}`)).status, 200);
    assert.equal((await A.get(`/api/my-ai/budget/goal?year=${YEAR}`)).body.data, null);
  });

  it('카테고리 예산을 저장하고 지운다', async () => {
    const save = (amount) => A.put('/api/my-ai/budget/category-budgets').send({ items: [{ category: CATEGORY, amount }] });
    await save(100_000);
    const res = await save(200_000);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.find((b) => b.category === CATEGORY).amount, 200_000);
    const { data } = (await A.get(`/api/my-ai/budget/overview?year=${YEAR}&month=1`)).body;
    assert.deepEqual(data.categories.find((c) => c.category === CATEGORY), { category: CATEGORY, spent: 0, budget: 200_000, source: 'set' });
    assert.ok(!(await save(null)).body.data.some((b) => b.category === CATEGORY));
  });
});
