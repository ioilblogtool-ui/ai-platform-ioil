// Casebook 전체 요약 계산 (lib/casebook/summary.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../lib/casebook/summary');

const cases = [
  { id: 'a', kind: 'real', started_month: '2026-11' },
  { id: 'b', kind: 'test', started_month: '2026-12' },
  { id: 'c', kind: 'real', started_month: '2026-12' },
];

test('스텝 평균은 케이스당 분이고, 시간을 적지 않은 기록은 뺀다', () => {
  const { steps } = summarize(cases, [
    { case_id: 'a', step_code: 's1', minutes: 10 },
    { case_id: 'a', step_code: 's1', minutes: 20 },
    { case_id: 'b', step_code: 's1', minutes: 15 },
    { case_id: 'c', step_code: 's1', minutes: null },
    { case_id: 'c', step_code: 's2', minutes: 0 },
    { case_id: 'c', step_code: 's3', minutes: null },
  ]);
  assert.deepEqual(steps, [
    { step_code: 's1', case_count: 2, event_count: 3, total_minutes: 45, avg_minutes: 23 },
    { step_code: 's2', case_count: 1, event_count: 1, total_minutes: 0, avg_minutes: 0 },
  ]);
});

test('월별 건수는 최근 달부터, 종류별로 센다', () => {
  const { months, case_count } = summarize(cases, [{ case_id: 'c', step_code: 's1', minutes: 30 }]);
  assert.equal(case_count, 3);
  assert.deepEqual(months, [
    { month: '2026-12', total: 2, real: 1, pilot: 0, test: 1, total_minutes: 30 },
    { month: '2026-11', total: 1, real: 1, pilot: 0, test: 0, total_minutes: 0 },
  ]);
});

test('요약 대상이 아닌 케이스의 이벤트는 세지 않고, 케이스가 없으면 비어 있다', () => {
  assert.deepEqual(summarize([], [{ case_id: 'x', step_code: 's1', minutes: 5 }]), { case_count: 0, steps: [], months: [] });
});
