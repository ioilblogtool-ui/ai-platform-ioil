// 관심 단지 표시와 그래프 계산 (lib/my-ai/apartments.ts). 단지와 금액은 가상이다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterCandidates, formatPrice, formatWon, parseEok, priceChart, priceTicks, targetGap, toEok } from '../../lib/my-ai/apartments.ts';

test('금액을 억과 만으로 적는다', () => {
  assert.deepEqual([780_000_000, 800_000_000, 1_200_000, 0, -30_000_000].map(formatWon), ['7억 8,000만', '8억', '120만', '0', '-3,000만']);
  assert.equal(formatPrice({ kind: 'wolse', price: 50_000_000, monthly_rent: 1_200_000 }), '5,000만 / 120만');
});

test('목표가 입력을 원으로 바꾸고 되돌린다', () => {
  assert.deepEqual(['7.8', '12억', '', '0', '-1', '칠억', '1.23456'].map(parseEok), [780_000_000, 1_200_000_000, null, undefined, undefined, undefined, undefined]);
  assert.equal(parseEok(toEok(784_500_000)), 784_500_000);
});

test('목표가 차이는 고른 종류의 최근 거래로 잰다', () => {
  const summary = { lastSale: { price: 800 }, lastJeonse: { price: 400 } };
  assert.equal(targetGap({ target_kind: 'sale', target_price: 700, summary }), 100);
  assert.equal(targetGap({ target_kind: 'jeonse', target_price: 450, summary }), -50);
  assert.equal(targetGap({ target_kind: 'sale', target_price: null, summary }), null);
});

test('단지는 동과 이름의 일부로 찾는다', () => {
  const list = [{ umd: '가상동', name: '하늘마을 1단지', jibun: '1' }, { umd: '다른동', name: '하늘마을 2단지', jibun: '2' }];
  assert.deepEqual(filterCandidates(list, '가상 하늘마을1').map((c) => c.jibun), ['1']);
  assert.equal(filterCandidates(list, '').length, 2);
});

test('눈금은 값의 범위를 덮고, 값이 하나여도 폭이 있다', () => {
  for (const [min, max] of [[710e6, 930e6], [500e6, 500e6], [10_000, 10_000]]) {
    const t = priceTicks(min, max);
    assert.ok(t.length >= 2 && t.length <= 7 && t[0] <= min && t.at(-1) >= max, `${min}~${max}: ${t}`);
  }
});

test('그래프에는 해제·월세·갱신 전세와 기간 밖 거래를 찍지 않는다', () => {
  const t = (id, over) => ({ id, kind: 'sale', deal_date: '2026-11-15', price: 7e8, monthly_rent: 0, canceled: false, contract: '', ...over });
  const monthly = [{ ym: '2026-11', sale: 7e8, jeonse: null }, { ym: '2026-12', sale: null, jeonse: 4e8 }];
  const trades = [t('a', {}), t('b', { canceled: true }), t('c', { kind: 'wolse' }), t('d', { kind: 'jeonse', contract: '갱신' }), t('e', { deal_date: '2026-01-01' }), t('f', { kind: 'jeonse', price: 4e8, deal_date: '2026-12-31' })];
  const box = { left: 10, top: 0, width: 200, height: 100 };
  const chart = priceChart(monthly, trades, box);
  assert.deepEqual(chart.dots.map((d) => d.id), ['a', 'f']);
  assert.ok(chart.dots.every((d) => d.x >= 10 && d.x <= 210 && d.y >= 0 && d.y <= 100));
  assert.deepEqual([chart.sale.length, chart.jeonse.length], [1, 1]);
  assert.equal(priceChart(monthly, [trades[1]], box), null);
});
