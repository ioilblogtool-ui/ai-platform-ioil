// 나만의 AI 홈 순자산 계산 (lib/my-ai/net-worth.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calcNetWorth, currentNetWorth } from '../../lib/my-ai/net-worth.ts';

describe('calcNetWorth', () => {
  for (const type of ['loan_mortgage', 'loan_credit', 'loan_minus', 'debt']) {
    it(`subtracts ${type}`, () => {
      assert.equal(calcNetWorth([
        { asset_type: 'cash', amount: 1000 },
        { asset_type: type, amount: 300 },
      ]), 700);
    });
  }

  it('adds every asset type', () => {
    const types = ['real_estate', 'stock', 'cash', 'pension', 'gold', 'crypto', 'other'];
    assert.equal(calcNetWorth(types.map(asset_type => ({ asset_type, amount: 10 }))), 70);
  });

  it('goes negative when debts exceed assets', () => {
    assert.equal(calcNetWorth([
      { asset_type: 'real_estate', amount: 500 },
      { asset_type: 'loan_mortgage', amount: 400 },
      { asset_type: 'loan_credit', amount: 200 },
    ]), -100);
  });

  it('returns 0 for an empty list', () => {
    assert.equal(calcNetWorth([]), 0);
  });

  it('reads numeric strings and treats non-numeric amounts as 0', () => {
    assert.equal(calcNetWorth([
      { asset_type: 'cash', amount: '1000' },
      { asset_type: 'loan_credit', amount: '250' },
      { asset_type: 'stock', amount: 'abc' },
      { asset_type: 'loan_minus', amount: 'abc' },
      { asset_type: 'gold', amount: null },
      { asset_type: 'debt', amount: undefined },
    ]), 750);
  });
});

describe('currentNetWorth', () => {
  const assets = [{ asset_type: 'cash', amount: 1000 }, { asset_type: 'debt', amount: 300 }];

  it('uses the latest snapshot even when asset items add up to something else', () => {
    assert.deepEqual(currentNetWorth([
      { snapshot_date: '2026-02-28', net_worth: 4000 },
      { snapshot_date: '2026-03-31', net_worth: '5000' },
      { snapshot_date: '2026-01-31', net_worth: 9000 },
    ], assets), { value: 5000, date: '2026-03-31' });
  });

  it('keeps a zero or negative snapshot instead of falling back to items', () => {
    assert.equal(currentNetWorth([{ snapshot_date: '2026-03-31', net_worth: 0 }], assets).value, 0);
    assert.equal(currentNetWorth([{ snapshot_date: '2026-03-31', net_worth: -50 }], assets).value, -50);
  });

  it('falls back to asset items when there is no snapshot', () => {
    assert.deepEqual(currentNetWorth([], assets), { value: 700, date: null });
    assert.deepEqual(currentNetWorth([], []), { value: 0, date: null });
  });
});
