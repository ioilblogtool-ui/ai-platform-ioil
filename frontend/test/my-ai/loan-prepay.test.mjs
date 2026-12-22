// 대출 추가 상환 계산 (lib/my-ai/loan-prepay.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { annuityPayment, simulateLoan, calcPrepay, remainingMonths } from '../../lib/my-ai/loan-prepay.ts';

const near = (actual, expected, tol = 1) => assert.ok(Math.abs(actual - expected) <= tol, `${actual} ≈ ${expected}`);
const loan = (over) => ({ balance: 100_000_000, annualRatePct: 4, months: 360, method: '원리금균등', ...over });

describe('annuityPayment', () => {
  it('matches the standard formula (1억, 연 4%, 30년)', () => {
    near(annuityPayment(100_000_000, 0.04 / 12, 360), 477_415, 1);
  });
  it('splits evenly when the rate is 0', () => {
    assert.equal(annuityPayment(1_200_000, 0, 12), 100_000);
  });
});

describe('simulateLoan', () => {
  it('원리금균등: interest equals payments minus principal', () => {
    const plan = simulateLoan(loan());
    assert.equal(plan.months, 360);
    near(plan.totalInterest, 477_415.3 * 360 - 100_000_000, 200);
  });
  it('원금균등: interest is rate × average balance', () => {
    const plan = simulateLoan(loan({ method: '원금균등', months: 12, annualRatePct: 12, balance: 1_200_000 }));
    assert.equal(plan.months, 12);
    // 매달 10만 원씩 줄어든 잔액의 1% 합: 1% × (120+110+…+10)만 = 78,000
    near(plan.totalInterest, 78_000, 0.01);
    near(plan.firstPayment, 112_000, 0.01);
  });
  it('만기일시: only interest until the end', () => {
    const plan = simulateLoan(loan({ method: '만기일시', months: 24, annualRatePct: 6 }));
    near(plan.totalInterest, 100_000_000 * 0.005 * 24, 0.01);
    near(plan.firstPayment, 500_000, 0.01);
  });
});

describe('calcPrepay', () => {
  it('원리금균등: keeping the payment shortens the term and saves the most interest', () => {
    const r = calcPrepay(loan(), 20_000_000);
    assert.ok(r.shorten.months < r.base.months);
    assert.equal(r.reduce.months, r.base.months);
    near(r.shorten.firstPayment, r.base.firstPayment, 1);
    near(r.reduce.firstPayment, r.base.firstPayment * 0.8, 1);
    assert.ok(r.base.totalInterest - r.shorten.totalInterest > r.base.totalInterest - r.reduce.totalInterest);
  });
  it('원금균등: keeps the monthly principal when shortening', () => {
    const r = calcPrepay(loan({ method: '원금균등', months: 120 }), 50_000_000);
    assert.equal(r.shorten.months, 60);
    assert.equal(r.reduce.months, 120);
  });
  it('만기일시: interest drops in proportion, the term stays', () => {
    const r = calcPrepay(loan({ method: '만기일시', months: 24, annualRatePct: 6 }), 25_000_000);
    near(r.base.totalInterest - r.shorten.totalInterest, 25_000_000 * 0.005 * 24, 0.01);
    assert.equal(r.shorten.months, 24);
  });
  it('paying off everything leaves nothing, and the fee uses only what is paid', () => {
    const r = calcPrepay(loan(), 150_000_000, 1.2);
    assert.deepEqual(r.shorten, { months: 0, totalInterest: 0, firstPayment: 0 });
    near(r.fee, 1_200_000, 0.01);
  });
  it('returns null for inputs it cannot compute', () => {
    assert.equal(calcPrepay(loan({ balance: 0 }), 1), null);
    assert.equal(calcPrepay(loan({ months: 0 }), 1), null);
    assert.equal(calcPrepay(loan({ annualRatePct: NaN }), 1), null);
    assert.equal(calcPrepay(loan(), 0), null);
    assert.equal(calcPrepay(loan(), 100, -1), null);
  });
});

describe('remainingMonths', () => {
  it('subtracts the months already paid', () => {
    assert.equal(remainingMonths('2024-03-15', 30, '2026-12-22'), 360 - 33);
  });
  it('does not count this month before the start day', () => {
    assert.equal(remainingMonths('2024-03-25', 30, '2026-12-22'), 360 - 32);
  });
  it('is 0 after the term and the full term before the start', () => {
    assert.equal(remainingMonths('2000-01-01', 10, '2026-12-22'), 0);
    assert.equal(remainingMonths('2027-05-01', 2, '2026-12-22'), 24);
  });
  it('is null without a start date or term', () => {
    assert.equal(remainingMonths(undefined, 30, '2026-12-22'), null);
    assert.equal(remainingMonths('2024-03-15', undefined, '2026-12-22'), null);
    assert.equal(remainingMonths('bad', 30, '2026-12-22'), null);
  });
});
