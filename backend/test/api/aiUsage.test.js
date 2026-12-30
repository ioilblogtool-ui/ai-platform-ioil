// AI 사용 기록: Claude를 부르는 모든 기능이 사용자·기능·모델·입력/출력 토큰을 남기고, 기록 실패가 기능을 막지 않는다
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');
const { AI_FEATURES } = require('../../lib/aiUsage');
const { CHAT_MODELS, DEFAULT_MODEL, INTAKE_MODEL, ASSIST_MODEL, ENTRY_MODEL } = require('../../lib/claudeModels');
const { kstDate } = require('../../lib/kst');
const { runAutoGenerate } = require('../../lib/scheduler');
const { extractItems, composeDraft } = require('../../lib/aa/intake-ai');
const { suggestDetail } = require('../../lib/aa/detail-assist-ai');

const A = IDS.A;
const SECRET = '비밀 응답';
const idea = (title) => ({ title, category: '부동산', raw_idea: SECRET });
const JSON_REPLY = JSON.stringify({ calculator: idea('새 계산기 주제'), report: idea('전혀 다른 리포트'), score: 10, summary: '소개' });
const reply = (text, over) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 70, output_tokens: 30 }, ...over });
const post = (path, body) => http('post', path).set(auth(USERS.A)).send(body);
const ofItem = { content_item_id: A.item };

const originalFrom = supabase.from;
beforeEach(() => {
  supabase.from = originalFrom;
  resetDb();
  seedUser('A');
  seedUser('B');
  setClaudeReply(reply(JSON_REPLY));
});

const logged = () => supabase.rows('ai_usage').filter((r) => r.input_tokens === 70); // 시드 행 제외
async function waitFor(check) {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => { setTimeout(r, 10); });
  assert.ok(check(), '기다린 결과가 나오지 않음');
}

// [기능, 실행, 호출 수, 모델]
const CASES = [
  ['chat', () => post('/api/chat', { conversation_id: A.conversation, message: '안녕', model: 'deep' }), 1, CHAT_MODELS.deep.model],
  ['chat', () => post('/api/chat/stream', { conversation_id: A.conversation, message: '안녕', model: 'fast' }), 1, CHAT_MODELS.fast.model],
  ['idea_expand', () => post('/api/generate/ideas', ofItem), 1],
  ['plan_gen', () => post('/api/generate/plan', ofItem), 1],
  ['design_gen', () => post('/api/generate/design', ofItem), 1],
  ['dev_request_gen', () => post('/api/generate/dev-request', ofItem), 1],
  ['plan_gen', () => post(`/api/jobs/${A.job}/retry`), 1],
  ['similarity_check', () => post('/api/contents/check-similarity', { title: '제목' }), 1],
  ['auto_ideas', () => post('/api/contents/auto-generate'), 3],
  ['auto_ideas_scheduled', () => runAutoGenerate(USERS.A.id), 3],
  ['my_ai_report', () => {
    supabase.seed('user_module_records', [{ id: 'today', user_id: USERS.A.id, module_key: 'health', recorded_at: kstDate(), data: {} }]);
    return post('/api/my-ai/reports/generate', { module_key: 'health' });
  }, 1],
  ['quick_entry', () => {
    supabase.seed('user_modules', [{ id: 'on', user_id: USERS.A.id, module_key: 'learning', is_active: true }]);
    return post('/api/my-ai/quick-entry/parse', { text: 'CKA 40분' });
  }, 1, ENTRY_MODEL],
  ['career_log', () => post('/api/my-ai/career/logs/draft', { text: '배포 절차를 정리했다' }), 1],
  ['career_skills', () => post('/api/my-ai/career/skills/suggest'), 1],
  ['career_document', () => post('/api/my-ai/career/documents/intro', { kind: 'experience', settings: { project_ids: [A.careerProject] } }), 1],
  ['aa_intake', async () => {
    await extractItems('자료', { userId: USERS.A.id });
    await composeDraft({}, { userId: USERS.A.id });
  }, 2, INTAKE_MODEL],
  ['aa_assist', async () => { await suggestDetail({}, { userId: USERS.A.id }); }, 1, ASSIST_MODEL],
];

test('모든 기능에 검사 케이스가 있다', () => {
  assert.deepEqual([...new Set(CASES.map(([feature]) => feature))].sort(), Object.keys(AI_FEATURES).sort());
});

for (const [i, [feature, run, calls, model = DEFAULT_MODEL]] of CASES.entries()) {
  test(`${i + 1}. ${feature}: 호출 ${calls}번을 모두 남긴다`, async () => {
    const res = await run();
    if (res) assert.ok(res.status < 300, `${res.status}: ${res.text}`);
    await waitFor(() => logged().length >= calls);
    assert.equal(claudeCalls.length, calls);
    const rows = logged();
    assert.equal(rows.length, calls);
    for (const { id, created_at, updated_at, ...row } of rows) {
      assert.ok(id && created_at && updated_at); // 가짜 DB가 채우는 값
      assert.deepEqual(row, { user_id: USERS.A.id, feature, model, input_tokens: 70, output_tokens: 30 }); // 프롬프트·응답 칸 없음
    }
  });
}

test('거절한 답도 기록한다', async () => {
  setClaudeReply(reply('', { content: [], stop_reason: 'refusal' }));
  assert.equal((await post('/api/chat', { conversation_id: A.conversation, message: '안녕' })).status, 422);
  assert.equal(logged().length, 1);
});

test('도중에 끊긴 호출은 받은 만큼 기록하고, 시작도 못 한 호출은 기록하지 않는다', async () => {
  // claude.js는 불러올 때 SDK를 만들므로, 끊기는 SDK로 바꿔 한 번 더 불러온다
  const sdkModule = require.cache[require.resolve('@anthropic-ai/sdk')];
  const claudePath = require.resolve('../../lib/claude');
  const [sdk, claudeModule] = [sdkModule.exports, require.cache[claudePath]];
  let current;
  sdkModule.exports = class {
    messages = { stream: () => ({ currentMessage: current, finalMessage: async () => { throw new Error('끊김'); } }) };
  };
  delete require.cache[claudePath];
  try {
    const { askClaude } = require('../../lib/claude');
    const ask = () => askClaude({ userId: USERS.A.id, feature: 'chat', maxTokens: 10, prompt: '안녕' });
    await assert.rejects(ask(), /끊김/);
    assert.equal(logged().length, 0);
    current = { usage: { input_tokens: 70, output_tokens: 1 } };
    await assert.rejects(ask(), /끊김/);
    assert.deepEqual(logged().map((r) => r.output_tokens), [1]);
  } finally {
    sdkModule.exports = sdk;
    require.cache[claudePath] = claudeModule;
  }
});

test('기록에 실패해도 답변은 그대로 나가고, 로그에 내용을 남기지 않는다', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  for (const insert of [
    async () => ({ error: { code: '42P01', message: 'relation does not exist' } }),
    () => { throw new Error('연결 실패'); },
  ]) {
    supabase.from = (table) => (table === 'ai_usage' ? { insert } : originalFrom(table));
    for (const path of ['/api/chat', '/api/chat/stream']) {
      setClaudeReply(reply(SECRET));
      const res = await post(path, { conversation_id: A.conversation, message: '비밀 질문' });
      assert.equal(res.status, 200);
      assert.match(res.text, new RegExp(SECRET));
    }
  }
  assert.equal(errors.mock.callCount(), 4);
  assert.doesNotMatch(JSON.stringify(errors.mock.calls.map((c) => c.arguments)), /비밀/);
});

test('GET /api/ai-usage: 1000행이 넘어도 모두 더하고 12개월보다 오래된 기록은 뺀다', async () => {
  const usage = { user_id: USERS.A.id, feature: 'chat', model: DEFAULT_MODEL, input_tokens: 1, output_tokens: 1 };
  const now = new Date().toISOString();
  supabase.seed('ai_usage', Array.from({ length: 1200 }, (_, i) => ({ ...usage, id: `row-${String(i).padStart(4, '0')}`, created_at: now })));
  supabase.seed('ai_usage', [{ ...usage, id: 'old', created_at: '2020-01-01T00:00:00Z' }]);
  const res = await http('get', '/api/ai-usage').set(auth(USERS.A));
  assert.equal(res.status, 200);
  assert.equal(res.body.data.months.length, 1);
  assert.equal(res.body.data.months[0].calls, 1201); // 시드 1행 포함
  assert.match(res.body.data.prices_checked_at, /^\d{4}-\d{2}-\d{2}$/);
});
