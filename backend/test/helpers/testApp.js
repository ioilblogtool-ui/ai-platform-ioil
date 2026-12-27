// API 테스트용 앱 준비: Supabase와 Claude SDK를 가짜로 바꾼 뒤 app.js를 불러온다.
// 반드시 라우트 모듈보다 먼저 불러와야 한다 (require 캐시에 가짜 모듈을 먼저 넣어 둔다).
// rate limit 같은 로드 시점 환경변수는 이 파일을 require하기 전에 설정한다.
const path = require('node:path');
const Module = require('node:module');
const { createFakeSupabase } = require('./fakeSupabase');

const BACKEND_DIR = path.resolve(__dirname, '../..');

process.env.ANTHROPIC_API_KEY ||= 'test-key-not-used';
process.env.AI_RATE_LIMIT_MAX ||= '1000'; // 일반 테스트에서는 제한에 걸리지 않게
process.env.AA_INTAKE_ENABLED = 'true'; // 꺼 두면 소유권 검사가 404에 가려진다
process.env.AA_ASSIST_ENABLED = 'true';

// 요청 로그(console.log)는 테스트 출력이 지저분해지므로 끈다. 필요하면 DEBUG_TEST_LOGS=1
if (!process.env.DEBUG_TEST_LOGS) console.log = () => {};

function injectModule(filename, exports) {
  const mod = new Module(filename);
  mod.filename = filename;
  mod.loaded = true;
  mod.exports = exports;
  require.cache[filename] = mod;
}

// ── 가짜 Supabase ──
const supabase = createFakeSupabase();
injectModule(require.resolve(path.join(BACKEND_DIR, 'lib/supabase.js')), supabase);

// ── 가짜 Claude SDK: 기본은 불리면 실패한다. 응답이 필요한 테스트는 setClaudeReply()로 정해 준다 ──
const claudeCalls = [];
let claudeReply = null;
const setClaudeReply = (message) => { claudeReply = message; };
function fakeStream(message) {
  return {
    finalMessage: async () => message,
    async *[Symbol.asyncIterator]() {
      for (const block of message.content) {
        if (block.type === 'text') yield { type: 'content_block_delta', delta: { type: 'text_delta', text: block.text } };
      }
    },
  };
}
class FakeAnthropic {
  constructor() {
    const fail = (kind) => (params) => {
      claudeCalls.push({ kind, params });
      if (claudeReply && kind === 'stream') return fakeStream(claudeReply);
      throw new Error('테스트에서 Claude API를 호출하면 안 됩니다 (가짜 SDK)');
    };
    this.messages = { create: fail('create'), stream: fail('stream') };
  }
}
FakeAnthropic.default = FakeAnthropic;
injectModule(require.resolve('@anthropic-ai/sdk', { paths: [BACKEND_DIR] }), FakeAnthropic);

const { createApp, ROUTES } = require(path.join(BACKEND_DIR, 'app.js'));
const app = createApp();

// ── 테스트 사용자 ──
// 가짜 getUser는 등록한 토큰만 받는다. 세션 정보(session_id·amr)는 실제처럼 토큰 안에서 읽으므로 JWT 모양으로 만든다
function makeToken(sessionId, method = 'password') {
  const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({ session_id: sessionId, amr: [{ method, timestamp: 0 }] })}.test`;
}
const USERS = {
  A: { id: '11111111-1111-4111-8111-111111111111', email: 'a@example.test', token: makeToken('session-a'), app_metadata: { email_verified_sessions: ['session-a'] } },
  B: { id: '22222222-2222-4222-8222-222222222222', email: 'b@example.test', token: makeToken('session-b'), app_metadata: { email_verified_sessions: ['session-b'] } },
};

/** 저장소를 비우고 사용자 A·B를 다시 등록한다 */
function resetDb() {
  supabase.reset();
  for (const u of Object.values(USERS)) supabase.addUser(u.token, { id: u.id, email: u.email, app_metadata: u.app_metadata });
  claudeCalls.length = 0;
  claudeReply = null;
}

const auth = (user) => ({ Authorization: `Bearer ${user.token}` });

// 응답이 오지 않는 라우트(예: async 핸들러에서 예외 → Express 4가 응답을 보내지 않음)가
// 테스트를 영원히 멈추지 않도록 모든 요청에 시간 제한을 건다. 시간 초과는 오류로 던져진다.
const REQUEST_TIMEOUT_MS = 5000;
const supertest = require('supertest');
function http(method, path) {
  return supertest(app)[method](path).timeout({ response: REQUEST_TIMEOUT_MS, deadline: REQUEST_TIMEOUT_MS });
}

module.exports = { app, ROUTES, supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply, makeToken };
