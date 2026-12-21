// 자료 분석 결과 → 확인 화면 상태 → 등록 요청. 만든 구성도는 서버와 같은 등록 검사로 확인한다.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildModel, buildRegistration, excerpt, initialReview, lineWith, newRequirement, reviewProblem } from '../../lib/aa/intake-model.ts';

const { parseRegistration } = createRequire(import.meta.url)('../../../backend/lib/aa/intake-register.js');
/** 서버의 등록 검사를 그대로 거친다 (별칭 → id 변환, 모델 검증) */
const register = (res, review) => parseRegistration(buildRegistration(res, review), { id: 'i', source_name: 'x', result: res });

const req = (key, over = {}) => ({
  key, externalId: `PER-0${key.slice(1)}`, section: '1', quote: '문장', kind: 'nfr', category: 'performance', area: 'design', priority: 'must',
  title: key, description: '설명', target: '', evidence: { start: 0, end: 2, page: 1 }, sameAs: [], ...over,
});
const comp = (key, requirementKeys = [], technology = '') => ({ key, type: 'service', name: key, technology, basis: 'stated', requirementKeys });
const result = () => ({
  extract: {
    overview: { projectName: ' 가상 사업 ', summary: '', goals: [], inScope: [], outOfScope: [] },
    requirements: [req('R1'), req('R2', { evidence: null }), req('R3')],
    questions: [{ key: 'Q1', kind: 'conflict', title: '매장 수', detail: '다름', quotes: ['240개', '260개\n동시 접속'] }],
    decisions: [{ key: 'D1', title: '결정', detail: '확정', quote: '원문에 없음', evidence: null }],
  },
  checks: { sourceIds: 3, missingIds: [], otherIds: [], repeatedIds: [], unnumbered: 0, noEvidence: ['R2'] },
  compose: {
    components: [comp('C1', ['R1', 'R2']), comp('C2', ['R3'], 'PostgreSQL 16'), comp('C3')],
    relations: [
      { from: 'C1', to: 'C2', label: '저장', protocol: 'jdbc', mode: 'sync' },
      { from: 'C1', to: 'C3', label: '전송', protocol: 'MQTT', mode: 'async' },
      { from: 'C3', to: 'C2', label: '', protocol: '', mode: 'sync' },
    ],
  },
});

describe('intake review', () => {
  it('근거를 못 찾은 항목만 빼고 모두 고른 상태로 시작한다', () => {
    const review = initialReview(result(), '## 목적');
    assert.equal(review.name, '가상 사업');
    assert.deepEqual(review.requirements.map((r) => r.on), [true, false, true]);
    assert.deepEqual(review.notes.map((n) => [n.kind, n.on]), [['question', true], ['decision', false]]);
    assert.equal(review.notes[0].body, '다름\n\n> 240개\n>\n> 260개 동시 접속');
  });

  it('구성도: 서버 검증을 통과하고, 겹치지 않으며, 등록하지 않는 요구사항과는 연결하지 않는다', () => {
    const model = buildModel(result(), initialReview(result(), ''));
    assert.equal(register(result(), initialReview(result(), '')).problem, undefined);
    const [c1] = Object.values(model.components);
    assert.deepEqual(c1.requirementIds, ['R1']);
    assert.equal(new Set(model.views[0].nodes.map((n) => `${n.position.x},${n.position.y}`)).size, 3);
    assert.deepEqual(Object.values(model.relations).map((r) => [r.protocol, r.label]), [['JDBC', '저장'], ['Other', '전송 (MQTT)'], [undefined, undefined]]);
  });

  it('구성요소가 40개여도 id가 겹치지 않는다', () => {
    const big = result();
    big.compose.components = Array.from({ length: 40 }, (_, i) => comp(`C${i + 1}`));
    big.compose.relations = Array.from({ length: 39 }, (_, i) => ({ from: `C${i + 1}`, to: `C${i + 2}`, label: '', protocol: '', mode: 'sync' }));
    const { value, problem } = register(big, initialReview(big, ''));
    assert.equal(problem, undefined);
    assert.equal(Object.keys(value.model.components).length, 40);
  });

  it('구성요소를 빼면 이어진 관계도 빠지고, 구성도가 없거나 끄면 null', () => {
    const review = initialReview(result(), '');
    const model = buildModel(result(), { ...review, excluded: ['C3'] });
    assert.equal(Object.keys(model.components).length, 2);
    assert.equal(Object.keys(model.relations).length, 1);
    assert.equal(buildModel(result(), { ...review, withDiagram: false }), null);
    assert.equal(buildModel(result(), { ...review, excluded: ['C1', 'C2', 'C3'] }), null);
    assert.equal(buildModel({ ...result(), compose: null }, review), null);
  });

  it('등록 요청: 고른 항목만, 빈 값은 null', () => {
    const review = initialReview(result(), '개요');
    review.requirements.push(newRequirement(review.requirements, { title: ' 직접 더함 ' }));
    const body = buildRegistration(result(), review);
    assert.deepEqual(body.requirements.map((r) => r.key), ['R1', 'R3', 'N1']);
    assert.deepEqual([body.requirements[2].title, body.requirements[2].category, body.requirements[2].target], ['직접 더함', null, null]);
    assert.deepEqual(body.notes.map((n) => n.title), ['매장 수']);
    assert.equal(newRequirement(review.requirements).key, 'N2');
  });

  it('등록 전 확인: 빈 이름·빈 제목·고른 항목 없음을 알려 준다', () => {
    const review = initialReview(result(), '');
    assert.equal(reviewProblem(review), null);
    assert.match(reviewProblem({ ...review, name: ' ' }).message, /이름/);
    const blank = structuredClone(review);
    blank.requirements[2].title = '';
    assert.deepEqual([reviewProblem(blank).tab, reviewProblem(blank).key], ['requirements', 'R3']);
    blank.requirements[2].on = false;
    assert.equal(reviewProblem(blank), null, '뺀 항목은 막지 않는다');
    const none = structuredClone(review);
    for (const x of [...none.requirements, ...none.notes]) x.on = false;
    assert.match(reviewProblem(none).message, /하나 이상/);
  });

  it('근거 앞뒤 원문을 줄 단위로 보여 주고, 빠진 번호의 줄을 찾는다', () => {
    const text = '머리말\n| PER-01 | 응답<br>시간 | 1초 |\n꼬리말';
    const start = text.indexOf('응답'), end = text.indexOf(' | 1초');
    assert.deepEqual(excerpt(text, { start, end, page: null }), { before: '머리말\n| PER-01 | ', hit: '응답 시간', after: ' | 1초 |\n꼬리말' });
    assert.equal(excerpt(text, null), null);
    const long = excerpt(`${'가'.repeat(500)}\n앞줄\n찾을 문장\n뒷줄\n${'나'.repeat(500)}`, { start: 504, end: 509, page: null });
    assert.deepEqual([long.before, long.hit, long.after], ['앞줄\n', '찾을 문장', '\n뒷줄']);
    assert.equal(lineWith(text, 'PER-01'), 'PER-01 응답 시간 1초');
    assert.equal(lineWith(text, 'PER-99'), '');
  });
});
