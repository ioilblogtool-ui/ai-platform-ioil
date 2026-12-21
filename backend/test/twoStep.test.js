const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MAX_SESSIONS, sessionInfo, verifiedSessions, withVerifiedSession } = require('../lib/twoStep');

test('해석할 수 없는 토큰은 확인되지 않은 세션으로 본다', () => {
  for (const token of ['', 'a', 'a.b.c', 'a.bnVsbA.c']) assert.deepEqual(sessionInfo(token), { sessionId: null, byPassword: false });
});

test('확인한 세션은 최근 것만 남기고 겹치지 않는다', () => {
  let user = { app_metadata: {} };
  for (let i = 0; i <= MAX_SESSIONS; i++) user = { app_metadata: withVerifiedSession(user, `s${i}`) };
  assert.equal(verifiedSessions(user).length, MAX_SESSIONS);
  assert.ok(!verifiedSessions(user).includes('s0'));
  assert.deepEqual(withVerifiedSession(user, 's1').email_verified_sessions.at(-1), 's1');
  assert.equal(withVerifiedSession(user, 's1').email_verified_sessions.length, MAX_SESSIONS);
});
