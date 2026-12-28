// GET /api/my-ai/home: 켜 둔 모듈의 자기 데이터만 모으고, 한 모듈이 실패해도 나머지는 보낸다
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls } = require('../helpers/testApp');
const { seedUser } = require('../helpers/fixtures');
const { kstDate } = require('../../lib/kst');
const { recentRange } = require('../../lib/reportBasis');

const uid = USERS.A.id;
const daysAgo = (n) => recentRange(kstDate(), n + 1).from;
const realFrom = supabase.from;
const turnOn = (...keys) => supabase.seed('user_modules', keys.map((k) => ({ id: `m-${k}`, user_id: uid, module_key: k, is_active: true })));
const get = async () => {
  const res = await http('get', '/api/my-ai/home').set(auth(USERS.A));
  assert.equal(res.status, 200, res.text);
  return res.body.data;
};
const group = (data, kind) => data.groups.find((g) => g.kind === kind);

beforeEach(resetDb);
afterEach(() => { supabase.from = realFrom; });

test('켜 둔 모듈만 모으고 남의 자료는 섞이지 않는다', async () => {
  seedUser('A'); seedUser('B');
  const data = await get();
  assert.equal(data.numbers.netWorth.value, 100);
  assert.equal(data.numbers.month, null);   // 가계부는 켜지 않았다
  assert.deepEqual(data.failed, []);
  assert.ok(!JSON.stringify(data).includes('B 소유'));
  assert.equal(claudeCalls.length, 0);
});

test('확인할 일과 이번 달 숫자를 모은다. 앞날 기록은 마지막 기록으로 보지 않는다', async () => {
  turnOn('budget', 'learning', 'parenting', 'news');
  supabase.seed('budget_records', [
    { id: 'b1', user_id: uid, record_type: 'expense', category: '식비', amount: 300, recorded_at: kstDate() },
    { id: 'b2', user_id: USERS.B.id, record_type: 'expense', category: '식비', amount: 9999, recorded_at: kstDate() },
  ]);
  supabase.seed('budget_category_budgets', [{ user_id: uid, category: '식비', amount: 100 }]);
  supabase.seed('user_module_records', [
    { id: 'l1', user_id: uid, module_key: 'learning', recorded_at: daysAgo(9) },
    { id: 'l2', user_id: uid, module_key: 'learning', recorded_at: daysAgo(-3) },
    { id: 'h1', user_id: uid, module_key: 'health', recorded_at: daysAgo(1) },
  ]);
  supabase.seed('parenting_records', [{ id: 'p1', user_id: uid, record_type: 'daily', recorded_at: daysAgo(2) }]);
  const data = await get();
  assert.deepEqual(group(data, 'budget_over').items, [{ category: '식비', over: 200, count: 1 }]);
  assert.deepEqual(data.groups.filter((g) => g.kind === 'record_gap').flatMap((g) => g.items), [{ module: 'learning', last: daysAgo(9), days: 9 }]);
  assert.deepEqual(data.numbers.month, { income: 0, expense: 300, saving: -300, target: null, budget: { total: 100, spent: 300 } });
  assert.deepEqual(data.trends.budget.at(-1), { month: kstDate().slice(0, 7), income: 0, expense: 300, balance: -300 });
  // 켜지 않은 건강은 없고, 기록이 없는 뉴스는 null이다
  assert.deepEqual(data.widgets, { learning: { minutes: 0, days: 0, before: 0 }, parenting: { recent: 1, last: { date: daysAgo(2), title: '' } }, news: null });
});

test('한 모듈을 읽지 못하면 그 모듈만 failed에 넣는다', async (t) => {
  t.mock.method(console, 'error', () => {});
  turnOn('assets', 'budget');
  supabase.from = (table) => {
    if (table === 'user_asset_snapshots') throw new Error('연결 끊김');
    return realFrom.call(supabase, table);
  };
  const data = await get();
  assert.deepEqual(data.failed, ['assets']);
  assert.equal(data.numbers.netWorth, null);
  assert.equal(data.numbers.month.expense, 0);
});

test('모든 모듈을 켜도 자기 자료로만 위젯을 만든다', async () => {
  seedUser('A'); seedUser('B');
  turnOn('budget', 'realestate', 'portfolio', 'parenting', 'health', 'career', 'learning', 'news', 'recruit');
  const data = await get();
  assert.deepEqual(data.failed, []);
  assert.deepEqual(Object.keys(data.widgets).sort(), ['career', 'health', 'learning', 'news', 'parenting', 'portfolio', 'realestate', 'recruit']);
  assert.equal(data.widgets.realestate.count, 1);
  assert.ok(!JSON.stringify(data).includes('B 소유'));
});
