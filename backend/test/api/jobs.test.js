// POST /api/jobs/:id/skip: 저장 결과를 확인하고 답한다
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;
const skip = (id) => http('post', `/api/jobs/${id}/skip`).set(auth(USERS.A));
const jobStatus = (id) => supabase.rows('generation_jobs').find(j => j.id === id)?.status;

const realFrom = supabase.from;
afterEach(() => { supabase.from = realFrom; });

beforeEach(() => {
  resetDb();
  seedUser('A');
  seedUser('B');
});

test('실패한 job을 스킵하면 skipped로 저장된다', async () => {
  const res = await skip(A.job);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { success: true });
  assert.equal(jobStatus(A.job), 'skipped');
});

test('DB 저장이 실패하면 500으로 알리고 상태는 그대로다', async () => {
  // generation_jobs update만 실패시킨다 (예: 운영 DB에 skipped CHECK 제약이 없을 때)
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    if (table !== 'generation_jobs') return qb;
    const realUpdate = qb.update.bind(qb);
    qb.update = (payload) => {
      realUpdate(payload);
      qb.then = (resolve, reject) =>
        Promise.resolve({ data: null, error: { message: 'violates check constraint "generation_jobs_status_check"' } }).then(resolve, reject);
      return qb;
    };
    return qb;
  };

  const res = await skip(A.job);
  assert.equal(res.status, 500);
  assert.equal(res.body.success, undefined);
  assert.ok(res.body.error);
  assert.equal(jobStatus(A.job), 'failed');
});

test('조회 뒤 다른 요청이 먼저 상태를 바꿨으면 409로 알리고 덮어쓰지 않는다', async () => {
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    if (table !== 'generation_jobs') return qb;
    const realUpdate = qb.update.bind(qb);
    qb.update = (payload) => {
      realUpdate(payload);
      if (payload.status !== 'skipped') return qb; // 끊긴 작업 정리는 그대로 둔다
      // 스킵 저장 직전에 재시도가 먼저 시작돼 running이 된 상황
      const runThen = Object.getPrototypeOf(qb).then;
      qb.then = (resolve, reject) => realFrom.call(supabase, 'generation_jobs')
        .update({ status: 'running' }).eq('id', A.job)
        .then(() => runThen.call(qb, resolve, reject));
      return qb;
    };
    return qb;
  };

  const res = await skip(A.job);
  assert.equal(res.status, 409);
  assert.equal(jobStatus(A.job), 'running');
});

test('done 상태 job은 스킵할 수 없다', async () => {
  resetDb();
  seedUser('A');
  supabase.seed('generation_jobs', [{ id: 'a-done-job', user_id: USERS.A.id, content_item_id: A.item, job_type: 'plan_gen', status: 'done' }]);
  const res = await skip('a-done-job');
  assert.equal(res.status, 400);
  assert.equal(jobStatus('a-done-job'), 'done');
});

// GET /api/jobs/stats: 목록 필터·50건 한도와 관계없이 전체 개수를 센다
test('상태별 개수는 50건이 넘어도 전부 세고, 다른 사용자의 job은 빼고 없는 상태는 0이다', async () => {
  resetDb();
  seedUser('A');
  seedUser('B'); // 각자 failed 1건
  supabase.seed('generation_jobs', [
    ...Array.from({ length: 60 }, (_, i) => ({ id: `a-done-${i}`, user_id: USERS.A.id, content_item_id: A.item, job_type: 'plan_gen', status: 'done' })),
    { id: 'a-running', user_id: USERS.A.id, content_item_id: A.item, job_type: 'plan_gen', status: 'running' },
  ]);

  const res = await http('get', '/api/jobs/stats').set(auth(USERS.A));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { queued: 0, running: 1, done: 60, failed: 1, skipped: 0 });
});

test('개수를 세지 못하면 0으로 답하지 않고 500으로 알린다', async () => {
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    if (table === 'generation_jobs') {
      qb.then = (resolve, reject) => Promise.resolve({ data: null, count: null, error: { message: 'timeout' } }).then(resolve, reject);
    }
    return qb;
  };
  const res = await http('get', '/api/jobs/stats').set(auth(USERS.A));
  assert.equal(res.status, 500);
  assert.equal(res.body.failed, undefined);
});
