// 연간 자산 요약 (lib/my-ai/year-summary.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { yearSummary } from '../../lib/my-ai/year-summary.ts';

const snap = (snapshot_date, total_assets, total_debt = 0) => ({ snapshot_date, total_assets, total_debt, net_worth: total_assets - total_debt });

describe('yearSummary', () => {
  it('지난해 마지막 기록을 기준으로 올해 증가액과 월별 변화를 계산한다', () => {
    const r = yearSummary([
      snap('2026-03-31', 1500, 200), snap('2025-06-30', 700), snap('2025-12-31', 1300, 300),
      snap('2026-01-31', 1400, 300), snap('2026-03-10', 1450, 250), snap('2027-01-31', 9999),
    ], 2026);
    assert.deepEqual(r.base, { date: '2025-12-31', netWorth: 1000 });
    assert.equal(r.baseIsPriorYear, true);
    assert.deepEqual(r.end, { date: '2026-03-31', netWorth: 1300 });
    assert.deepEqual([r.change, r.assetChange, r.debtChange, r.changePct], [300, 200, -100, 30]);
    assert.deepEqual(r.months, [
      { month: 1, date: '2026-01-31', netWorth: 1100, change: 100, gapMonths: 1 },
      { month: 3, date: '2026-03-31', netWorth: 1300, change: 200, gapMonths: 2 },
    ]);
  });

  it('지난해 기록이 없으면 올해 첫 기록이 기준이고, 월별 합은 연간 변화와 같다', () => {
    const r = yearSummary([snap('2026-02-01', 100), snap('2026-02-28', 130), snap('2026-04-30', 90)], 2026);
    assert.equal(r.baseIsPriorYear, false);
    assert.equal(r.change, -10);
    assert.deepEqual(r.months.map(m => m.change), [30, -40]);
    assert.equal(r.months.reduce((sum, m) => sum + m.change, 0), r.change);
  });

  it('기록이 하나뿐이면 변화를 0이 아니라 null로 둔다', () => {
    const r = yearSummary([snap('2026-05-31', 100)], 2026);
    assert.deepEqual([r.change, r.assetChange, r.debtChange, r.changePct], [null, null, null, null]);
    assert.equal(r.months[0].change, null);
  });

  it('기준 순자산이 0 이하면 비율을 계산하지 않는다', () => {
    const r = yearSummary([snap('2025-12-31', 100, 300), snap('2026-01-31', 100, 50)], 2026);
    assert.equal(r.change, 250);
    assert.equal(r.changePct, null);
  });

  it('API가 금액을 문자열로 줘도 계산한다', () => {
    const r = yearSummary([
      { snapshot_date: '2025-12-31', net_worth: '100' }, { snapshot_date: '2026-01-31', net_worth: '150' },
    ], 2026);
    assert.equal(r.change, 50);
  });

  it('그 해에 기록이 없으면 null', () => {
    assert.equal(yearSummary([snap('2025-12-31', 100)], 2026), null);
    assert.equal(yearSummary([], 2026), null);
  });
});
