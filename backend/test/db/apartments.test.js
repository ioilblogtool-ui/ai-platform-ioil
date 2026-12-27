// 관심 단지 저장을 실제 DB(로컬 Supabase)에 대고 확인: 중복 방지, 숫자 형식 왕복, 제약, API.
// 가상의 시·군·구 코드 00000만 쓰고 끝나면 지운다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, USER_B } = require('../helpers/aa-env');
const { kstDate } = require('../../lib/kst');

describe('아파트 실거래 on local DB', { skip: dbSkipReason }, () => {
  const LAWD = '00000';
  const YM = kstDate().slice(0, 7);
  let db, api, collect, complexId, watchId, rows;
  const trade = (over = {}) => ({ umd: '가상동', jibun: '1', name: '가상단지', seq: 'x-1', kind: 'sale', date: `${YM}-01`, area: 84.93, floor: 5, price: 780_000_000, monthlyRent: 0, canceled: false, contract: '', renewalRight: false, dealing: '중개거래', ...over });
  const run = () => collect([LAWD], { fetchMonth: async (source, _code, ym) => (ym === YM.replace('-', '') ? rows[source] : []), wait: async () => {} });
  const saved = async () => (await db.from('apt_trades').select('*').eq('complex_id', complexId).order('kind').order('floor').order('ordinal')).data;
  const clean = () => db.from('apt_complexes').delete().eq('lawd_cd', LAWD);

  before(async () => {
    api = require('../helpers/aa-api').api((await getTokens()).B);
    db = require('../../lib/supabase');
    ({ collect } = require('../../lib/realestate/collect'));
    await clean();
    const complex = await db.from('apt_complexes').insert({ lawd_cd: LAWD, umd: '가상동', jibun: '1', apt_key: 'x-1', apt_seq: 'x-1', name: '가상단지', names: ['가상단지'], sole_on_lot: true, areas: [84] }).select().single();
    assert.equal(complex.error, null);
    complexId = complex.data.id;
    const watch = await db.from('apt_watches').insert({ user_id: USER_B, complex_id: complexId, area_group: 84, target_price: 700_000_000 }).select().single();
    assert.equal(watch.error, null);
    watchId = watch.data.id;
  });
  after(async () => { if (db) await clean(); });

  it('다시 수집해도 같은 거래가 늘지 않고, 해제와 새 거래를 반영한다', async () => {
    rows = { sale: [trade(), trade()], rent: [trade({ seq: null, kind: 'wolse', price: 50_000_000, monthlyRent: 1_200_000, contract: '신규' })] };
    await run();
    const first = await saved();
    assert.deepEqual(first.map((t) => [t.kind, t.ordinal, t.first_seen_at]), [['sale', 0, null], ['sale', 1, null], ['wolse', 0, null]]);
    await run();
    assert.deepEqual((await saved()).map((t) => t.id), first.map((t) => t.id));
    rows.sale = [trade({ canceled: true }), trade({ floor: 9 })];
    await run();
    const next = (await saved()).filter((t) => t.kind === 'sale');
    assert.deepEqual(next.map((t) => [t.floor, t.canceled, !!t.first_seen_at]), [[5, true, false], [9, false, true]]);
  });

  it('API가 요약과 상세를 돌려준다', async () => {
    const list = await api.get('/api/my-ai/apartments');
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const mine = list.body.data.watches.find((w) => w.id === watchId);
    assert.deepEqual([mine.summary.lastSale.price, mine.summary.newTrades, mine.target_price], [780_000_000, 1, 700_000_000]);
    const detail = await api.get(`/api/my-ai/apartments/${watchId}`);
    assert.equal(detail.body.data.monthly.at(-1).sale, 780_000_000);
    assert.equal(detail.body.data.trades[0].area, 84.93);
  });

  it('같은 단지와 면적을 두 번 등록하거나 잘못된 값을 넣으면 DB가 거부한다', async () => {
    const watch = (over) => db.from('apt_watches').insert({ user_id: USER_B, complex_id: complexId, area_group: 84, ...over });
    assert.equal((await watch({})).error?.code, '23505');
    assert.equal((await watch({ area_group: 59, role: 'x' })).error?.code, '23514');
    assert.equal((await watch({ area_group: 59, target_price: 0 })).error?.code, '23514');
  });
});
