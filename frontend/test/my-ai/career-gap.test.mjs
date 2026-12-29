import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalFrom, showDemand, showHave } from '../../lib/my-ai/career-gap.ts';

const word = (name, have = null) => ({ name, count: 1, have });
const area = (words, over) => ({ area: 'infra', must: 2, prefer: 1, level: 2, target: null, status: 'short', words, ...over });

test('기록에 없는 말로 목표를 채우고, 모두 있으면 수준을 목표로 둔다', () => {
  const has = { kind: 'project', count: 1, names: ['정산'] };
  assert.deepEqual(goalFrom(area([word('Linux', has), word('Kubernetes'), word('WAS')])), { title: 'Infrastructure: Kubernetes, WAS 경험 쌓기', area: 'infra' });
  assert.equal(goalFrom(area([word('Linux', has)])).title, 'Infrastructure: L3 프로젝트 적용까지 올리기');
});

test('요구한 공고 수와 근거를 글로 보인다', () => {
  assert.equal(showDemand(area([])), '필수·담당업무 2곳 · 우대 1곳');
  assert.equal(showDemand(area([], { must: 0 })), '우대 1곳');
  assert.equal(showHave(word('a')), '내 기록에 없음');
  assert.equal(showHave(word('a', { kind: 'study', count: 4, names: ['CKA', 'CKAD', 'SAA'] })), '학습·자격증만: CKA, CKAD, SAA 외 1개');
});
