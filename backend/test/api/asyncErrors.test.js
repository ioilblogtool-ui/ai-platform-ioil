// 라우트에서 예외가 나도 프로세스가 끝나지 않고 오류로 답하는지 확인한다.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, ROUTES, resetDb, auth, http } = require('../helpers/testApp');
const { seedUser } = require('../helpers/fixtures');
const { listEndpoints } = require('../helpers/endpoints');

const asA = (method, path) => http(method, path).set(auth(USERS.A)).timeout(5000);
const realFrom = supabase.from;
const realError = console.error;

beforeEach(() => { resetDb(); seedUser('A'); console.error = () => {}; });
afterEach(() => { supabase.from = realFrom; console.error = realError; });

test('DB 호출이 예외를 던져도 모든 엔드포인트가 응답한다', async () => {
  supabase.from = () => { throw new Error('예상하지 못한 예외'); };
  const silent = [];
  for (const [method, template] of listEndpoints(ROUTES)) {
    const path = template.replace(/:\w+/g, 'a0000000-0000-4000-8000-000000000001');
    try {
      await asA(method, path).send(method === 'get' ? undefined : {});
    } catch (err) {
      silent.push(`${method} ${path}: ${err.message}`);
    }
  }
  assert.deepEqual(silent, []);
});

test('핸들러에서 난 예외는 500이고 내부 문구를 내보내지 않는다', async () => {
  supabase.from = () => { throw new Error('내부 문구'); };
  const res = await asA('get', '/api/my-ai/keywords');
  assert.equal(res.status, 500);
  assert.doesNotMatch(res.text, /내부 문구/);
});

test('외부 API가 준 4xx 오류는 우리 서버 오류(500)로 답한다', async () => {
  supabase.from = () => { throw Object.assign(new Error('외부 오류'), { status: 429 }); };
  assert.equal((await asA('get', '/api/my-ai/keywords')).status, 500);
});

test('키워드가 글자가 아니거나 비어 있으면 400', async () => {
  for (const keyword of [123, {}, ['a'], '   ', null]) {
    assert.equal((await asA('post', '/api/my-ai/keywords').send({ keyword })).status, 400, JSON.stringify(keyword));
  }
});

test('해석할 수 없는 주소는 400', async () => {
  assert.equal((await http('get', '/api/contents/%E0%A4%A')).status, 400);
});
