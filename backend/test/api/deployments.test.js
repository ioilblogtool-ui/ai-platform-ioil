// GET /api/deployments?stats=1: 상태별·플랫폼별 개수는 목록의 필터·limit과 관계없이 내 배포 전체를 센다
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');
const { failWrites } = require('../helpers/failWrites');

const N = 1005; // Supabase가 한 번에 주는 1,000행보다 많다
const asA = (path) => http('get', path).set(auth(USERS.A));

beforeEach(() => {
  resetDb();
  seedUser('A'); // vercel·pending 배포 1건씩
  seedUser('B');
});

test('목록을 필터와 limit으로 줄여도 개수는 전체다', async () => {
  supabase.seed('deployments', Array.from({ length: N }, (_, i) => ({
    id: `many-${String(i).padStart(5, '0')}`, user_id: USERS.A.id, platform: 'cloudflare', environment: 'prod',
    status: i < 5 ? 'failed' : 'success', created_at: '2026-12-01T00:00:00Z',
  })));

  const { status, body } = await asA('/api/deployments?status=failed&limit=2&stats=1');
  assert.equal(status, 200);
  assert.equal(body.data.length, 2);
  assert.equal(body.total, 5);
  assert.deepEqual(body.stats, {
    total: N + 1,
    status: { pending: 1, failed: 5, success: N - 5 },
    platform: { vercel: 1, cloudflare: N },
  });
});

test('배포가 없으면 0이고, stats를 청하지 않으면 응답은 전과 같다', async () => {
  resetDb();
  assert.deepEqual((await asA('/api/deployments?stats=1')).body.stats, { total: 0, status: {}, platform: {} });
  assert.deepEqual(Object.keys((await asA('/api/deployments')).body).sort(), ['data', 'total']);
});

const markSuccess = () => http('post', `/api/deployments/${IDS.A.deployment}/mark-success`).set(auth(USERS.A)).send({});
const item = () => supabase.rows('content_items').find((r) => r.id === IDS.A.item);
const deployment = () => supabase.rows('deployments').find((r) => r.id === IDS.A.deployment);

test('성공 처리하면 배포는 success, 콘텐츠는 deployed가 된다', async () => {
  assert.equal((await markSuccess()).status, 200);
  assert.equal(deployment().status, 'success');
  assert.equal(item().status, 'deployed');
});

test('보관한 콘텐츠는 배포를 성공 처리해도 보관한 채로 둔다', async () => {
  await supabase.from('content_items').update({ status: 'archived' }).eq('id', IDS.A.item);
  assert.equal((await markSuccess()).status, 200);
  assert.equal(deployment().status, 'success');
  assert.equal(item().status, 'archived');
});

test('배포나 콘텐츠를 저장하지 못하면 성공이라고 답하지 않고, 다시 누르면 처리된다', async () => {
  for (const table of ['deployments', 'content_items']) {
    const restore = failWrites(supabase, { table, method: 'update' });
    try { assert.equal((await markSuccess()).status, 500, table); } finally { restore(); }
    assert.notEqual(item().status, 'deployed');
  }
  assert.equal((await markSuccess()).status, 200);
  assert.equal(item().status, 'deployed');
});
