// HTTP 계층 회귀: 본문 크기 한도·잘못된 JSON 처리, 인증된 기본 쓰기, AA 타입 레지스트리 캐시.
// (AA 병합 시 app.js에 합친 미들웨어 순서가 기존 라우트와 AA 라우트 양쪽에서 맞게 동작하는지 본다)
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;
const asA = (method, path) => http(method, path).set(auth(USERS.A));
const padding = (kb) => 'x'.repeat(kb * 1024);

beforeEach(() => {
  resetDb();
  seedUser('A');
});

// ── 본문 파서 ──
test('일반 경로: 100KB를 넘는 본문은 413 PAYLOAD_TOO_LARGE (JSON 응답)', async () => {
  const res = await asA('post', '/api/contents').send({ title: 't', content_type: 'report', category: 'c', notes: padding(150) });
  assert.equal(res.status, 413);
  assert.equal(res.body.code, 'PAYLOAD_TOO_LARGE');
});

test('잘못된 JSON은 400 VALIDATION_FAILED (JSON 응답)', async () => {
  const res = await asA('post', '/api/contents').set('Content-Type', 'application/json').send('{"title": ');
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'VALIDATION_FAILED');
});

test('AA 설계 저장 경로는 100KB를 넘어도 파서를 통과하고, 2MB를 넘으면 413', async () => {
  const path = `/api/aa/projects/${A.aaProject}/architecture/draft`;
  const ok = await asA('put', path).send({ baseRevision: 1, model: { note: padding(600) } });
  assert.notEqual(ok.body.code, 'PAYLOAD_TOO_LARGE', `600KB가 막힘: ${ok.status}`);

  const tooBig = await asA('put', path).send({ baseRevision: 1, model: { note: padding(2200) } });
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.body.code, 'PAYLOAD_TOO_LARGE');
});

test('AA 프로젝트 파일 가져오기는 100KB를 넘어도 파서를 통과하고, 4MB를 넘으면 413', async () => {
  const ok = await asA('post', '/api/aa/projects/import/preview').send({ file: { note: padding(1500) } });
  assert.deepEqual([ok.status, ok.body.code], [400, 'INVALID_FILE']);
  assert.equal((await asA('post', '/api/aa/projects/import').send({ file: { note: padding(4200) } })).status, 413);
});

test('AA 수동 리뷰 경로는 100KB를 넘어도 파서를 통과한다 (한도 1MB)', async () => {
  const res = await asA('post', `/api/aa/projects/${A.aaProject}/reviews/manual`).send({ answer: { text: padding(300) } });
  assert.notEqual(res.body.code, 'PAYLOAD_TOO_LARGE', `300KB가 막힘: ${res.status}`);
});

test('AA 이외 경로의 큰 본문은 AA 한도를 물려받지 않는다', async () => {
  const res = await asA('post', `/api/aa/projects/${A.aaProject}/notes`).send({ body: padding(300) });
  assert.equal(res.status, 413);
});

// ── 인증된 기본 쓰기 (가짜 DB) ──
test('Content Ops: 콘텐츠 생성 → 문서 생성 → 문서 수정', async () => {
  const item = await asA('post', '/api/contents').send({ title: '쓰기 확인', content_type: 'report', category: '부동산' });
  assert.equal(item.status, 201);
  const doc = await asA('post', '/api/documents').send({ content_item_id: item.body.id, doc_type: 'plan', content: '초안' });
  assert.equal(doc.status, 201, JSON.stringify(doc.body));
  const docId = doc.body.id ?? doc.body.data?.id;
  const patched = await asA('patch', `/api/documents/${docId}`).send({ content: '수정' });
  assert.equal(patched.status, 200);
  assert.equal(supabase.rows('documents').find(d => d.id === docId).content, '수정');
});

test('가계부: 입력 201, user_id는 서버가 정한다', async () => {
  const res = await asA('post', '/api/my-ai/budget').send({ record_type: 'expense', category: '식비', amount: 1000, recorded_at: '2026-12-01' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.user_id, USERS.A.id);
});

// ── AA 타입 레지스트리·패턴 캐시 ──
for (const name of ['types', 'patterns']) test(`AA ${name}: no-cache + ETag, 같은 ETag면 304`, async () => {
  const first = await asA('get', `/api/aa/meta/${name}`);
  assert.equal(first.status, 200);
  assert.equal(first.headers['cache-control'], 'private, no-cache');
  assert.ok(first.headers.etag, 'ETag 없음');
  const again = await asA('get', `/api/aa/meta/${name}`).set('If-None-Match', first.headers.etag);
  assert.equal(again.status, 304);
});

test('모든 응답에 nosniff가 있고 서버 종류를 알리지 않는다', async () => {
  for (const res of [await http('get', '/health'), await http('get', '/api/contents'), await asA('get', '/api/contents')]) {
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-powered-by'], undefined);
  }
});
