// 통합 입력 확인 화면의 규칙 (lib/my-ai/quick-entry.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ENTRY_KEYS, ENTRY_MODULES, draftProblem, draftRequest, moveDraft, suggestionsFor, textDraft, toDraft } from '../../lib/my-ai/quick-entry.ts';

const server = createRequire(import.meta.url)('../../../backend/lib/quickEntry.js');
const DAY = '2026-12-28';
const entry = (module, over) => ({ module, date: DAY, source: '글', ...over });
const draft = (module, values) => { const d = textDraft(module, '', DAY, 'd'); return { ...d, values: { ...d.values, ...values } }; };

test('모듈·칸·고를 수 있는 값이 서버와 같다', () => {
  assert.deepEqual(ENTRY_KEYS, server.MODULES);
  const { properties } = server.schemaFor(server.MODULES);
  for (const m of ENTRY_KEYS) {
    const { source, date, ...fields } = properties[m].items.properties;
    assert.ok(source && date);
    assert.deepEqual(ENTRY_MODULES[m].fields.map((f) => f.key).sort(), Object.keys(fields).sort(), m);
    for (const f of ENTRY_MODULES[m].fields) assert.deepEqual(f.options?.map(([v]) => v), fields[f.key].enum, `${m}.${f.key}`);
  }
});

test('모르는 숫자(0)는 빈칸으로 보이고, 채우기 전에는 저장할 수 없다', () => {
  const d = toDraft(entry('budget', { type: 'expense', category: '식비', amount: 0, memo: '점심' }), 'd');
  assert.equal(d.values.amount, '');
  assert.match(draftProblem(d), /금액/);
  assert.equal(draftProblem({ ...d, values: { ...d.values, amount: '9000' } }), null);
});

test('모듈마다 꼭 필요한 칸을 확인한다', () => {
  assert.match(draftProblem(draft('learning', { study_min: '40' })), /과목/);
  assert.match(draftProblem(draft('learning', { subject: 'CKA' })), /시간/);
  assert.match(draftProblem(draft('health', { memo: '피곤' })), /하나/);
  assert.equal(draftProblem(draft('health', { sleep: '6.5' })), null);
  assert.match(draftProblem(draft('health', { sleep: '7', weight: '-1' })), /체중/);
  for (const m of ['career', 'parenting']) assert.match(draftProblem(draft(m, { title: ' ' })), /제목/);
  assert.match(draftProblem({ ...draft('career', { title: 't' }), date: '' }), /날짜/);
});

test('저장 요청은 각 모듈의 입력창과 같은 모양이다', () => {
  assert.deepEqual(draftRequest(draft('budget', { amount: '12000', category: ' 식비 ' })), { api: 'budget', body: { record_type: 'expense', category: '식비', amount: 12000, memo: undefined, recorded_at: DAY } });
  assert.deepEqual(draftRequest(draft('learning', { subject: 'CKA', study_min: '40' })).body, { module_key: 'learning', record_type: 'CKA', data: { subject: 'CKA', goal: null, study_min: 40, progress: null, memo: null }, recorded_at: DAY });
  assert.deepEqual(draftRequest(draft('health', { exercise_type: '걷기', exercise_min: '30' })).body.data, { weight: null, sleep: null, exercise_type: '걷기', exercise_min: 30, memo: null });
  assert.deepEqual(draftRequest(draft('career', { title: '설계 완료' })).body, { module_key: 'career', record_type: '기타', data: { title: '설계 완료', detail: null, salary: null }, recorded_at: DAY });
  assert.deepEqual(draftRequest(draft('parenting', { title: '첫걸음' })), { api: 'parenting', body: { child_name: undefined, record_type: 'daily', data: { title: '첫걸음', detail: '' }, recorded_at: DAY } });
});

test('종류를 바꾸면 글을 가져가고, 아이가 한 명이면 이름을 채운다', () => {
  const d = toDraft(entry('career', { source: '첫걸음 뗌', type: '성과', title: '첫걸음', detail: '' }), 'd');
  const moved = moveDraft(d, 'parenting', ['가상아이']);
  assert.deepEqual([moved.id, moved.source, moved.values], ['d', '첫걸음 뗌', { type: 'daily', child_name: '가상아이', title: '첫걸음 뗌', detail: '' }]);
  assert.equal(moveDraft(d, 'career'), d);
});

test('추천 이름은 구분에 맞는 것만 보인다', () => {
  const names = { categories: { expense: ['식비'], income: ['월급'] }, subjects: ['CKA'], children: [] };
  assert.deepEqual(suggestionsFor(draft('budget', { type: 'income' }), 'category', names), ['월급']);
  assert.deepEqual(suggestionsFor(draft('budget'), 'category', names), ['식비']);
  assert.deepEqual(suggestionsFor(draft('budget'), 'memo', names), []);
});
