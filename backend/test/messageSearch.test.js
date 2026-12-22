const { test } = require('node:test');
const assert = require('node:assert/strict');
const { escapeLike, normalizeQuery, makeSnippet } = require('../lib/messageSearch');

test('escapeLike: %, _, \\ 를 글자 그대로 찾게 한다', () => {
  assert.equal(escapeLike('100%_a\\b'), '100\\%\\_a\\\\b');
});

test('normalizeQuery: 공백을 정리하고 2~100자만 받는다', () => {
  assert.equal(normalizeQuery('  대출   금리 '), '대출 금리');
  assert.equal(normalizeQuery('a'), null);
  assert.equal(normalizeQuery('   '), null);
  assert.equal(normalizeQuery('x'.repeat(101)), null);
  assert.equal(normalizeQuery(['ab']), null);
  assert.equal(normalizeQuery(undefined), null);
});

test('makeSnippet: 검색어 주변을 한 줄로 자르고 잘린 쪽에 …을 붙인다', () => {
  const long = `${'가'.repeat(50)}\n\n찾을 Keyword 여기${'나'.repeat(100)}`;
  const s = makeSnippet(long, 'keyword');
  assert.ok(s.startsWith('…'));
  assert.ok(s.endsWith('…'));
  assert.ok(s.includes('찾을 Keyword 여기'));
  assert.ok(!s.includes('\n'));
});

test('makeSnippet: 짧은 본문은 그대로, 검색어가 없으면 앞부분', () => {
  assert.equal(makeSnippet('짧은 본문', '본문'), '짧은 본문');
  assert.equal(makeSnippet('x'.repeat(100), 'zz'), `${'x'.repeat(80)}…`);
});
