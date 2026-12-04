// AI 호출 제한(aiRateLimit)이 실제 라우트에 걸려 있는지 확인한다.
// 제한 값은 모듈 로드 시점에 읽으므로 testApp을 불러오기 전에 설정한다 (node --test는 파일마다 별도 프로세스).
process.env.AI_RATE_LIMIT_MAX = '2';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { USERS, resetDb, auth, http, claudeCalls } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

beforeEach(() => {
  resetDb();
  seedUser('A');
  seedUser('B');
});

// 빈 메시지 → 제한기는 통과(횟수 차감)하고 핸들러에서 400. Claude는 호출되지 않는다.
const emptyChat = (user) =>
  http('post', '/api/chat').set(auth(user)).send({ conversation_id: IDS.A.conversation, message: '' });

test('한도(2회)를 넘긴 3번째 AI 요청은 429 + Retry-After', async () => {
  const statuses = [];
  let last;
  for (let i = 0; i < 3; i++) { last = await emptyChat(USERS.A); statuses.push(last.status); }
  assert.deepEqual(statuses, [400, 400, 429]);
  assert.equal(last.body.code, 'AI_RATE_LIMITED');
  assert.ok(Number(last.headers['retry-after']) > 0);
  assert.equal(claudeCalls.length, 0);
});

test('제한은 사용자별이다: A가 막혀도 B는 통과', async () => {
  // 앞 테스트에서 A는 이미 한도를 넘겼다 (같은 프로세스, 같은 윈도우)
  assert.equal((await emptyChat(USERS.A)).status, 429);
  assert.equal((await emptyChat(USERS.B)).status, 400);
});

test('제한은 AI 라우트끼리 공유되고, 일반 라우트에는 걸리지 않는다', async () => {
  const gen = await http('post', '/api/generate/plan').set(auth(USERS.A)).send({ content_item_id: IDS.A.item });
  assert.equal(gen.status, 429, 'AI 생성 라우트도 같은 한도를 써야 함');

  const list = await http('get', '/api/contents').set(auth(USERS.A));
  assert.equal(list.status, 200, '일반 조회 라우트는 제한 대상이 아님');
});
