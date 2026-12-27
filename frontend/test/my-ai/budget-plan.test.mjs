// 저축 목표·예산 화면의 표시 규칙 (lib/my-ai/budget-plan.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartRange, compactWon, cumulative, readGoalDraft, readManwon, signedWon, toManwon } from '../../lib/my-ai/budget-plan.ts';

const blank = Array(12).fill('');

test('금액을 만원·억원으로 줄여 적는다', () => {
  assert.deepEqual([3_671_934, 120_000_000, 100_000_000, 9000, 0].map(compactWon), ['367만원', '1.2억원', '1억원', '9,000원', '0원']);
  assert.deepEqual([10_000, -20_000, 0].map(signedWon), ['+1만원', '−2만원', '0원']);
});

test('만원 입력칸을 원으로 바꾸고 되돌린다', () => {
  assert.deepEqual(['', ' 6,000 ', '35.974', '0'].map(readManwon), [null, 60_000_000, 359_740, 0]);
  for (const bad of ['-1', 'abc', '1e3', '1.23456']) assert.ok(Number.isNaN(readManwon(bad)), bad);
  assert.equal(readManwon(toManwon(359_740)), 359_740);
});

test('목표 입력: 비운 달은 남은 금액을 나눈다', () => {
  assert.deepEqual(readGoalDraft('6000', blank), { ok: true, annual: 60_000_000, months: {}, each: 5_000_000 });
  const draft = readGoalDraft('6000', blank.map((_, i) => (i === 1 ? '1600' : '')));
  assert.deepEqual(draft, { ok: true, annual: 60_000_000, months: { 2: 16_000_000 }, each: 4_000_000 });
});

test('목표 입력: 합이 맞지 않거나 숫자가 아니면 이유를 알린다', () => {
  assert.deepEqual(readGoalDraft('', blank), { ok: false, error: '' });
  assert.match(readGoalDraft('0', blank).error, /연간 목표/);
  assert.match(readGoalDraft('100', ['x', ...blank.slice(1)]).error, /1월/);
  assert.match(readGoalDraft('100', ['101', ...blank.slice(1)]).error, /1만원 많습니다/);
  assert.match(readGoalDraft('100', Array(12).fill('8')).error, /4만원 적습니다/);
});

test('누적과 차트 범위', () => {
  assert.deepEqual(cumulative([1, -2, 5]), [1, -1, 4]);
  assert.deepEqual(chartRange([5, -3]), { min: -3, max: 5 });
  assert.deepEqual(chartRange([0]), { min: 0, max: 1 });
});
