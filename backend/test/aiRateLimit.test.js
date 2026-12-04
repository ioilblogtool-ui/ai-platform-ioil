const { test } = require('node:test');
const assert = require('node:assert/strict');

// 제한 값은 모듈을 불러올 때 읽으므로 require 전에 설정한다 (node --test는 파일마다 별도 프로세스)
process.env.AI_RATE_LIMIT_MAX = '3';
process.env.AI_RATE_LIMIT_WINDOW_MS = '60000';
const { aiRateLimit } = require('../middleware/aiRateLimit');

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

// 미들웨어를 한 번 실행하고 next() 호출 여부와 응답을 돌려준다
function call(userId) {
  const res = mockRes();
  let passed = false;
  aiRateLimit(userId ? { user: { id: userId } } : {}, res, () => { passed = true; });
  return { passed, res };
}

test('한도까지는 통과시키고 넘으면 429와 Retry-After를 돌려준다', () => {
  const results = [1, 2, 3, 4].map(() => call('user-a'));
  assert.deepEqual(results.map(r => r.passed), [true, true, true, false]);

  const blocked = results[3].res;
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.body.code, 'AI_RATE_LIMITED');
  const retryAfter = Number(blocked.headers['Retry-After']);
  assert.ok(retryAfter > 0 && retryAfter <= 60, `Retry-After=${retryAfter}`);
});

test('사용자별로 따로 센다', () => {
  for (let i = 0; i < 3; i++) call('user-b');
  assert.equal(call('user-b').passed, false);
  assert.equal(call('user-c').passed, true);
});

test('인증 정보가 없으면 401', () => {
  const { passed, res } = call(null);
  assert.equal(passed, false);
  assert.equal(res.statusCode, 401);
});
