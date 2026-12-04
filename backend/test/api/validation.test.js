// 입력 검증: 잘못된 입력은 400으로 막고, 올바른 입력은 통과시키는지 확인한다.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;
const asA = (method, path) => http(method, path).set(auth(USERS.A));

beforeEach(() => {
  resetDb();
  seedUser('A');
});

// ── 템플릿 content_type: PostgREST .or() 필터 문자열 주입 방지 ──
test('templates: content_type이 허용 값이 아니면 400', async () => {
  for (const bad of ['x', 'report,user_id.neq.0', 'calculator)', '']) {
    if (bad === '') continue; // 빈 값은 필터 미적용 (정상)
    const res = await asA('get', `/api/templates?content_type=${encodeURIComponent(bad)}`);
    assert.equal(res.status, 400, `content_type=${bad} → ${res.status}`);
  }
});

test('templates: content_type이 report/calculator면 200', async () => {
  for (const ok of ['report', 'calculator']) {
    const res = await asA('get', `/api/templates?content_type=${ok}`);
    assert.equal(res.status, 200, `content_type=${ok} → ${res.status}`);
  }
});

// ── 채팅 메시지 ──
test('chat: 메시지가 비었거나 문자열이 아니거나 너무 길면 400 (Claude 호출 없음)', async () => {
  const bodies = [
    { conversation_id: A.conversation },
    { conversation_id: A.conversation, message: '   ' },
    { conversation_id: A.conversation, message: 123 },
    { conversation_id: A.conversation, message: { text: 'hi' } },
    { conversation_id: A.conversation, message: 'a'.repeat(8001) },
  ];
  for (const path of ['/api/chat', '/api/chat/stream']) {
    for (const body of bodies) {
      const res = await asA('post', path).send(body);
      assert.equal(res.status, 400, `${path} ${JSON.stringify(body).slice(0, 60)} → ${res.status}`);
    }
  }
  assert.equal(claudeCalls.length, 0);
});

test('chat: 새 대화는 project_id가 없으면 400 PROJECT_REQUIRED', async () => {
  const res = await asA('post', '/api/chat').send({ message: '안녕' });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'PROJECT_REQUIRED');
});

// ── 콘텐츠 상태 전이 ──
test('contents transition: 단계를 건너뛰면 400, 상태는 그대로', async () => {
  const res = await asA('post', `/api/contents/${A.item}/transition`).send({ status: 'deployed' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body.allowed, ['planned', 'archived']);
  assert.equal(supabase.rows('content_items').find(r => r.id === A.item).status, 'idea');
});

test('contents transition: 허용된 전이는 200, 상태 변경 + 활동 로그 기록', async () => {
  const res = await asA('post', `/api/contents/${A.item}/transition`).send({ status: 'planned' });
  assert.equal(res.status, 200);
  assert.equal(supabase.rows('content_items').find(r => r.id === A.item).status, 'planned');
  const log = supabase.rows('activity_logs').find(l => l.event_type === 'status_changed');
  assert.ok(log, '상태 변경 활동 로그가 없음');
  assert.equal(log.user_id, USERS.A.id);
});

test('contents transition: status가 없으면 400', async () => {
  const res = await asA('post', `/api/contents/${A.item}/transition`).send({});
  assert.equal(res.status, 400);
});

// ── 필수 값 ──
test('contents 생성: 필수 값이 빠지면 400, 있으면 201 (user_id는 서버가 정함)', async () => {
  const missing = await asA('post', '/api/contents').send({ title: '제목만' });
  assert.equal(missing.status, 400);

  const created = await asA('post', '/api/contents').send({
    title: '새 콘텐츠', content_type: 'calculator', category: '부동산',
    user_id: USERS.B.id, // 다른 사용자로 위장 시도 → 무시돼야 함
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.user_id, USERS.A.id);
});

test('documents PATCH: 허용되지 않은 필드(user_id, content_item_id)는 바뀌지 않는다', async () => {
  const res = await asA('patch', `/api/documents/${A.document}`).send({
    content: '수정됨', user_id: USERS.B.id, content_item_id: IDS.B.item,
  });
  assert.equal(res.status, 200);
  const doc = supabase.rows('documents').find(d => d.id === A.document);
  assert.equal(doc.content, '수정됨');
  assert.equal(doc.user_id, USERS.A.id);
  assert.equal(doc.content_item_id, A.item);
});

test('my-ai modules: 알 수 없는 모듈 키는 400', async () => {
  const res = await asA('put', '/api/my-ai/modules/not-a-module').send({ is_active: true });
  assert.equal(res.status, 400);
});

test('my-ai parenting: record_type이 허용 값이 아니면 400', async () => {
  const res = await asA('post', '/api/my-ai/parenting').send({ record_type: 'hack' });
  assert.equal(res.status, 400);
});
