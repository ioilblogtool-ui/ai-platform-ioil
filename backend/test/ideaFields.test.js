const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pickIdeaFields } = require('../lib/ideaFields');

const ALLOWED_KEYS = [
  'result_summary', 'suggested_titles', 'suggested_outline', 'seo_keywords',
  'strengths', 'weaknesses', 'score',
].sort();

test('정상 응답의 아이디어 필드를 그대로 유지한다', () => {
  const out = pickIdeaFields({
    result_summary: '요약',
    suggested_titles: ['제목1', '제목2'],
    suggested_outline: ['섹션1'],
    seo_keywords: ['키워드'],
    strengths: '강점',
    weaknesses: '약점',
    score: 85,
  });
  assert.deepEqual(out, {
    result_summary: '요약',
    suggested_titles: ['제목1', '제목2'],
    suggested_outline: ['섹션1'],
    seo_keywords: ['키워드'],
    strengths: '강점',
    weaknesses: '약점',
    score: 85,
  });
});

test('서버가 정해야 하는 컬럼은 AI 응답에 있어도 제거한다 (프롬프트 인젝션 방지)', () => {
  const out = pickIdeaFields({
    result_summary: 'ok',
    content_item_id: '00000000-0000-0000-0000-000000000000',
    is_selected: true,
    generation_job_id: 'job-x',
    model: 'gpt',
    id: 'forced-id',
  });
  assert.deepEqual(Object.keys(out).sort(), ALLOWED_KEYS);
  for (const key of ['content_item_id', 'is_selected', 'generation_job_id', 'model', 'id']) {
    assert.equal(key in out, false, `${key}가 남아 있으면 안 된다`);
  }
});

test('score를 0~100 정수로 맞춘다', () => {
  assert.equal(pickIdeaFields({ score: 150 }).score, 100);
  assert.equal(pickIdeaFields({ score: -5 }).score, 0);
  assert.equal(pickIdeaFields({ score: '72.6' }).score, 73);
  assert.equal(pickIdeaFields({ score: 'abc' }).score, null);
  assert.equal(pickIdeaFields({}).score, null);
});

test('배열 필드에서 문자열이 아닌 항목은 버리고, 배열이 아니면 null', () => {
  assert.deepEqual(pickIdeaFields({ suggested_titles: ['a', 1, null, 'b'] }).suggested_titles, ['a', 'b']);
  assert.equal(pickIdeaFields({ seo_keywords: 'not-array' }).seo_keywords, null);
});

test('텍스트 필드에 객체가 오면 JSON 문자열로 저장한다', () => {
  assert.equal(pickIdeaFields({ strengths: { a: 1 } }).strengths, '{"a":1}');
});

test('객체가 아닌 입력이면 빈 객체를 반환한다', () => {
  assert.deepEqual(pickIdeaFields(null), {});
  assert.deepEqual(pickIdeaFields('text'), {});
});
