// AI 사용량 표시 규칙 (lib/ai-usage.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatCount, formatMonth, formatUsd } from '../lib/ai-usage.ts';

describe('ai usage format', () => {
  it('shows small costs as below one cent and unknown costs as a dash, never as $0.00', () => {
    assert.equal(formatUsd(0.0004), '$0.01 미만');
    assert.equal(formatUsd(null), '–');
    assert.equal(formatUsd(0), '$0.00');
    assert.equal(formatUsd(0.01), '$0.01');
    assert.equal(formatUsd(1234.5), '$1,234.50');
  });

  it('formats counts and months', () => {
    assert.equal(formatCount(1234567), '1,234,567');
    assert.equal(formatMonth('2026-02'), '2026년 2월');
  });
});
