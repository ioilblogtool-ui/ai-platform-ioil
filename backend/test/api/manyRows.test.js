// Supabase는 한 번에 1000행만 돌려준다. 합계와 목록이 그 뒤의 행도 세는지, 자산 리포트가 맞는 숫자를 쓰는지 확인한다.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { seedUser } = require('../helpers/fixtures');

const N = 1005;
const asA = (method, url) => http(method, url).set(auth(USERS.A));
const many = (table, build) => supabase.seed(table, Array.from({ length: N }, (_, i) => ({
  id: `many-${String(i).padStart(5, '0')}`, user_id: USERS.A.id, ...build(i),
})));

beforeEach(() => { resetDb(); seedUser('A'); seedUser('B'); });

test('가계부: 연간·전년 비교·목록 합계', async () => {
  many('budget_records', () => ({ record_type: 'expense', amount: 1, recorded_at: '2020-03-10' }));
  assert.equal((await asA('get', '/api/my-ai/budget/yearly?year=2020')).body.total.expense, N);
  assert.equal((await asA('get', '/api/my-ai/budget/compare?year=2021&month=3')).body.lastYear.expense, N);
  const list = (await asA('get', '/api/my-ai/budget?year=2020&month=3')).body;
  assert.equal(list.data.length, N);
  assert.equal(list.summary.expense, N);
});

test('대화: 긴 대화의 최근 메시지와 토큰 합계 (남의 것은 세지 않는다)', async () => {
  const conversation = (user) => supabase.rows('conversations').find(c => c.user_id === user.id).id;
  const mine = conversation(USERS.A);
  const statsBefore = (await asA('get', '/api/conversations/stats')).body.total_tokens;
  many('messages', i => ({
    conversation_id: mine, role: 'user', content: `${i}`, tokens_used: 1,
    created_at: new Date(Date.UTC(2030, 0, 1, 0, 0, i)).toISOString(),
  }));
  supabase.seed('messages', [{ id: 'other', conversation_id: conversation(USERS.B), role: 'user', content: 'B', tokens_used: 9999 }]);
  const messages = (await asA('get', `/api/conversations/${mine}/messages`)).body;
  assert.equal(messages.length, N + 1);
  assert.ok(messages.some(m => m.content === String(N - 1)));
  assert.equal((await asA('get', '/api/conversations/stats')).body.total_tokens, statsBefore + N);
});

test('자산 기록: 개수를 주지 않으면 전체를 최신순으로, 주면 그만큼만', async () => {
  many('user_asset_snapshots', i => ({ snapshot_date: new Date(Date.UTC(2010, 0, 1 + i)).toISOString().slice(0, 10), net_worth: i }));
  const dates = async (query) => (await asA('get', `/api/my-ai/snapshots${query}`)).body.data.map(s => s.snapshot_date);
  const all = await dates('?to=2019-12-31');
  assert.equal(all.length, N);
  assert.deepEqual(all, [...all].sort().reverse());
  assert.deepEqual(await dates('?to=2019-12-31&limit=2'), all.slice(0, 2));
});

test('건강·학습 기록: 개수를 주지 않으면 전체를 최신순으로, 주면 그만큼만 (남의 것은 빼고)', async () => {
  many('user_module_records', i => ({ module_key: 'learning', record_type: i % 2 ? '영어' : '수학', recorded_at: new Date(Date.UTC(2010, 0, 1 + i)).toISOString().slice(0, 10), data: {} }));
  supabase.seed('user_module_records', [{ id: 'other', user_id: USERS.B.id, module_key: 'learning', recorded_at: '2030-01-01', data: {} }]);
  const list = async (query) => (await asA('get', `/api/my-ai/records?module_key=learning${query}`)).body.data;
  const all = await list('');
  assert.equal(all.length, N);
  const dates = all.map(r => r.recorded_at);
  assert.deepEqual(dates, [...dates].sort().reverse());
  assert.deepEqual((await list('&limit=3')).map(r => r.id), all.slice(0, 3).map(r => r.id));
  assert.equal((await list(`&record_type=${encodeURIComponent('영어')}`)).length, Math.floor(N / 2));
});

test('콘텐츠 상태별 개수와 Casebook 소요 시간', async () => {
  many('content_items', () => ({ title: 't', status: 'archived' }));
  assert.equal((await asA('get', '/api/contents/stats')).body.archived, N);

  const cbCase = supabase.rows('cb_cases').find(c => c.user_id === USERS.A.id);
  supabase.seed('cb_events', Array.from({ length: N }, (_, i) => ({ id: `ev-${i}`, user_id: USERS.A.id, case_id: cbCase.id, minutes: 1 })));
  const found = (await asA('get', '/api/casebook/cases')).body.data.find(c => c.id === cbCase.id);
  assert.ok(found.total_minutes >= N);
});

test('자산 리포트: 대출 조건·전년 동월·연평균이 자산 화면과 같은 숫자로 들어간다', async () => {
  supabase.reset(); resetDb();
  const snapshot = (snapshot_date, net_worth) => ({ id: snapshot_date, user_id: USERS.A.id, snapshot_date, net_worth, total_assets: net_worth, total_debt: 0 });
  const rows = [snapshot('2024-06-01', 100), snapshot('2025-06-20', 200)];
  for (let d = 1; d <= 20; d++) rows.push(snapshot(`2026-06-${String(d).padStart(2, '0')}`, 400));
  supabase.seed('user_asset_snapshots', rows);
  supabase.seed('user_assets', [{ id: 'loan', user_id: USERS.A.id, asset_type: 'loan_mortgage', name: '가상 대출', amount: 10, metadata: { interest_rate: 3.5, loan_term_years: 30 } }]);
  claudeCalls.length = 0;
  setClaudeReply({ content: [{ type: 'text', text: '리포트' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, model: 'test' });

  const stats = (await asA('get', '/api/my-ai/snapshots/stats')).body.data;
  assert.equal(stats.yoy_rate, 100);
  assert.equal(stats.months_recorded, 22);
  assert.equal((await asA('post', '/api/my-ai/reports/generate').send({ module_key: 'assets' })).status, 201);
  const prompt = JSON.stringify(claudeCalls[0].params.messages);
  assert.match(prompt, /금리 3\.5%/);
  assert.match(prompt, /30년/);
  assert.match(prompt, /전년 동월 대비: 100\.00%/);
  assert.ok(prompt.includes(`연 평균 성장률(CAGR): ${stats.cagr.toFixed(2)}%`));
  assert.match(prompt, /최초 순자산: +₩100 \(2024-06-01\)/);
});

test('자산 기록을 읽지 못하면 빈 숫자로 리포트를 만들지 않는다', async () => {
  claudeCalls.length = 0;
  const realFrom = supabase.from;
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    if (table === 'user_asset_goals') qb._execute = () => ({ data: null, error: { message: '읽기 실패' } });
    return qb;
  };
  const errorLog = console.error;
  console.error = () => {};
  try {
    assert.equal((await asA('post', '/api/my-ai/reports/generate').send({ module_key: 'assets' })).status, 500);
  } finally { supabase.from = realFrom; console.error = errorLog; }
  assert.equal(claudeCalls.length, 0);
});
