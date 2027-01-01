// 콘텐츠 스튜디오를 실제 DB(로컬 Supabase)에 대고 확인: 중복 방지, 수집 중 상태 유지, 함께 지우기, 직접 접근 차단.
// 테스트 사용자 B로만 쓰고 끝나면 이 테스트가 만든 브랜드를 지운다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, USER_B } = require('../helpers/aa-env');

describe('콘텐츠 스튜디오 on local DB', { skip: dbSkipReason }, () => {
  const NAME = '[aa-test] 스튜디오';
  let db, collectBrand, brand;
  const topics = async () => (await db.from('studio_topics').select('*').eq('brand_id', brand.id).order('title')).data;
  const run = (rows, now) => collectBrand(brand, { sources: [{ name: '예시', read: async () => rows }], now });
  const clean = () => db.from('studio_brands').delete().eq('user_id', USER_B).eq('name', NAME);

  before(async () => {
    db = require('../../lib/supabase');
    ({ collectBrand } = require('../../lib/studio/collect'));
    await clean();
    const { data, error } = await db.from('studio_brands').insert({ user_id: USER_B, name: NAME }).select().single();
    assert.equal(error, null);
    brand = data;
  });
  after(async () => { if (db) await clean(); });

  it('다시 모아도 한 번만 들어가고 고른 상태가 남는다', async () => {
    const item = { title: 'Tool', url: 'https://example.test/1', popularity: 3, unit: '점', at: '2027-01-10T00:00:00Z' };
    await run([item], '2027-01-10T00:00:00.000Z');
    await db.from('studio_topics').update({ status: 'waiting' }).eq('brand_id', brand.id);
    await run([{ ...item, popularity: 8 }], '2027-01-11T00:00:00.000Z');
    const [only, ...rest] = await topics();
    assert.deepEqual([only.status, only.popularity, rest.length], ['waiting', 8, 0]);
  });

  it('주소 없는 소재는 여럿 둘 수 있고, 잘못된 주소는 막는다', async () => {
    const row = (over) => ({ user_id: USER_B, brand_id: brand.id, origin: 'manual', title: '직접', ...over });
    assert.equal((await db.from('studio_topics').insert([row(), row()])).error, null);
    assert.equal((await db.from('studio_topics').insert(row({ url: 'javascript:alert(1)' }))).error.code, '23514');
    assert.equal((await db.from('studio_topics').insert(row({ url: 'https://example.test/1', url_key: 'example.test/1' }))).error.code, '23505');
    assert.equal((await db.from('studio_brands').insert({ user_id: USER_B, name: NAME })).error.code, '23505');
  });

  it('브랜드를 지우면 소재도 지워진다', async () => {
    await clean();
    assert.deepEqual(await topics(), []);
  });
});
