// 아파트 실거래: API 응답 해석, 단지 구분, 숫자 계산. 단지와 금액은 모두 가상이다
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { parsePage, toTrade, fetchMonth } = require('../lib/realestate/molit');
const { listComplexes, belongsTo, normName, areaGroup } = require('../lib/realestate/complexes');
const { monthsBefore, mergeRents, summarize, monthly } = require('../lib/realestate/summary');
const DISTRICTS = require('../lib/realestate/districts.json');

const xml = (items, total = items.length) => `<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${items.map((i) => `<item>${i}</item>`).join('')}</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>${total}</totalCount></body></response>`;
const fields = (o) => Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join('');
const SALE = { sggCd: 11110, umdNm: '가상동', jibun: '10-1', aptNm: '가상 A&amp;B', aptSeq: '11110-1', excluUseAr: '84.93', dealYear: 2026, dealMonth: 3, dealDay: 5, dealAmount: ' 78,000', floor: 12, buildYear: 1995, cdealType: ' ', dealingGbn: '중개거래' };
const RENT = { umdNm: '가상동', jibun: '10-1', aptNm: '가상A&amp;B아파트', excluUseAr: '84.93', dealYear: 2026, dealMonth: 3, dealDay: 6, deposit: '5,000', monthlyRent: 120, floor: 3, contractType: '갱신', useRRRight: '사용' };

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; delete process.env.MOLIT_API_KEY; });

test('매매와 전월세 항목을 원 단위 거래로 읽는다', () => {
  const sale = toTrade(fields(SALE), 'sale');
  assert.deepEqual([sale.name, sale.seq, sale.date, sale.price, sale.kind, sale.floor, sale.canceled], ['가상 A&B', '11110-1', '2026-03-05', 780_000_000, 'sale', 12, false]);
  const rent = toTrade(fields(RENT), 'rent');
  assert.deepEqual([rent.kind, rent.price, rent.monthlyRent, rent.contract, rent.renewalRight, rent.seq], ['wolse', 50_000_000, 1_200_000, '갱신', true, null]);
  assert.equal(toTrade(fields({ ...RENT, monthlyRent: 0 }), 'rent').kind, 'jeonse');
  assert.equal(toTrade(fields({ ...SALE, cdealType: 'O' }), 'sale').canceled, true);
});

test('날짜·면적·금액을 읽지 못하는 항목은 버린다', () => {
  for (const bad of [{ dealDay: 31, dealMonth: 2 }, { excluUseAr: '' }, { dealAmount: '-' }, { dealYear: '' }]) assert.equal(toTrade(fields({ ...SALE, ...bad }), 'sale'), null, JSON.stringify(bad));
});

test('인증키·한도 오류를 구분한다', () => {
  const gateway = (code) => `<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>${code}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`;
  assert.throws(() => parsePage(gateway(30)), { code: 'MOLIT_KEY' });
  assert.throws(() => parsePage(gateway(22)), { code: 'MOLIT_LIMIT' });
  assert.throws(() => parsePage('<html>점검 중</html>'), { code: 'MOLIT_RESPONSE' });
});

test('여러 쪽을 모두 읽고, 끝까지 못 읽으면 실패로 본다', async () => {
  const wait = async () => {};
  const urls = [];
  process.env.MOLIT_API_KEY = 'a%2Bb%3D%3D'; // 포털의 인코딩 키
  globalThis.fetch = async (url) => { urls.push(new URL(url)); return new Response(xml([fields({ ...SALE, floor: urls.length })], 2)); };
  assert.deepEqual((await fetchMonth('sale', '11110', '202603', { wait })).map((t) => t.floor), [1, 2]);
  assert.equal(urls[0].searchParams.get('serviceKey'), 'a+b==');
  globalThis.fetch = async () => new Response(xml([fields(SALE)], 2)); // 쪽 번호를 무시하는 응답
  await assert.rejects(fetchMonth('sale', '11110', '202603', { wait }), { code: 'MOLIT_INCOMPLETE' });
});

test('연결 오류는 한 번 다시 시도하고, 인증키 오류는 바로 멈춘다', async () => {
  let calls = 0;
  process.env.MOLIT_API_KEY = 'secret-key';
  globalThis.fetch = async () => { calls += 1; if (calls === 1) throw new Error('secret-key 주소'); return new Response(xml([fields(SALE)])); };
  assert.equal((await fetchMonth('sale', '11110', '202603', { wait: async () => {} })).length, 1);
  calls = 0;
  globalThis.fetch = async () => { calls += 1; return new Response('', { status: 401 }); };
  await assert.rejects(fetchMonth('sale', '11110', '202603', { wait: async () => {} }), (e) => e.code === 'MOLIT_KEY' && !e.message.includes('secret-key'));
  assert.equal(calls, 1);
});

test('일련번호가 없는 전월세를 지번과 이름으로 같은 단지에 잇는다', () => {
  const sale = toTrade(fields(SALE), 'sale');
  const rent = toTrade(fields(RENT), 'rent');
  const [one, ...rest] = listComplexes([rent, sale, { ...rent, contract: '신규' }]); // 전월세 둘은 두 번 신고된 한 계약
  assert.equal(rest.length, 0);
  assert.deepEqual([one.key, one.sales, one.rents, one.areas, one.soleOnLot], ['11110-1', 1, 1, [84], true]);
});

test('한 지번에 단지가 둘이면 이름이 맞는 쪽에만 잇는다', () => {
  const a = toTrade(fields(SALE), 'sale');
  const b = { ...a, seq: '11110-2', name: '가상 C' };
  const rent = { ...a, seq: null, kind: 'jeonse', name: '가상C아파트' };
  const list = listComplexes([a, b, rent, { ...rent, name: '모르는 이름' }]);
  assert.deepEqual(list.map((c) => [c.key, c.rents]).sort(), [['11110-1', 0], ['11110-2', 1], [normName('모르는 이름'), 1]].sort());
  const row = { apt_seq: '11110-2', umd: '가상동', jibun: '10-1', names: [normName('가상 C')], sole_on_lot: false };
  assert.equal(belongsTo(row, rent), true);
  assert.equal(belongsTo(row, a), false);
  assert.equal(belongsTo(row, { ...rent, name: '모르는 이름' }), false);
  assert.equal(belongsTo({ ...row, sole_on_lot: true }, { ...rent, name: '모르는 이름' }), true);
  assert.equal(belongsTo({ ...row, sole_on_lot: true }, { ...rent, jibun: '10-2' }), false);
});

test('전용면적은 정수로 내려 묶는다', () => assert.deepEqual([84.93, 84.97, 59.99].map(areaGroup), [84, 84, 59]));

let id = 0;
const row = (kind, deal_date, price, over = {}) => ({ id: String(++id), kind, deal_date, price, area: 84.9, floor: 5, canceled: false, contract: '', first_seen_at: null, ...over });
const TODAY = '2026-12-27';

test('해제된 거래와 갱신 전세는 시세에 넣지 않는다', () => {
  const s = summarize([
    row('sale', '2026-12-20', 900, { canceled: true }), row('sale', '2026-12-01', 800), row('sale', '2026-11-01', 700),
    row('jeonse', '2026-12-10', 300, { contract: '갱신' }), row('jeonse', '2026-12-05', 450, { contract: '신규' }), row('wolse', '2026-12-26', 50),
  ], TODAY);
  assert.deepEqual([s.lastSale.price, s.lastJeonse.price], [800, 450]);
  assert.deepEqual(s.jeonseRatio, { percent: 60, sales: 2, jeonses: 1 });
});

test('비교할 거래가 기간마다 2건이 안 되면 변화율을 비운다', () => {
  const before = [row('sale', '2026-08-01', 100), row('sale', '2026-09-01', 100)];
  assert.equal(summarize([...before, row('sale', '2026-12-01', 110)], TODAY).saleChange, null);
  const change = summarize([...before, row('sale', '2026-12-01', 110), row('sale', '2026-12-02', 110)], TODAY).saleChange;
  assert.deepEqual([Math.round(change.percent), change.before, change.after], [10, 2, 2]);
});

test('내용이 같은 전월세는 한 건으로 합치고 매매는 그대로 둔다', () => {
  const seen = '2026-12-26T00:00:00+00:00';
  const rent = (over) => row('jeonse', '2026-12-05', 450, { complex_id: 'c', monthly_rent: 0, renewal_right: false, ...over });
  const merged = mergeRents([
    rent({ ordinal: 1, contract: '갱신', renewal_right: true, first_seen_at: seen }), rent({ ordinal: 0, contract: '신규' }),
    rent({ floor: 6 }), rent({ complex_id: 'd' }), rent({ kind: 'wolse', monthly_rent: 10 }), rent({ kind: 'wolse', monthly_rent: 20 }),
    row('sale', '2026-12-01', 800, { canceled: true }), row('sale', '2026-12-01', 800),
  ]);
  assert.equal(merged.length, 7);
  const [one] = merged.filter((t) => t.kind === 'jeonse' && t.floor === 5 && t.complex_id === 'c');
  assert.deepEqual([one.contract, one.renewal_right, one.first_seen_at], ['갱신', true, null]);
  assert.equal(mergeRents([rent({ first_seen_at: '2026-12-27T00:00:00Z' }), rent({ first_seen_at: seen })])[0].first_seen_at, seen);
});

test('새 거래는 등록한 뒤 7일 안에 처음 본 것만 센다', () => {
  const now = new Date('2026-12-27T00:00:00Z');
  const s = summarize([row('sale', '2026-12-01', 1), row('sale', '2026-12-01', 1, { first_seen_at: '2026-12-26T00:00:00+00:00' }), row('sale', '2026-11-01', 1, { first_seen_at: '2026-12-01T00:00:00Z' })], TODAY, now);
  assert.equal(s.newTrades, 1);
});

test('월별 표는 빈 달도 넣고 건수와 중간값을 나눈다', () => {
  const m = monthly([row('sale', '2026-10-01', 100), row('sale', '2026-10-31', 200), row('jeonse', '2026-12-01', 50, { contract: '갱신' }), row('sale', '2026-12-02', 9, { canceled: true })], TODAY, 3);
  assert.deepEqual(m, [
    { ym: '2026-10', sale: 150, jeonse: null, sales: 2, jeonses: 0, wolses: 0 },
    { ym: '2026-11', sale: null, jeonse: null, sales: 0, jeonses: 0, wolses: 0 },
    { ym: '2026-12', sale: null, jeonse: null, sales: 0, jeonses: 1, wolses: 0 },
  ]);
});

test('몇 달 전은 말일을 넘지 않는다', () => assert.deepEqual([monthsBefore('2026-03-31', 1), monthsBefore('2026-01-15', 2), monthsBefore('2024-03-31', 1)], ['2026-02-28', '2025-11-15', '2024-02-29']));

test('시·군·구 코드는 겹치지 않는 5자리다', () => {
  assert.ok(DISTRICTS.length > 200 && DISTRICTS.every((d) => /^\d{5}$/.test(d.code) && d.name && d.sido));
  assert.equal(new Set(DISTRICTS.map((d) => d.code)).size, DISTRICTS.length);
});
