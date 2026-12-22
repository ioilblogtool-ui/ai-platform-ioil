// GET /api/conversations/search: 내 대화 본문만, 대화마다 한 줄
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;
const search = (q) => http('get', `/api/conversations/search?q=${encodeURIComponent(q)}`).set(auth(USERS.A));

beforeEach(() => {
  resetDb();
  seedUser('A');
  seedUser('B');
  supabase.seed('conversations', [{ id: 'a-conv-2', user_id: USERS.A.id, title: '두 번째' }]);
  supabase.seed('messages', [
    { id: 'm1', conversation_id: A.conversation, role: 'user', content: '전세 대출 금리 알려줘', created_at: '2026-12-01T00:00:00Z' },
    { id: 'm2', conversation_id: A.conversation, role: 'assistant', content: '대출 금리는 연 4% 안팎입니다', created_at: '2026-12-01T00:01:00Z' },
    { id: 'm3', conversation_id: 'a-conv-2', role: 'user', content: '100% 확실한가요? 대출 API', created_at: '2026-12-02T00:00:00Z' },
    { id: 'm4', conversation_id: IDS.B.conversation, role: 'user', content: 'B의 대출 금리 대화', created_at: '2026-12-03T00:00:00Z' },
  ]);
});

test('본문이 맞는 내 대화를 최근 순으로 한 번씩 돌려준다', async () => {
  const res = await search('대출');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(d => d.conversation_id), ['a-conv-2', A.conversation]);
  assert.equal(res.body.data[1].snippet, '대출 금리는 연 4% 안팎입니다');
});

test('다른 사용자의 대화는 나오지 않는다', async () => {
  const res = await search('B의 대출');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, []);
});

// %·_ 이스케이프는 단위 테스트(messageSearch.test.js)가 본다. 가짜 DB의 ilike는 이스케이프를 흉내 내지 않는다
test('대소문자를 무시한다', async () => {
  assert.deepEqual((await search('api')).body.data.map(d => d.conversation_id), ['a-conv-2']);
});

test('검색어가 2자 미만이거나 100자를 넘으면 400', async () => {
  assert.equal((await search(' a ')).status, 400);
  assert.equal((await search('x'.repeat(101))).status, 400);
  assert.equal((await http('get', '/api/conversations/search').set(auth(USERS.A))).status, 400);
});
