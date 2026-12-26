import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPeriod } from '../../lib/my-ai/report-basis.ts';

test('자료 기간: 하루면 날짜 하나, 아니면 시작과 끝', () => {
  assert.equal(formatPeriod({ from: '2026-12-27', to: '2026-12-27' }), '2026.12.27');
  assert.equal(formatPeriod({ from: '2026-12-01', to: '2026-12-31' }), '2026.12.01 ~ 2026.12.31');
});
