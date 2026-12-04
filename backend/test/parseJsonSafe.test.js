const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseJsonSafe } = require('../lib/parseJsonSafe');

test('순수 JSON 문자열을 파싱한다', () => {
  assert.deepEqual(parseJsonSafe('{"score": 80}'), { score: 80 });
});

test('```json 마크다운 블록으로 감싼 응답을 파싱한다', () => {
  const text = '```json\n{"title": "연봉 계산기", "tags": ["a", "b"]}\n```';
  assert.deepEqual(parseJsonSafe(text), { title: '연봉 계산기', tags: ['a', 'b'] });
});

test('언어 표시 없는 ``` 블록도 파싱한다', () => {
  assert.deepEqual(parseJsonSafe('```\n{"ok": true}\n```'), { ok: true });
});

test('JSON 앞뒤에 설명 문장이 붙어 있어도 객체만 꺼낸다', () => {
  const text = '다음은 결과입니다:\n{"score": 42, "reason": "충분히 차별화됨"}\n참고하세요.';
  assert.deepEqual(parseJsonSafe(text), { score: 42, reason: '충분히 차별화됨' });
});

test('깨진 JSON이면 예외 없이 null을 반환한다', () => {
  assert.equal(parseJsonSafe('{"score": 80,'), null);
  assert.equal(parseJsonSafe('{not json}'), null);
});

test('객체가 없으면 null을 반환한다', () => {
  assert.equal(parseJsonSafe('그냥 텍스트'), null);
  assert.equal(parseJsonSafe(''), null);
});

test('문자열이 아닌 입력이면 null을 반환한다', () => {
  assert.equal(parseJsonSafe(undefined), null);
  assert.equal(parseJsonSafe(null), null);
  assert.equal(parseJsonSafe(123), null);
});
