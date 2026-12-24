// 서버 오류 알림이 실제 요청 흐름에서 나가는지, 요청 내용이 섞이지 않는지 확인한다
process.env.ERROR_ALERT_WEBHOOK_URL = 'https://hooks.slack.test/services/secret-path';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;
const SECRET = 'kim@example.test 010-1234-5678';
const realFrom = supabase.from;
const realFetch = globalThis.fetch;
let sent;

/** table을 읽고 쓰는 요청을 개인정보가 섞인 DB 오류로 실패시킨다 */
function breakTable(name) {
  supabase.from = (table) => {
    const qb = realFrom.call(supabase, table);
    if (table === name) {
      qb.then = (resolve, reject) => Promise.resolve({ data: null, count: null, error: { code: '23505', message: SECRET, details: SECRET } }).then(resolve, reject);
      qb.single = qb.maybeSingle = () => qb;
    }
    return qb;
  };
}

async function until(check) {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(check(), '시간 안에 끝나지 않음');
}
const settle = () => new Promise((r) => setTimeout(r, 50));

beforeEach(() => {
  resetDb();
  seedUser('A');
  sent = [];
  globalThis.fetch = async (_url, options) => { sent.push(options.body); return { ok: true, status: 200 }; };
});
afterEach(() => { supabase.from = realFrom; globalThis.fetch = realFetch; });

test('5xx 응답: 라우트 패턴과 상태만 알리고 쿼리·토큰·오류 문구는 보내지 않는다', async () => {
  breakTable('generation_jobs');
  const res = await http('get', `/api/jobs/stats?email=${encodeURIComponent(SECRET)}`).set(auth(USERS.A));
  assert.equal(res.status, 500);
  await until(() => sent.length === 1);
  assert.match(sent[0], /GET \/api\/jobs\/stats/);
  assert.match(sent[0], /500/);
  for (const value of ['kim', '010', 'email', '?', USERS.A.token, USERS.A.id]) assert.ok(!sent[0].includes(value), value);
});

test('AA 하위 경로: 실제 프로젝트 ID 대신 파라미터 이름과 오류 코드를 보낸다', async () => {
  breakTable('aa_notes');
  const res = await http('get', `/api/aa/projects/${A.aaProject}/notes`).set(auth(USERS.A));
  assert.equal(res.status, 500);
  await until(() => sent.length === 1);
  assert.match(sent[0], /GET \/api\/aa\/projects\/:projectId\/notes/);
  assert.match(sent[0], /23505/);
  assert.ok(!sent[0].includes(A.aaProject));
  assert.ok(!sent[0].includes('kim'));
});

test('정상 응답과 4xx는 알리지 않는다', async () => {
  assert.equal((await http('get', '/api/jobs/stats').set(auth(USERS.A))).status, 200);
  assert.equal((await http('get', '/api/jobs/stats')).status, 401);
  assert.equal((await http('get', '/no-such-path')).status, 404);
  await settle();
  assert.equal(sent.length, 0);
});

test('알림 전송이 실패하거나 끝나지 않아도 응답은 그대로 나간다', async () => {
  breakTable('prompt_library');
  globalThis.fetch = async () => { throw new Error('연결 실패'); };
  assert.equal((await http('get', '/api/prompts').set(auth(USERS.A))).status, 500);
  await settle();
  let tried = false;
  globalThis.fetch = () => { tried = true; return new Promise(() => {}); };
  assert.equal((await http('get', '/api/prompts').set(auth(USERS.A))).status, 500);
  await until(() => tried);
});

test('백그라운드 생성 작업 실패: 작업 종류만 알리고 job은 failed로 남는다', async () => {
  // 가짜 Claude SDK는 호출하면 실패한다
  const res = await http('post', '/api/generate/plan').set(auth(USERS.A)).send({ content_item_id: A.item });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  await until(() => supabase.rows('generation_jobs').find((j) => j.id === res.body.job_id)?.status === 'failed');
  await until(() => sent.length === 1);
  assert.match(sent[0], /AI 생성 작업 plan_gen/);
  assert.ok(!sent[0].includes(A.item));
  assert.ok(!sent[0].includes('Claude API를 호출'));
});

test('채팅 스트리밍 중 실패는 200으로 끝나도 알린다', async () => {
  const res = await http('post', '/api/chat/stream').set(auth(USERS.A)).send({ conversation_id: A.conversation, message: SECRET });
  assert.equal(res.status, 200);
  await until(() => sent.length === 1);
  assert.match(sent[0], /POST \/api\/chat\/stream/);
  assert.ok(!sent[0].includes('kim'));
});
