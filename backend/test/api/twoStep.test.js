// 2단계 로그인: 비밀번호와 메일 인증번호 중 하나만으로는 어떤 API도 열리지 않아야 한다.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { ROUTES, supabase, USERS, resetDb, auth, http, makeToken } = require('../helpers/testApp');
const { listEndpoints } = require('../helpers/endpoints');

// routes/auth.js는 이미 checkCode·sendCode를 꺼내 갔으므로 Supabase 클라이언트 쪽을 가짜로 바꾼다
const supabaseJs = require('@supabase/supabase-js');
const mail = { sent: [], signOuts: [], code: '123456', userId: null, sendError: null };
const emailCodePath = require.resolve('../../lib/emailCode');
const authRoutePath = require.resolve('../../routes/auth');

const ID = '33333333-3333-4333-8333-333333333333';
const user = { id: '44444444-4444-4444-8444-444444444444', email: 'c@example.test' };
const session = (id, method) => ({ token: makeToken(id, method) });
const login = (s, app_metadata = {}) => { supabase.addUser(s.token, { ...user, app_metadata }); return s; };
const post = (path, s, body = {}) => http('post', path).set(auth(s)).send(body);

const CODE_ROUTES = ['/api/auth/email-code', '/api/auth/email-code/verify'];

beforeEach(() => {
  resetDb();
  Object.assign(mail, { sent: [], signOuts: [], code: '123456', userId: user.id, sendError: null });
});
afterEach(() => { delete process.env.TWO_STEP_LOGIN; });

async function statuses(s) {
  const out = [];
  for (const [method, path] of listEndpoints(ROUTES)) {
    if (CODE_ROUTES.includes(path)) continue;
    const res = await http(method, path.replace(/:\w+/g, ID)).set(auth(s)).send({});
    if (res.status !== 403) out.push(`${method} ${path} → ${res.status}`);
  }
  return out;
}

test('비밀번호만 확인한 세션은 모든 API에서 403', async () => {
  const s = login(session('s1'));
  assert.deepEqual(await statuses(s), []);
  assert.equal((await http('get', '/api/auth/me').set(auth(s))).body.code, 'EMAIL_CODE_REQUIRED');
});

test('메일 인증만으로 만든 세션은 확인 표시가 있어도 모든 API에서 403', async () => {
  const s = login(session('s1', 'otp'), { email_verified_sessions: ['s1'] });
  assert.deepEqual(await statuses(s), []);
  for (const path of CODE_ROUTES) assert.equal((await post(path, s, { code: '123456' })).body.code, 'PASSWORD_LOGIN_REQUIRED');
});

test('다른 기기에서 확인한 것은 이 세션에 적용되지 않는다', async () => {
  const s = login(session('s2'), { email_verified_sessions: ['s1'] });
  assert.equal((await http('get', '/api/auth/me').set(auth(s))).status, 403);
});

test('사용자가 고칠 수 있는 user_metadata는 믿지 않는다', async () => {
  const s = session('s1');
  supabase.addUser(s.token, { ...user, app_metadata: {}, user_metadata: { email_verified_sessions: ['s1'] } });
  assert.equal((await http('get', '/api/auth/me').set(auth(s))).status, 403);
});

test('TWO_STEP_LOGIN=off면 비밀번호만으로 통과한다', async () => {
  process.env.TWO_STEP_LOGIN = 'off';
  assert.equal((await http('get', '/api/auth/me').set(auth(login(session('s1'))))).status, 200);
});

test('숫자가 아닌 번호는 400', async () => {
  const s = login(session('s1'));
  for (const code of [undefined, 123456, '12345', 'abcdef', { x: 1 }]) {
    assert.equal((await post('/api/auth/email-code/verify', s, { code })).status, 400);
  }
});

// ── Supabase 응답을 가짜로 두고 보내기·확인 ──
function withFakeMail(run) {
  return async () => {
    const original = supabaseJs.createClient;
    const fake = () => ({ auth: {
      signInWithOtp: async (params) => { mail.sent.push(params); return { error: mail.sendError }; },
      verifyOtp: async ({ email, token }) => (email === user.email && token === mail.code
        ? { data: { user: { id: mail.userId } }, error: null }
        : { data: {}, error: { status: 403, code: 'otp_expired', message: 'x' } }),
      signOut: async (opts) => { mail.signOuts.push(opts); return { error: null }; },
    } });
    require.cache[require.resolve('@supabase/supabase-js')].exports = { ...supabaseJs, createClient: fake };
    delete require.cache[emailCodePath];
    delete require.cache[authRoutePath];
    const app = require('express')();
    app.use(require('express').json());
    app.use('/api/auth', require('../../routes/auth'));
    require.cache[require.resolve('@supabase/supabase-js')].exports = { ...supabaseJs, createClient: original };
    await run((path, s, body = {}) => require('supertest')(app).post(path).set(auth(s)).send(body));
  };
}

test('번호는 로그인한 계정의 메일로만 보내고 계정을 만들지 않는다', withFakeMail(async (send) => {
  const s = login(session('s1'));
  const res = await send('/api/auth/email-code', s, { email: 'attacker@example.test' });
  assert.equal(res.status, 200);
  assert.deepEqual(mail.sent, [{ email: user.email, options: { shouldCreateUser: false } }]);
}));

test('메일 발송 제한은 429로 알린다', withFakeMail(async (send) => {
  mail.sendError = { status: 429, code: 'over_email_send_rate_limit', message: 'x' };
  assert.equal((await send('/api/auth/email-code', login(session('s1')))).status, 429);
}));

test('맞는 번호를 넣으면 이 세션만 열리고 확인용 세션만 지운다', withFakeMail(async (send) => {
  const s = login(session('s2'), { provider: 'email', email_verified_sessions: ['s1'] });
  assert.equal((await send('/api/auth/email-code/verify', s, { code: '654321' })).body.code, 'CODE_INVALID');
  assert.equal((await http('get', '/api/auth/me').set(auth(s))).status, 403);
  assert.equal((await send('/api/auth/email-code/verify', s, { code: '123456' })).status, 200);
  assert.equal((await http('get', '/api/auth/me').set(auth(s))).status, 200);
  assert.deepEqual(mail.signOuts, [{ scope: 'local' }]);
  const saved = (await supabase.auth.getUser(s.token)).data.user.app_metadata;
  assert.deepEqual(saved, { provider: 'email', email_verified_sessions: ['s1', 's2'] });
}));

test('번호의 주인이 다른 사용자면 거부한다', withFakeMail(async (send) => {
  mail.userId = USERS.A.id;
  const s = login(session('s1'));
  assert.equal((await send('/api/auth/email-code/verify', s, { code: '123456' })).status, 400);
  assert.equal((await http('get', '/api/auth/me').set(auth(s))).status, 403);
}));

test('10번 틀리면 맞는 번호도 429', withFakeMail(async (send) => {
  const s = login(session('s1'));
  for (let i = 0; i < 10; i++) assert.equal((await send('/api/auth/email-code/verify', s, { code: '000000' })).status, 400);
  assert.equal((await send('/api/auth/email-code/verify', s, { code: '123456' })).status, 429);
}));
