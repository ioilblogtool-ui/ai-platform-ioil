// 채팅: 모델 선택과 Claude 응답 읽기 (가짜 SDK가 돌려준 응답으로 확인)
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');
const { CHAT_MODELS, DEFAULT_MODEL } = require('../../lib/claudeModels');

const A = IDS.A;
const send = (path, body) => http('post', path).set(auth(USERS.A)).send({ conversation_id: A.conversation, message: '안녕', ...body });
const reply = (content, stop_reason = 'end_turn') => ({ content, stop_reason, usage: { input_tokens: 10, output_tokens: 5 } });
const THINKING = { type: 'thinking', thinking: '', signature: 's' };
const answers = () => supabase.rows('messages').filter((m) => m.conversation_id === A.conversation && m.role === 'assistant').map((m) => m.content);

beforeEach(() => {
  resetDb();
  seedUser('A');
  setClaudeReply(reply([THINKING, { type: 'text', text: '반갑습니다' }]));
});

for (const path of ['/api/chat', '/api/chat/stream']) {
  test(`${path}: 고른 모델로 부르고, 없으면 기본 모델을 쓴다`, async () => {
    for (const key of [undefined, ...Object.keys(CHAT_MODELS)]) {
      claudeCalls.length = 0;
      assert.equal((await send(path, { model: key })).status, 200);
      const expected = CHAT_MODELS[key ?? 'basic'];
      assert.equal(claudeCalls[0].params.model, expected.model);
      assert.equal(claudeCalls[0].params.output_config.effort, expected.effort);
    }
    assert.equal(CHAT_MODELS.basic.model, DEFAULT_MODEL);
  });

  test(`${path}: 목록에 없는 모델은 400, Claude를 부르지 않는다`, async () => {
    for (const model of ['claude-fable-5-2', 'constructor', '', 1, ['deep']]) {
      const res = await send(path, { model });
      assert.equal(res.status, 400, JSON.stringify(model));
      assert.equal(res.body.code, 'INVALID_MODEL');
    }
    assert.equal(claudeCalls.length, 0);
  });

  test(`${path}: 생각 블록이 먼저 와도 답변 글만 저장한다`, async () => {
    const before = answers().length;
    const res = await send(path);
    assert.match(res.text, /반갑습니다/);
    assert.equal(answers().length, before + 1);
    assert.equal(answers().at(-1), '반갑습니다');
  });

  test(`${path}: 거절한 답은 안내 문구를 보내고 저장하지 않는다`, async () => {
    const before = answers().length;
    setClaudeReply(reply([], 'refusal'));
    const res = await send(path);
    if (path === '/api/chat') assert.equal(res.status, 422);
    assert.match(res.text, /답할 수 없다고/);
    assert.equal(answers().length, before);
  });
}

test('/api/chat: 생각만 하고 끝난 빈 답은 오류로 처리한다', async () => {
  setClaudeReply(reply([THINKING], 'max_tokens'));
  assert.equal((await send('/api/chat')).status, 500);
});
