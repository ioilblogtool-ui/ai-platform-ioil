const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canTransition, allowedTransitions } = require('../lib/contentStatus');

test('파이프라인 정방향 전이를 허용한다', () => {
  const forward = [
    ['idea', 'planned'], ['planned', 'designed'], ['designed', 'ready_dev'],
    ['ready_dev', 'in_dev'], ['in_dev', 'deployed'], ['deployed', 'archived'],
  ];
  for (const [from, to] of forward) assert.equal(canTransition(from, to), true, `${from} → ${to}`);
});

test('한 단계 뒤로 되돌리기를 허용한다', () => {
  assert.equal(canTransition('planned', 'idea'), true);
  assert.equal(canTransition('in_dev', 'ready_dev'), true);
});

test('archived는 idea로만 복원할 수 있다', () => {
  assert.deepEqual(allowedTransitions('archived'), ['idea']);
  assert.equal(canTransition('archived', 'deployed'), false);
});

test('단계를 건너뛰는 전이는 막는다', () => {
  assert.equal(canTransition('idea', 'deployed'), false);
  assert.equal(canTransition('idea', 'designed'), false);
  assert.equal(canTransition('deployed', 'idea'), false);
});

test('같은 상태로의 전이와 알 수 없는 상태는 막는다', () => {
  assert.equal(canTransition('idea', 'idea'), false);
  assert.equal(canTransition('unknown', 'idea'), false);
  assert.equal(canTransition('idea', 'unknown'), false);
  assert.deepEqual(allowedTransitions('unknown'), []);
});
