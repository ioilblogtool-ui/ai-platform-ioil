// 같은 요청이 동시에 두 번 와도 한 번만 실행되는지 확인한다 (고정비 적용, 작업 재시도, 문서 생성).
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');
const { retryGenerationJob } = require('../../routes/generate');

const asA = (method, url) => http(method, url).set(auth(USERS.A));
const jobs = () => supabase.rows('generation_jobs').filter(j => j.user_id === USERS.A.id);
const reply = { content: [{ type: 'text', text: '# 문서' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, model: 'test' };

async function until(check) {
  for (let i = 0; i < 100; i++) { if (check()) return; await new Promise(r => setTimeout(r, 10)); }
  assert.fail('기다리던 상태가 되지 않았습니다');
}

beforeEach(() => {
  resetDb(); seedUser('A');
  claudeCalls.length = 0;
  setClaudeReply(reply);
});

test('고정비를 동시에 두 번 적용해도 한 번만 기록되고, 다른 달에는 따로 적용된다', async () => {
  await supabase.from('budget_fixed_items').update({ is_active: true }).eq('id', IDS.A.budgetFixed);
  const applied = () => supabase.rows('budget_records').filter(r => r.fixed_item_id === IDS.A.budgetFixed);
  const apply = (month) => asA('post', '/api/my-ai/budget/fixed/apply').send({ year: 2026, month });

  const both = await Promise.all([apply(5), apply(5)]);
  assert.deepEqual(both.map(r => r.status), [200, 200]);
  assert.equal(both[0].body.applied + both[1].body.applied, 1);
  assert.equal(applied().length, 1);
  assert.match(applied()[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);

  await apply(6);
  assert.equal(applied().length, 2);

  // 지운 뒤에는 다시 적용할 수 있다
  await asA('delete', `/api/my-ai/budget/${applied()[0].id}`);
  assert.equal((await apply(5)).body.applied, 1);
});

test('이미 적용한 기록을 읽지 못하면 적용하지 않고 실패로 답한다', async () => {
  await supabase.from('budget_fixed_items').update({ is_active: true }).eq('id', IDS.A.budgetFixed);
  const before = supabase.rows('budget_records').length;
  const realFrom = supabase.from;
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    if (table === 'budget_records') qb._execute = () => ({ data: null, error: { message: '읽기 실패' } });
    return qb;
  };
  try {
    assert.equal((await asA('post', '/api/my-ai/budget/fixed/apply').send({ year: 2026, month: 5 })).status, 500);
  } finally { supabase.from = realFrom; }
  assert.equal(supabase.rows('budget_records').length, before);
});

test('실패한 작업을 동시에 두 번 재시도하면 하나만 실행된다', async () => {
  supabase.seed('generation_jobs', [{
    id: 'retry-me', user_id: USERS.A.id, content_item_id: IDS.A.item, job_type: 'plan_gen',
    status: 'failed', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }]);
  // 두 요청이 모두 '실패' 상태를 읽은 뒤 재시도하는 상황
  const failed = jobs().find(j => j.id === 'retry-me');
  const res = await Promise.all([retryGenerationJob(failed), retryGenerationJob(failed)]);
  const done = () => jobs().find(j => j.id === 'retry-me').status === 'done';
  await until(done);
  assert.equal(claudeCalls.length, 1);
  assert.deepEqual(res.sort(), ['conflict', 'started']);
});

test('같은 문서를 만드는 중이면 새로 만들지 않고 그 작업을 돌려준다', async () => {
  const now = new Date().toISOString();
  supabase.seed('generation_jobs', [{
    id: 'running-plan', user_id: USERS.A.id, content_item_id: IDS.A.item, job_type: 'plan_gen',
    status: 'running', created_at: now, updated_at: now,
  }]);
  const count = jobs().length;
  const same = await asA('post', '/api/generate/plan').send({ content_item_id: IDS.A.item });
  assert.equal(same.body.job_id, 'running-plan');
  assert.equal(jobs().length, count);
  assert.equal(claudeCalls.length, 0);

  // 다른 종류의 문서는 따로 만든다
  const other = await asA('post', '/api/generate/design').send({ content_item_id: IDS.A.item });
  assert.notEqual(other.body.job_id, 'running-plan');
  await until(() => jobs().find(j => j.id === other.body.job_id).status === 'done');
});
