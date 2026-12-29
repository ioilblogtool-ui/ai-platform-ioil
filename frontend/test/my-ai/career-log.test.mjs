import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { LOG_TYPES, fillForm, sentencesOf, takeAnswers, toBody, toForm } from '../../lib/my-ai/career-log.ts';
import { ENTRY_MODULES } from '../../lib/my-ai/quick-entry.ts';

const server = createRequire(import.meta.url)('../../../backend/lib/careerLog.js');
const suggestion = { type: '성과', title: '배치 개선', role: '설계', sentence: '배치 분리로 처리 시간 단축', outcomes: ['30분 → 10분', '재실행 가능'], skills: ['성능 개선'], techs: ['Java 21', 'Kafka'], questions: ['대상 건수는?', '대안은?'], unsupported: [],
  project_id: 'p2', areas: ['data'], decisions: [{ title: '배치 분리', options: '', choice: '나눔', reason: '재실행', result: '' }] };

test('유형 목록이 서버와 통합 입력까지 같다', () => {
  assert.deepEqual(LOG_TYPES, server.LOG_TYPES);
  assert.deepEqual(ENTRY_MODULES.career.fields.find((f) => f.key === 'type').options.map(([v]) => v), LOG_TYPES);
});

test('정리한 결과를 채워도 적은 글·날짜·프로젝트·연봉은 그대로다. 저장한 것을 다시 열면 같다', () => {
  const form = { ...toForm(null, '2026-12-28'), detail: '배치를 나눴다', project_id: 'p1', salary: '100' };
  const body = toBody(fillForm(form, suggestion));
  assert.deepEqual(body, {
    type: '성과', recorded_at: '2026-12-28', detail: '배치를 나눴다', title: '배치 개선', role: '설계', sentence: '배치 분리로 처리 시간 단축',
    outcomes: ['30분 → 10분', '재실행 가능'], skills: ['성능 개선'], techs: ['Java 21', 'Kafka'], questions: ['대상 건수는?', '대안은?'], project_id: 'p1', salary: 100,
    areas: suggestion.areas, decisions: suggestion.decisions,
  });
  assert.equal(fillForm({ ...form, project_id: '' }, suggestion).project_id, 'p2');   // 고르지 않았을 때만 채운다
  const { record_type, recorded_at, data } = server.readLog(body);   // 서버도 그대로 받는다
  assert.deepEqual(toBody(toForm({ record_type, recorded_at, data: { ...data, project_id: 'p1' } }, 'x')), body);
});

test('답한 질문은 글에 붙고 남은 질문만 저장된다. 빼도 글은 바뀌지 않는다', () => {
  const form = fillForm({ ...toForm(null, '2026-12-28'), detail: '배치를 나눴다 ' }, suggestion);
  form.questions[0].answer = ' 1,200건 ';
  assert.equal(takeAnswers(form).detail, '배치를 나눴다\n대상 건수는? 1,200건');
  assert.deepEqual(toBody(form).questions, ['대안은?']);
  assert.equal(takeAnswers({ ...form, questions: [] }).detail, '배치를 나눴다 ');
});

test('AI 없이 글만 적어도 저장할 수 있고, 예전 기록도 연다', () => {
  assert.equal(toBody({ ...toForm(null, '2026-12-28'), detail: '첫 줄\n둘째 줄' }).title, '첫 줄');
  const old = toBody(toForm({ record_type: '목표', recorded_at: '2026-01-01', data: { title: '자격증', detail: null, salary: null } }, 'x'));
  assert.deepEqual([old.type, old.title, old.detail, old.outcomes, old.project_id, old.salary], ['목표', '자격증', '', [], null, null]);
  server.readLog(old);
});

test('이력에 넣을 후보는 문장이 먼저이고 겹치지 않는다', () => {
  assert.deepEqual(sentencesOf({ title: 't', sentence: '가\n나', outcomes: ['다', '가 나'] }), ['가 나', '다']);
  assert.deepEqual(sentencesOf({ title: 't' }), ['t']);
});
