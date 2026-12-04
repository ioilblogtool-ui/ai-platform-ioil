// 자동 아이디어 생성의 카테고리 로테이션: 최근 25개 콘텐츠에 없는 우선 카테고리를 앞에서부터 고른다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PRIORITY_CATEGORIES, pickTodayCategory } = require('../lib/contentIdeaPolicy');

const items = (cats) => cats.map((category) => ({ category }));

test('기존 콘텐츠가 없으면 첫 우선 카테고리', () => {
  assert.equal(pickTodayCategory([]), PRIORITY_CATEGORIES[0]);
  assert.equal(pickTodayCategory(), PRIORITY_CATEGORIES[0]);
});

test('최근에 다룬 카테고리는 건너뛴다', () => {
  const recent = items([PRIORITY_CATEGORIES[0], PRIORITY_CATEGORIES[1]]);
  assert.equal(pickTodayCategory(recent), PRIORITY_CATEGORIES[2]);
});

test('최근 25개 밖의 콘텐츠는 보지 않는다', () => {
  const filler = Array.from({ length: 25 }, () => ({ category: '기타' }));
  const old = items([PRIORITY_CATEGORIES[0]]);
  assert.equal(pickTodayCategory([...filler, ...old]), PRIORITY_CATEGORIES[0]);
});

test('카테고리가 비어 있는 항목은 무시한다', () => {
  assert.equal(pickTodayCategory([{ category: null }, {}]), PRIORITY_CATEGORIES[0]);
});

test('최근 25개가 모두 우선 카테고리면 26번째 우선 카테고리', () => {
  assert.ok(PRIORITY_CATEGORIES.length > 25);
  assert.equal(pickTodayCategory(items(PRIORITY_CATEGORIES.slice(0, 25))), PRIORITY_CATEGORIES[25]);
});

test('최근 25개가 같은 카테고리여도 나머지 중 첫 번째를 고른다', () => {
  const recent = items(Array(25).fill(PRIORITY_CATEGORIES[0]));
  assert.equal(pickTodayCategory(recent), PRIORITY_CATEGORIES[1]);
});
