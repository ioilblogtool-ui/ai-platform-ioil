// 콘텐츠 스튜디오 API와 수집 저장
const { describe, it, beforeEach, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { collectBrand, collectDue } = require('../../lib/studio/collect');

const BASE = '/api/my-ai/content';
const A = USERS.A;
const send = (method, path, body) => http(method, `${BASE}${path}`).set(auth(A)).send(body);
const NOW = '2027-01-10T00:00:00.000Z';
const item = (n, over = {}) => ({ title: `Tool ${n}`, url: `https://example.test/${n}`, popularity: n, unit: '점', at: NOW, ...over });
const source = (rows, name = '예시') => ({ name, read: async () => rows });
const broken = { name: '고장', read: async () => { throw new Error('HTTP 503'); } };

async function makeBrand(body = {}) {
  const res = await send('post', '/brands', { name: '예시 브랜드', ...body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}
const stored = (id) => supabase.rows('studio_brands').find((b) => b.id === id);
const topics = () => supabase.rows('studio_topics');

describe('콘텐츠 스튜디오', () => {
  const realFetch = globalThis.fetch;
  before(() => { globalThis.fetch = async () => { throw new Error('테스트에서 밖으로 요청하면 안 됩니다'); }; });
  after(() => { globalThis.fetch = realFetch; });
  beforeEach(resetDb);

  it('브랜드와 소재를 만들고 고치고 지운다', async () => {
    const brand = await makeBrand({ tagline: '소개' });
    assert.equal((await send('patch', `/brands/${brand.id}`, { stage: 'active' })).body.data.stage, 'active');
    const made = await send('post', '/topics', { brand_id: brand.id, title: '소재', url: 'https://example.test/a', plan: '해 보기' });
    assert.equal(made.status, 201);
    assert.equal(made.body.data.status, 'waiting');
    assert.equal((await send('post', '/topics', { brand_id: brand.id, title: '또', url: 'https://www.example.test/a/?utm_source=x' })).status, 409);
    assert.equal((await send('patch', `/topics/${made.body.data.id}`, { status: 'testing' })).body.data.status, 'testing');
    const list = (await send('get', '')).body.data;
    assert.deepEqual([list.brands.length, list.topics.length, 'user_id' in list.brands[0], 'url_key' in list.topics[0]], [1, 1, false, false]);
    assert.ok(list.defaults.keywords.length);
    assert.equal((await send('delete', `/topics/${made.body.data.id}`)).status, 200);
    assert.equal((await send('delete', `/brands/${brand.id}`)).status, 200);
    assert.deepEqual(supabase.rows('studio_brands'), []);
  });

  it('잘못된 값은 400, 없는 것은 404', async () => {
    assert.equal((await send('post', '/brands', { name: '' })).status, 400);
    assert.equal((await send('post', '/topics', { title: '소재', brand_id: 'x' })).status, 404);
    assert.equal((await send('patch', '/topics/not-a-uuid', { status: 'done' })).status, 404);
    assert.equal((await send('patch', '/brands/not-a-uuid', { name: 'a' })).status, 404);
    assert.equal((await send('delete', '/brands/not-a-uuid')).status, 404);
  });

  it('수집: 새 소재를 넣고, 다시 모아도 고른 상태와 메모를 지킨다', async () => {
    const brand = stored((await makeBrand()).id);
    await collectBrand(brand, { sources: [source([item(1), item(2)]), broken], now: NOW });
    assert.deepEqual(topics().map((t) => [t.title, t.status, t.origin]), [['Tool 2', 'new', 'collected'], ['Tool 1', 'new', 'collected']]);
    const after = stored(brand.id);
    assert.deepEqual(after.source_results, [{ name: '예시', count: 2, error: '' }, { name: '고장', count: 0, error: 'HTTP 503' }]);
    assert.equal(after.last_success_at, NOW);

    const picked = topics().find((t) => t.title === 'Tool 1');
    await send('patch', `/topics/${picked.id}`, { status: 'waiting', note: '메모' });
    await collectBrand(brand, { sources: [source([item(1, { popularity: 9 }), item(3)])], now: '2027-01-11T00:00:00.000Z' });
    const again = topics().find((t) => t.id === picked.id);
    assert.deepEqual([again.status, again.note, again.popularity, again.first_seen_at], ['waiting', '메모', 9, NOW]);
    assert.equal(topics().length, 3);
  });

  it('수집: 직접 넣은 소재는 그대로, 고르지 않은 오래된 소재만 지운다', async () => {
    const brand = stored((await makeBrand()).id);
    await send('post', '/topics', { brand_id: brand.id, title: '내가 적은 제목', url: 'https://example.test/1' });
    await collectBrand(brand, { sources: [source([item(1), item(2), item(3)])], now: NOW });
    await send('patch', `/topics/${topics().find((t) => t.title === 'Tool 2').id}`, { status: 'dropped' });
    const later = '2027-02-10T00:00:00.000Z';
    await collectBrand(brand, { sources: [source([item(4, { at: later })])], now: later });
    assert.deepEqual(topics().map((t) => t.title).sort(), ['Tool 2', 'Tool 4', '내가 적은 제목']);
  });

  it('수집: 모든 출처가 실패하면 소재를 지우지 않고 성공 시각도 그대로 둔다', async () => {
    const brand = stored((await makeBrand()).id);
    await collectBrand(brand, { sources: [source([item(1)])], now: NOW });
    await collectBrand(brand, { sources: [broken], now: '2027-03-01T00:00:00.000Z' });
    assert.equal(topics().length, 1);
    assert.deepEqual([stored(brand.id).last_success_at, stored(brand.id).last_try_at], [NOW, '2027-03-01T00:00:00.000Z']);
  });

  it('모은 소재는 지울 수 없고, 방금 수집했으면 다시 부르지 않는다', async () => {
    const brand = stored((await makeBrand()).id);
    await collectBrand(brand, { sources: [source([item(1)])], now: new Date().toISOString() });
    assert.equal((await send('delete', `/topics/${topics()[0].id}`)).status, 404);
    assert.equal(topics().length, 1);
    assert.equal((await send('post', `/brands/${brand.id}/collect`)).status, 429);
  });

  it('자동 수집은 켠 브랜드만 부른다', async () => {
    const on = await makeBrand({ auto_collect: true });
    const off = await makeBrand({ name: '꺼 둔 브랜드' });
    await collectDue();
    assert.ok(stored(on.id).last_try_at);
    assert.ok(!stored(off.id).last_try_at);
  });

  it('홈 위젯: 브랜드가 없으면 null, 있으면 상태별 개수', async () => {
    supabase.seed('user_modules', [{ user_id: A.id, module_key: 'content', is_active: true }]);
    const widget = async () => (await http('get', '/api/my-ai/home').set(auth(A))).body.data.widgets.content;
    assert.equal(await widget(), null);
    const brand = stored((await makeBrand()).id);
    await collectBrand(brand, { sources: [source([item(1)])], now: NOW });
    await send('post', '/topics', { brand_id: brand.id, title: '소재' });
    assert.deepEqual(await widget(), { waiting: 1, testing: 0, fresh: 1 });
  });
});
