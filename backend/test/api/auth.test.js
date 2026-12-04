// 모든 API 엔드포인트가 인증 없이는 401을 돌려주는지 검사한다.
// app.js의 ROUTES를 순회하므로 새 라우트를 추가하면 자동으로 검사 대상에 들어간다.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { ROUTES, supabase, resetDb, http, claudeCalls } = require('../helpers/testApp');

const SAMPLE_ID = '33333333-3333-4333-8333-333333333333';

// 라우터에 등록된 [메서드, 전체 경로] 목록
function listEndpoints() {
  const endpoints = [];
  for (const [mount, router] of ROUTES) {
    for (const layer of router.stack) {
      if (!layer.route) continue;
      const path = mount + layer.route.path.replace(/:\w+/g, SAMPLE_ID);
      for (const method of Object.keys(layer.route.methods)) endpoints.push([method, path]);
    }
  }
  return endpoints;
}

const ENDPOINTS = listEndpoints();

beforeEach(resetDb);

test('검사할 엔드포인트를 찾았다', () => {
  assert.ok(ENDPOINTS.length >= 90, `엔드포인트 ${ENDPOINTS.length}개만 찾음`);
});

test('모든 엔드포인트: Authorization 헤더가 없으면 401', async () => {
  const failures = [];
  for (const [method, path] of ENDPOINTS) {
    let status;
    try { status = (await http(method, path).send({})).status; } catch (err) { status = `오류(${err.code || err.message})`; }
    if (status !== 401) failures.push(`${method.toUpperCase()} ${path} → ${status}`);
  }
  assert.deepEqual(failures, []);
});

test('모든 엔드포인트: 유효하지 않은 토큰이면 401', async () => {
  const failures = [];
  for (const [method, path] of ENDPOINTS) {
    let status;
    try { status = (await http(method, path).set('Authorization', 'Bearer not-a-real-token').send({})).status; } catch (err) { status = `오류(${err.code || err.message})`; }
    if (status !== 401) failures.push(`${method.toUpperCase()} ${path} → ${status}`);
  }
  assert.deepEqual(failures, []);
});

test('Bearer 형식이 아니면 401', async () => {
  const res = await http('get', '/api/contents').set('Authorization', 'token-user-a');
  assert.equal(res.status, 401);
});

test('인증 실패 요청은 DB를 바꾸거나 Claude를 부르지 않는다', async () => {
  const before = supabase.snapshot();
  for (const [method, path] of ENDPOINTS) await http(method, path).send({ title: 'x', message: 'x' }).catch(() => {});
  assert.deepEqual(supabase.snapshot(), before);
  assert.equal(claudeCalls.length, 0);
});

test('/health는 인증 없이 200', async () => {
  const res = await http('get', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
});
