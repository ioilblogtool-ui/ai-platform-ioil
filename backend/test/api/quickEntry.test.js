// POST /api/my-ai/quick-entry/parse: 글을 나눠 돌려주기만 하고 저장하지 않는다
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { ENTRY_MODEL } = require('../../lib/claudeModels');

const parse = (body) => http('post', '/api/my-ai/quick-entry/parse').set(auth(USERS.A)).send(body);
const reply = (data, over) => setClaudeReply({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, ...over });
const turnOn = (...keys) => supabase.seed('user_modules', keys.map((k) => ({ id: `m-${k}`, user_id: USERS.A.id, module_key: k, is_active: true })));
const TABLES = ['budget_records', 'user_module_records', 'parenting_records'];

beforeEach(resetDb);

test('나눈 결과를 돌려주고 기록은 만들지 않는다. 남의 이름은 섞이지 않는다', async () => {
  turnOn('budget', 'parenting');
  supabase.seed('budget_records', [
    { id: 'b1', user_id: USERS.A.id, record_type: 'expense', category: '외식', amount: 1, recorded_at: '2026-12-01' },
    { id: 'b2', user_id: USERS.B.id, record_type: 'expense', category: '남의분류', amount: 1, recorded_at: '2026-12-01' },
  ]);
  supabase.seed('parenting_records', [{ id: 'p1', user_id: USERS.A.id, child_name: '가상아이', record_type: 'daily', recorded_at: '2026-12-01' }]);
  const before = TABLES.map((t) => supabase.rows(t).length);
  reply({ budget: [{ source: '점심 9천원', date: '2026-12-28', type: 'expense', category: '외식', amount: 9000, memo: '점심' }], parenting: [], skipped: [] });

  const res = await parse({ text: ' 점심 9천원 ' });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.entries[0].category, '외식');
  assert.equal(res.body.data.categories.expense[0], '외식');
  assert.deepEqual(res.body.data.children, ['가상아이']);
  assert.doesNotMatch(res.text, /남의분류/);
  assert.deepEqual(TABLES.map((t) => supabase.rows(t).length), before);

  const { params } = claudeCalls[0];
  assert.equal(params.model, ENTRY_MODEL);
  assert.deepEqual(Object.keys(params.output_config.format.schema.properties), ['budget', 'parenting', 'skipped']);
  assert.doesNotMatch(JSON.stringify(params), /가상아이|남의분류/);
});

test('빈 글·긴 글·켜 둔 모듈 없음이면 Claude를 부르지 않는다', async () => {
  assert.equal((await parse({ text: '점심' })).status, 422);
  turnOn('budget');
  for (const text of [undefined, '  ', 3, 'x'.repeat(1001)]) assert.equal((await parse({ text })).status, 400);
  assert.equal(claudeCalls.length, 0);
});

test('AI가 답하지 못하면 424로 알리고, 로그에 적은 글을 남기지 않는다', async (t) => {
  turnOn('budget');
  const errors = t.mock.method(console, 'error', () => {});
  for (const [data, over, message] of [
    ['', { content: [], stop_reason: 'refusal' }, /답하지 않았습니다/],
    ['{', { stop_reason: 'max_tokens' }, /끝까지/],
    ['비밀 응답', {}, /잠시 뒤/],
  ]) {
    reply(data, over);
    const res = await parse({ text: '비밀 점심' });
    assert.equal(res.status, 424);
    assert.match(res.body.error, message);
  }
  assert.doesNotMatch(JSON.stringify(errors.mock.calls.map((c) => c.arguments)), /비밀/);
});
