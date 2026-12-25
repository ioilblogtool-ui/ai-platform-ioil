// 서버 재시작으로 끊긴 생성 작업이 실패로 바뀌어 다시 시도할 수 있는지 확인한다.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');
const { STALE_MS, keepAlive } = require('../../lib/generationJobs');

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const asA = (method, path) => http(method, path).set(auth(USERS.A));
const job = (id) => supabase.rows('generation_jobs').find(j => j.id === id);
const seedJob = (id, status, updated_at, user = USERS.A) => supabase.seed('generation_jobs', [
  { id, user_id: user.id, content_item_id: IDS.A.item, job_type: 'plan_gen', status, updated_at, created_at: updated_at },
]);

beforeEach(() => { resetDb(); seedUser('A'); seedUser('B'); });

test('오래 소식이 없는 queued·running만 실패로 바꾼다', async () => {
  seedJob('old-running', 'running', ago(STALE_MS + 1000));
  seedJob('old-queued', 'queued', ago(STALE_MS + 1000));
  seedJob('alive', 'running', ago(STALE_MS / 2));
  seedJob('done', 'done', ago(STALE_MS * 10));
  seedJob('other-user', 'running', ago(STALE_MS * 10), USERS.B);

  const res = await asA('get', '/api/jobs?status=failed');
  assert.deepEqual(res.body.data.map(j => j.id).filter(id => id.startsWith('old')).sort(), ['old-queued', 'old-running']);
  assert.match(job('old-running').error_message, /중단/);
  assert.equal(job('alive').status, 'running');
  assert.equal(job('done').status, 'done');
  assert.equal(job('other-user').status, 'running');
});

test('끊긴 작업을 하나만 조회해도 실패로 보이고 스킵할 수 있다', async () => {
  seedJob('stuck', 'running', ago(STALE_MS + 1000));
  assert.equal((await asA('get', '/api/jobs/stuck')).body.status, 'failed');
  assert.equal((await asA('post', '/api/jobs/stuck/skip')).status, 200);
});

test('도는 동안 생존 표시를 남기고, 이미 끝난 작업은 되살리지 않는다', async () => {
  seedJob('run', 'running', ago(0));
  const updates = [];
  const realFrom = supabase.from;
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    const update = qb.update.bind(qb);
    qb.update = (payload) => { updates.push(payload); return update(payload); };
    return qb;
  };
  const stop = keepAlive('run', 5);
  const wait = () => new Promise(r => setTimeout(r, 40));
  try {
    await wait();
    assert.ok(updates.length > 0);
    await realFrom.call(supabase, 'generation_jobs').update({ status: 'failed' }).eq('id', 'run');
    await wait();
    assert.equal(job('run').status, 'failed');
  } finally {
    stop();
    supabase.from = realFrom;
  }
  const count = updates.length;
  await wait();
  assert.equal(updates.length, count);
});
