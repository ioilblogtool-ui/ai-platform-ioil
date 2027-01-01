// 관심 단지: 수집 결과 저장(중복·해제·정정·실패)과 API. 실거래가 API는 부르지 않고 가짜 응답을 쓴다
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { collect, loadListing } = require('../../lib/realestate/collect');
const { kstDate } = require('../../lib/kst');

const LAWD = '11110';
const YM = kstDate().slice(0, 7);
// 이번 달 첫 월요일. 일요일에는 더 긴 기간을 받으므로 요일을 정해 두고, 달이 바뀌어도 가짜 거래가 수집 기간 안에 있게 한다
const MONDAY = [1, 2, 3, 4, 5, 6, 7].map((d) => `${YM}-0${d}T00:00:00.000Z`).find((at) => new Date(at).getUTCDay() === 1);
const trade = (over = {}) => ({
  umd: '가상동', jibun: '1', name: '가상단지', seq: `${LAWD}-1`, buildYear: 2000, kind: 'sale', date: `${YM}-01`, area: 84.9, floor: 5, price: 700_000_000, monthlyRent: 0,
  canceled: false, contract: '', renewalRight: false, dealing: '중개거래', ...over,
});
let months; // 가짜 API: { sale: 이번 달 거래, rent: 이번 달 거래 }
let calls;
const fetchMonth = async (source, lawdCd, ym) => { calls.push(`${source} ${lawdCd} ${ym}`); return ym === YM.replace('-', '') ? months[source] : []; };
const run = (now) => collect([LAWD], { fetchMonth, wait: async () => {}, now });
const send = (method, path = '', body, user = USERS.A) => { const r = http(method, `/api/my-ai/apartments${path}`).set(auth(user)); return body === undefined ? r : r.send(body); };
const trades = () => supabase.rows('apt_trades');
const complex = () => supabase.rows('apt_complexes')[0];

function seedWatch() {
  supabase.seed('apt_complexes', [{ id: 'c1', lawd_cd: LAWD, umd: '가상동', jibun: '1', apt_key: `${LAWD}-1`, apt_seq: `${LAWD}-1`, name: '가상단지', names: ['가상단지'], sole_on_lot: true, build_year: 2000, areas: [84], backfilled_at: null, last_try_at: null, last_success_at: null, error: '' }]);
  supabase.seed('apt_watches', [{ id: '90000000-0000-4000-8000-000000000001', user_id: USERS.A.id, complex_id: 'c1', area_group: 84, role: 'own', target_kind: 'sale', target_price: null, note: '' }]);
}

const originalError = console.error;
beforeEach(() => { resetDb(); months = { sale: [trade()], rent: [] }; calls = []; process.env.MOLIT_API_KEY = 'test'; console.error = () => {}; });
afterEach(() => { delete process.env.MOLIT_API_KEY; console.error = originalError; });

test('처음에는 3년 치를 받고, 다음부터는 최근 달만 받는다', async () => {
  seedWatch();
  await run();
  assert.equal(calls.length, 72);
  assert.equal(trades()[0].first_seen_at, null);
  assert.ok(complex().backfilled_at);
  calls = [];
  months.sale.push(trade({ floor: 9 }));
  await run(MONDAY);
  assert.equal(calls.length, 8);
  assert.deepEqual(trades().map((t) => [t.floor, t.first_seen_at]), [[5, null], [9, MONDAY]]);
});

test('같은 자료를 다시 받아도 늘지 않고, 내용이 같은 두 거래는 둘 다 남는다', async () => {
  seedWatch();
  months.sale = [trade(), trade()];
  await run(); await run();
  assert.deepEqual(trades().map((t) => t.ordinal), [0, 1]);
});

test('해제는 표시를 바꾸고, 정정되어 사라진 거래는 지운다', async () => {
  seedWatch();
  months.sale = [trade(), trade({ floor: 7 })];
  await run();
  months.sale = [trade({ canceled: true })];
  await run();
  assert.deepEqual(trades().map((t) => [t.floor, t.canceled]), [[5, true]]);
});

test('다른 단지의 거래는 저장하지 않고, 전월세는 지번으로 잇는다', async () => {
  seedWatch();
  months = { sale: [trade(), trade({ seq: `${LAWD}-2`, name: '다른단지' })], rent: [trade({ seq: null, name: '가상단지아파트', kind: 'jeonse', price: 400_000_000 })] };
  await run();
  assert.deepEqual(trades().map((t) => t.kind), ['sale', 'jeonse']);
});

test('수집에 실패하면 저장된 거래를 지키고 이유를 남긴다', async () => {
  seedWatch();
  await run();
  await collect([LAWD], { fetchMonth: async () => { throw new Error('비밀 주소'); }, wait: async () => {} });
  assert.equal(trades().length, 1);
  assert.equal(complex().error, '실거래를 저장하지 못했습니다.');
  await run();
  assert.equal(complex().error, '');
});

test('갑자기 지역 전체가 0건이면 저장된 거래를 지우지 않는다', async () => {
  seedWatch();
  months.sale = [1, 2, 3, 4, 5].map((floor) => trade({ floor }));
  await run();
  months.sale = [];
  await run();
  assert.equal(trades().length, 5);
  assert.match(complex().error, /비어 있어/);
});

test('단지를 찾아 등록하고, 요약과 상세를 본다', async () => {
  await loadListing(LAWD, { fetchMonth });
  const found = (await send('get', `/complexes?lawd_cd=${LAWD}`)).body.data;
  assert.deepEqual(found.map((c) => [c.name, c.key, c.areas, c.sales]), [['가상단지', `${LAWD}-1`, [84], 1]]);
  const pick = { lawd_cd: LAWD, umd: found[0].umd, jibun: found[0].jibun, key: found[0].key };

  assert.equal((await send('post', '', { ...pick, key: '없음', area_group: 84 })).status, 400);
  assert.equal((await send('post', '', { ...pick, area_group: 59 })).status, 400);
  assert.equal((await send('post', '', { ...pick, area_group: 84, target_price: -1 })).status, 400);

  // 등록하면 뒤에서 수집이 시작되므로 이미 받은 단지로 만들어 둔다
  supabase.seed('apt_complexes', [{ id: 'c1', lawd_cd: LAWD, umd: '가상동', jibun: '1', apt_key: `${LAWD}-1`, backfilled_at: '2026-12-01T00:00:00Z', error: '' }]);
  const created = await send('post', '', { ...pick, name: '바꾼 이름', area_group: 84, role: 'own', target_price: 650_000_000 });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.complex.name, '가상단지');
  assert.equal((await send('post', '', { ...pick, area_group: 84 })).status, 409);

  await run();
  const [watch] = (await send('get')).body.data.watches;
  assert.deepEqual([watch.role, watch.summary.lastSale.price, watch.complex.district, watch.complex.running], ['own', 700_000_000, '서울특별시 종로구', false]);
  const detail = (await send('get', `/${watch.id}`)).body.data;
  assert.equal(detail.monthly.length, 36);
  assert.deepEqual([detail.monthly.at(-1).sale, detail.trades.length], [700_000_000, 1]);

  assert.equal((await send('patch', `/${watch.id}`, { note: ' 메모 ', target_price: null })).body.data.note, '메모');
  assert.equal((await send('patch', `/${watch.id}`, { user_id: USERS.B.id })).status, 400);
  assert.equal((await send('delete', `/${watch.id}`)).status, 200);
  assert.deepEqual((await send('get')).body.data.watches, []);
  assert.equal(trades().length, 1);
});

test('두 번 신고된 전월세는 저장은 그대로 하고 화면에는 한 건으로 보낸다', async () => {
  seedWatch();
  const rent = trade({ kind: 'jeonse', price: 400_000_000 });
  months.rent = [rent, { ...rent }];
  await run();
  assert.equal(trades().length, 3);
  const [watch] = (await send('get')).body.data.watches;
  assert.equal(watch.summary.jeonseRatio.jeonses, 1);
  const detail = (await send('get', `/${watch.id}`)).body.data;
  assert.deepEqual([detail.trades.length, detail.monthly.at(-1).jeonses], [2, 1]);
});

test('인증키가 없으면 찾기와 수집만 막고 목록은 보인다', async () => {
  seedWatch();
  delete process.env.MOLIT_API_KEY;
  const list = await send('get');
  assert.deepEqual([list.status, list.body.data.enabled, list.body.data.watches.length], [200, false, 1]);
  assert.equal((await send('get', `/complexes?lawd_cd=${LAWD}`)).body.code, 'MOLIT_DISABLED');
  assert.equal((await send('post', '/collect')).body.code, 'MOLIT_DISABLED');
});

test('방금 수집했으면 다시 수집하지 않는다', async () => {
  seedWatch();
  await run();
  assert.equal((await send('post', '/collect')).status, 429);
  assert.equal((await send('post', '/collect', undefined, USERS.B)).status, 400);
});

test('없는 시·군·구는 거절한다', async () => assert.equal((await send('get', '/complexes?lawd_cd=99999')).status, 400));
