import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { categoryColor } from '../../lib/my-ai/category-color.ts';

const HUED = ['주거', '식비', '보험료', '생활비', '개인활동', '교통비', '문화·여가', '통신비'];

test('자주 쓰는 카테고리 8개는 서로 다른 색이고 색 토큰이 모두 있다', () => {
  const colors = HUED.map(categoryColor);
  assert.equal(new Set(colors).size, HUED.length);
  const css = readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');
  for (const color of colors) {
    const token = /^var\((--cat-[a-z]+)\)$/.exec(color)?.[1];
    assert.ok(token, color);
    assert.match(css, new RegExp(`${token}: #[0-9a-f]{6};`));
  }
});

test('이름이 조금 달라도 같은 카테고리면 같은 색이다', () => {
  assert.equal(categoryColor(' 통신 '), categoryColor('통신비'));
  assert.equal(categoryColor('주거비'), categoryColor('주거'));
});

test('나머지는 회색으로 나누고, 모르는 이름과 빈 이름은 기타와 같다', () => {
  const grays = ['의료', '교육', '쇼핑', '기타'].map(categoryColor);
  assert.equal(new Set(grays).size, 4);
  for (const gray of grays) assert.match(gray, /^color-mix\(/);
  for (const name of ['가상 항목', '', null, undefined]) assert.equal(categoryColor(name), categoryColor('기타'));
});
