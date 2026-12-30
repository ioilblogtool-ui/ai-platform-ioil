// 템플릿 수정: 수정 폼에서 바꾼 칸이 모두 저장되고, 문서 유형마다 기본 템플릿은 하나만 남는지 확인한다.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');
const { failWrites } = require('../helpers/failWrites');

const ID = IDS.A.template;
const patch = (body) => http('patch', `/api/templates/${ID}`).set(auth(USERS.A)).send(body);
const row = (id = ID) => supabase.rows('doc_templates').find(r => r.id === id);

beforeEach(() => {
  resetDb();
  seedUser('A');
  seedUser('B');
});

test('문서 유형을 바꿔 저장한다', async () => {
  const res = await patch({ doc_type: 'design' });
  assert.equal(res.status, 200);
  assert.equal(row().doc_type, 'design');
});

test('콘텐츠 유형을 공통(null)으로 되돌린다. 빈 문자열도 공통이다', async () => {
  for (const empty of [null, '']) {
    row().content_type = 'report';
    await patch({ content_type: 'report' });
    const res = await patch({ content_type: empty });
    assert.equal(res.status, 200);
    assert.equal(row().content_type, null);
  }
});

test('허용하지 않는 유형은 400이고 기본 템플릿도 그대로다', async () => {
  supabase.seed('doc_templates', [{ id: 'tpl-default', user_id: USERS.A.id, name: '기본', doc_type: 'plan', content: 'x', is_default: true }]);
  for (const bad of [{ doc_type: 'memo' }, { doc_type: null }, { content_type: 'video' }]) {
    const res = await patch({ ...bad, is_default: true });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal(row('tpl-default').is_default, true);
  assert.equal(row().doc_type, 'plan');
});

test('기본 템플릿의 문서 유형을 바꾸면 옮겨 간 유형의 이전 기본만 해제한다', async () => {
  supabase.seed('doc_templates', [
    { id: 'tpl-plan', user_id: USERS.A.id, name: '기획 기본', doc_type: 'plan', content: 'x', is_default: true },
    { id: 'tpl-design', user_id: USERS.A.id, name: '설계 기본', doc_type: 'design', content: 'x', is_default: true },
    { id: 'tpl-other-user', user_id: USERS.B.id, name: '남의 기본', doc_type: 'design', content: 'x', is_default: true },
  ]);
  const res = await patch({ doc_type: 'design', is_default: true });
  assert.equal(res.status, 200);
  assert.equal(row().is_default, true);
  assert.equal(row('tpl-design').is_default, false);
  assert.equal(row('tpl-plan').is_default, true);
  assert.equal(row('tpl-other-user').is_default, true);
});

test('is_default를 보내지 않아도 기본 템플릿이 옮겨 가면 그 유형의 기본은 하나다', async () => {
  await patch({ is_default: true });
  supabase.seed('doc_templates', [{ id: 'tpl-design', user_id: USERS.A.id, name: '설계 기본', doc_type: 'design', content: 'x', is_default: true }]);
  await patch({ doc_type: 'design' });
  assert.equal(row().is_default, true);
  assert.equal(row('tpl-design').is_default, false);
});

// ── 새 템플릿 ──
const DEFAULT = { id: 'tpl-default', user_id: USERS.A.id, name: '기본', doc_type: 'plan', content: 'x', is_default: true };
const create = (body) => http('post', '/api/templates').set(auth(USERS.A)).send({ name: '새 기본', doc_type: 'plan', content: 'y', is_default: true, ...body });
const mine = () => supabase.rows('doc_templates').filter((r) => r.user_id === USERS.A.id);

test('새 기본 템플릿을 만들면 이전 기본만 해제한다', async () => {
  supabase.seed('doc_templates', [DEFAULT]);
  const res = await create();
  assert.equal(res.status, 201);
  assert.deepEqual(mine().filter((r) => r.is_default).map((r) => r.id), [res.body.id]);
});

test('새 템플릿의 유형이 잘못되면 400이고 이전 기본은 그대로다', async () => {
  supabase.seed('doc_templates', [DEFAULT]);
  for (const bad of [{ doc_type: 'memo' }, { content_type: 'video' }]) {
    assert.equal((await create(bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal(row('tpl-default').is_default, true);
});

test('저장하지 못하면 이전 기본이 그대로 남고, 기본이 둘이 되지 않는다', async () => {
  supabase.seed('doc_templates', [DEFAULT]);
  const count = mine().length;
  for (const [method, send] of [['insert', create], ['update', () => patch({ is_default: true })], ['update', create]]) {
    const restore = failWrites(supabase, { table: 'doc_templates', method });
    try { assert.equal((await send()).status, 500, method); } finally { restore(); }
    assert.deepEqual(mine().filter((r) => r.is_default).map((r) => r.id), ['tpl-default']);
    assert.equal(mine().length, count);
  }
});
