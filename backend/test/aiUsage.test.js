// AI 사용량 계산: 단가, 한국 시간 월 구분, 기능별·모델별 합계
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { costUsd, MODEL_PRICES, DEFAULT_MODEL, CHAT_MODELS } = require('../lib/claudeModels');
const { monthsAgoStart, summarizeUsage, toKstMonth } = require('../lib/aiUsage');

const row = (over) => ({ feature: 'chat', model: 'claude-sonnet-5-5', input_tokens: 1000, output_tokens: 100, created_at: '2026-12-10T00:00:00Z', ...over });

describe('costUsd', () => {
  it('입력과 출력에 다른 단가를 쓴다', () => {
    assert.equal(costUsd('claude-sonnet-5-5', 1e6, 0), 2);
    assert.equal(costUsd('claude-sonnet-5-5', 0, 1e6), 10);
    assert.equal(costUsd('claude-opus-5-5', 1e6, 1e6), 24);
  });
  it('Haiku는 프롬프트가 10만 토큰을 넘은 요청만 비싼 단가를 쓴다', () => {
    assert.equal(costUsd('claude-haiku-5-5', 100_000, 10_000), 0.015);
    assert.equal(costUsd('claude-haiku-5-5', 200_000, 10_000), 0.125);
  });
  it('단가를 모르는 모델은 0이 아니라 null', () => {
    assert.equal(costUsd('claude-unknown', 1, 1), null);
    assert.equal(costUsd('constructor', 1, 1), null);
  });
  it('앱이 쓰는 모델은 모두 단가가 있다', () => {
    const intakeDefault = 'claude-opus-5-5'; // INTAKE_MODEL은 환경변수로 바뀔 수 있어 기본값만 확인한다
    for (const model of [DEFAULT_MODEL, intakeDefault, ...Object.values(CHAT_MODELS).map((m) => m.model)]) assert.ok(MODEL_PRICES[model], model);
  });
});

describe('월 구분 (한국 시간)', () => {
  it('UTC 15시부터 한국의 다음 날이다', () => {
    assert.equal(toKstMonth('2026-11-30T14:59:59Z'), '2026-11');
    assert.equal(toKstMonth('2026-11-30T15:00:00Z'), '2026-12');
  });
  it('최근 12개월의 시작은 해를 넘겨도 맞다', () => {
    assert.equal(monthsAgoStart(12, new Date('2026-12-31T14:00:00Z')), '2025-12-31T15:00:00.000Z');
    assert.equal(monthsAgoStart(12, new Date('2026-12-31T15:00:00Z')), '2026-01-31T15:00:00.000Z');
  });
});

describe('summarizeUsage', () => {
  it('최근 달부터, 달마다 기능별·모델별로 비용이 큰 순서로 더한다', () => {
    const months = summarizeUsage([
      row({ created_at: '2026-11-30T14:00:00Z' }),
      row(), row(),
      row({ feature: 'my_ai_report', model: 'claude-opus-5-5', input_tokens: 10_000, output_tokens: 1000 }),
    ]);
    assert.deepEqual(months.map((m) => m.month), ['2026-12', '2026-11']);
    const [dec] = months;
    assert.deepEqual([dec.calls, dec.input_tokens, dec.output_tokens, dec.cost_usd], [3, 12_000, 1200, 0.066]);
    assert.deepEqual(dec.features.map((f) => [f.label, f.calls, f.cost_usd]), [['나만의 AI 리포트', 1, 0.06], ['채팅', 2, 0.006]]);
    assert.deepEqual(dec.models.map((m) => [m.model, m.cost_usd]), [['claude-opus-5-5', 0.06], ['claude-sonnet-5-5', 0.006]]);
  });
  it('단가 없는 모델은 토큰만 더하고 비용에서 빠진 건수를 알린다', () => {
    const [month] = summarizeUsage([row(), row({ feature: 'new_feature', model: 'claude-unknown' })]);
    assert.deepEqual([month.calls, month.input_tokens, month.cost_usd, month.unpriced_calls], [2, 2000, 0.003, 1]);
    const unknown = month.features.find((f) => f.feature === 'new_feature');
    assert.deepEqual([unknown.label, unknown.cost_usd, unknown.unpriced_calls], ['new_feature', null, 1]);
  });
  it('기록이 없으면 빈 목록', () => assert.deepEqual(summarizeUsage([]), []));
});
