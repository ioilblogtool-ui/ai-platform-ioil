// 서버가 한국 시간이어도 말일 내역이 빠지지 않는지 확인한다 (UTC에서는 원래 문제가 없었다).
process.env.TZ = 'Asia/Seoul';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { monthRange } = require('../../lib/monthRange');

const asA = (method, path) => http(method, path).set(auth(USERS.A));
const record = (id, recorded_at, amount, extra = {}) =>
  ({ id, user_id: USERS.A.id, record_type: 'expense', category: '식비', amount, recorded_at, ...extra });

beforeEach(() => {
  resetDb();
  supabase.seed('budget_records', [
    record('nov-30', '2026-11-30', 100),
    record('dec-01', '2026-12-01', 20),
    record('dec-31', '2026-12-31', 3, { fixed_item_id: 'rent' }),
    record('jan-01', '2027-01-01', 5000),
  ]);
});

test('monthRange: 말일과 윤년 2월, 문자열 입력', () => {
  assert.equal(new Date(2026, 0, 1).getTimezoneOffset(), -540, '테스트가 한국 시간으로 돌아야 한다');
  assert.deepEqual(monthRange(2026, 12), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(monthRange(2026, 2), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(monthRange('2028', '2'), { from: '2028-02-01', to: '2028-02-29' });
});

test('월별 내역에 말일이 들어가고 다음 달 1일은 빠진다', async () => {
  const res = await asA('get', '/api/my-ai/budget?year=2026&month=12');
  assert.deepEqual(res.body.data.map(r => r.id), ['dec-31', 'dec-01']);
  assert.equal(res.body.summary.expense, 23);
});

test('전월 비교에 전월 말일이 들어간다', async () => {
  const res = await asA('get', '/api/my-ai/budget/compare?year=2026&month=12');
  assert.equal(res.body.prev.expense, 100);
});

test('연간 요약: 1일과 말일이 자기 달에 들어간다', async () => {
  const { body } = await asA('get', '/api/my-ai/budget/yearly?year=2026');
  assert.equal(body.months[10].expense, 100);
  assert.equal(body.months[11].expense, 23);
});

test('고정비 적용: 말일에 이미 적용한 항목을 다시 넣지 않는다', async () => {
  supabase.seed('budget_fixed_items', [{ id: 'rent', user_id: USERS.A.id, category: '주거', amount: 3, record_type: 'expense', is_active: true }]);
  await asA('post', '/api/my-ai/budget/fixed/apply').send({ year: 2026, month: 12 });
  const { data } = await supabase.from('budget_records').select('id').eq('fixed_item_id', 'rent');
  assert.deepEqual(data.map(r => r.id), ['dec-31']);
});

test('가계부 월간 리포트가 이번 달과 전월 말일을 합계에 넣는다', async () => {
  await asA('post', '/api/my-ai/reports/generate').send({ module_key: 'budget', year: 2026, month: 12 });
  const prompt = JSON.stringify(claudeCalls[0].params);
  assert.match(prompt, /2026-12-31/);
  assert.match(prompt, /총 지출: +₩23\\n/);
  assert.match(prompt, /지출 변화: ₩100 → ₩23 /);
});

test('가계부 리포트 목록이 만든 날짜가 아니라 다루는 달을 알려 준다', async () => {
  setClaudeReply({ content: [{ type: 'text', text: '# 리포트' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, model: 'test' });
  const made = await asA('post', '/api/my-ai/reports/generate').send({ module_key: 'budget', year: 2026, month: 11 });
  assert.equal(made.body.data.period, '2026-11');

  const old = (id, module_key, metadata) => ({ id, user_id: USERS.A.id, module_key, report_type: 'monthly', title: id, content: id, metadata, generated_at: '2026-12-26T00:00:00Z' });
  supabase.seed('ai_reports', [
    old('old', 'budget', { records: [{ recorded_at: '2026-10-31' }, { recorded_at: '2026-10-01' }] }),
    old('old-empty', 'budget', { records: [] }),
    old('parenting', 'parenting', { records: [{ recorded_at: '2026-10-31' }] }),
  ]);
  const { data } = (await asA('get', '/api/my-ai/reports')).body;
  const period = Object.fromEntries(data.map(r => [r.id, r.period]));
  assert.deepEqual(period, { [made.body.data.id]: '2026-11', old: '2026-10', 'old-empty': null, parenting: null });
  assert.ok(data.every(r => !('first_record_at' in r)));
});
