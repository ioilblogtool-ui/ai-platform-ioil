// GET /api/deployments?stats=1: 상태별·플랫폼별 개수는 목록의 필터·limit과 관계없이 내 배포 전체를 센다
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { seedUser } = require('../helpers/fixtures');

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
