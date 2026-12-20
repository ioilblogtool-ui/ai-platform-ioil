// 나만의 AI 홈 순자산 계산 (lib/my-ai/net-worth.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calcNetWorth } from '../../lib/my-ai/net-worth.ts';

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
