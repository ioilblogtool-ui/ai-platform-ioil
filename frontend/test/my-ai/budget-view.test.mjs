// 가계부 화면의 표시 규칙 (lib/my-ai/budget-view.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeTone, donutArc, isReportOf, reportMonth } from '../../lib/my-ai/budget-view.ts';

test('리포트는 만든 날짜가 아니라 다루는 달로 구분한다', () => {
  const november = { period: '2026-11', generated_at: '2026-12-26T03:00:00Z' };
  assert.deepEqual(reportMonth(november), { year: 2026, month: 11 });
  assert.equal(isReportOf(november, 2026, 11), true);
  assert.equal(isReportOf(november, 2026, 12), false);
  assert.equal(isReportOf(november, 2025, 11), false);
});

test('다루는 달을 모르는 리포트는 만든 날짜로 구분한다', () => {
  for (const period of [undefined, null, '', '2026']) {
    assert.deepEqual(reportMonth({ period, generated_at: '2026-12-15T03:00:00Z' }), { year: 2026, month: 12 });
  }
});

test('수입은 늘면 좋고 지출은 줄면 좋다. 그대로면 어느 쪽도 아니다', () => {
  assert.equal(changeTone(10, 'income'), 'good');
  assert.equal(changeTone(-10, 'income'), 'bad');
  assert.equal(changeTone(10, 'expense'), 'bad');
  assert.equal(changeTone(-10, 'expense'), 'good');
  assert.equal(changeTone(0, 'income'), 'same');
  assert.equal(changeTone(0, 'expense'), 'same');
});

test('도넛 한 조각이 전부를 차지해도 시작점과 끝점이 겹치지 않는다', () => {
  const start = -Math.PI / 2;
  const [, x1, y1, large, x2, y2] = /^M(\S+),(\S+) A\S+?,\S+?,0,(\d),1,(\S+),(\S+) /.exec(donutArc(90, 90, 72, 46, start, start + 2 * Math.PI));
  assert.equal(large, '1');
  assert.ok(Math.hypot(x1 - x2, y1 - y2) > 0.01);
});
