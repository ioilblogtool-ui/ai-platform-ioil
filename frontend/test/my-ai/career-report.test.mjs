import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factRows, reportMonths, showMonth } from '../../lib/my-ai/career-report.ts';

const facts = (over) => ({
  logs: 3, prev_logs: 1, outcomes: 1, questions: 0, decisions: 0, types: [{ name: '업무', count: 3 }], projects: [], areas: [],
  study: { minutes: 0, prev_minutes: 0, subjects: [] }, goals: [], gap: null, ...over,
});

test('기록이나 리포트가 있는 달을 최근부터 보이고 앞날은 뺀다', () => {
  assert.deepEqual(reportMonths(['2026-01-03', '2026-01-20', '2025-11-01', '2026-02-01'], ['2025-12', null, undefined], '2026-01-31'), ['2026-01', '2025-12', '2025-11']);
  assert.equal(showMonth('2026-01'), '2026년 1월');
});

test('없는 숫자는 줄을 만들지 않고, 있는 것은 근거와 함께 적는다', () => {
  assert.deepEqual(factRows(facts()), [['업무 기록', '3건 (전월 1건) · 업무 3'], ['성과를 적은 기록', '3건 중 1건']]);
  const rows = factRows(facts({
    questions: 2, study: { minutes: 90, prev_minutes: 0, subjects: [{ subject: 'CKA', minutes: 90 }] },
    areas: [{ area: 'infra', count: 2, level: null, target: null }],
    goals: [{ title: '시험', due_month: '2025-12', overdue: true, area: null, study_hours: 10, minutes: 0 }],
    gap: { scope: 'marked', jobs: 4, areas: [{ area: 'infra', must: 3, level: 2, status: 'short', missing: ['Kubernetes'] }] },
  }));
  assert.deepEqual(rows.slice(1), [
    ['성과를 적은 기록', '3건 중 1건 · 확인할 것이 남은 기록 2건'], ['역량', 'Infrastructure 2건 (수준을 정하지 않음)'], ['공부', '1.5시간 (전월 0시간) · CKA 1.5시간'],
    ['목표', '시험 · 2025-12까지 (지남) · 공부 0시간 / 10시간'], ['공고 비교', 'Infrastructure: 4곳 중 3곳이 필수로 요구 · 내 기록에 없는 것 Kubernetes'],
  ]);
});
