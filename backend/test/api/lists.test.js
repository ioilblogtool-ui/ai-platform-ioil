// 목록 응답에 화면이 쓰는 연결 데이터가 들어 있는지 확인한다.
// (가짜 Supabase는 컬럼 선택을 무시하므로 임베드된 값만 검증된다)
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;
const asA = (path) => http('get', path).set(auth(USERS.A));

beforeEach(() => {
  resetDb();
  seedUser('A');
  seedUser('B');
});

test('contents 목록: 작성된 문서 종류가 들어 있다 (Plan/Design/Dev Req 표시)', async () => {
  const res = await asA('/api/contents');
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 1);
  assert.deepEqual(res.body.data[0].documents.map(d => d.doc_type), ['plan']);
});

test('contents 목록: 문서가 없으면 빈 배열이고 항목은 빠지지 않는다', async () => {
  supabase.seed('content_items', [{ id: 'a-no-docs', user_id: USERS.A.id, title: '문서 없음', content_type: 'report', category: '부동산' }]);
  const res = await asA('/api/contents');
  assert.equal(res.body.total, 2);
  assert.deepEqual(res.body.data.find(i => i.id === 'a-no-docs').documents, []);
});

test('documents·jobs·deployments 목록: 콘텐츠 제목이 content_items에 들어 있다', async () => {
  for (const path of ['/api/documents', '/api/jobs', '/api/deployments']) {
    const res = await asA(path);
    assert.equal(res.status, 200, path);
    assert.equal(res.body.data.length, 1, path);
    assert.equal(res.body.data[0].content_item_id, A.item, path);
    assert.equal(res.body.data[0].content_items?.title, 'A 소유 콘텐츠', path);
  }
});
