const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assetStats, growthRate } = require('../lib/assetStats');
const { kstDate } = require('../lib/kst');

const snap = (snapshot_date, net_worth) => ({ snapshot_date, net_worth });

test('전년 동월은 기록 개수가 아니라 날짜로 찾는다', () => {
  // 한 달에 두 번씩 적으면 13번째 기록은 반년 전이다
  const rows = [snap('2025-12-10', 100)];
  for (let m = 1; m <= 12; m++) for (const d of ['01', '15']) rows.push(snap(`2026-${String(m).padStart(2, '0')}-${d}`, 200));
  const stats = assetStats(rows.reverse());
  assert.equal(stats.lastYear.snapshot_date, '2025-12-10');
  assert.equal(stats.yoy, 100);
  assert.equal(stats.mom, 0);
});

test('전년 같은 달 기록이 없으면 다른 달과 비교하지 않는다', () => {
  assert.equal(assetStats([snap('2024-03-01', 100), snap('2026-03-01', 200)]).yoy, null);
});

test('연평균 성장률은 첫 기록부터 계산한다', () => {
  const stats = assetStats([snap('2024-01-01', 100), snap('2025-06-01', 150), snap('2026-01-01', 400)]);
  assert.ok(Math.abs(stats.cagr - 100) < 0.5);
  assert.equal(stats.totalGain, 300);
  assert.equal(stats.count, 3);
});

test('기준이 0 이하이거나 기록이 하나뿐이면 비율이 없다', () => {
  assert.equal(growthRate(100, 0), null);
  assert.equal(growthRate(100, -50), null);
  const minus = assetStats([snap('2025-01-01', 100), snap('2026-01-01', -100)]);
  assert.equal(minus.cagr, null);
  assert.equal(minus.mom, -200);
  const one = assetStats([snap('2026-01-01', 100)]);
  assert.deepEqual([one.mom, one.yoy, one.cagr], [null, null, null]);
  assert.equal(assetStats([]), null);
});

test('한국 시간 날짜: 새벽에도 전날·전달이 되지 않는다', () => {
  assert.equal(kstDate(new Date('2025-12-31T15:00:00Z')), '2026-01-01');
  assert.equal(kstDate(new Date('2025-12-31T14:59:59Z')), '2025-12-31');
});
