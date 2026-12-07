// Sprint 12 Q2 — 답변 블록 분할 (lib/aa/answer-blocks.ts). 외부 AI 답변 형태 고정 예제 5종
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { splitAnswerBlocks, titleFromExcerpt, toLf, EXCERPT_MAX } from '../../lib/aa/answer-blocks.ts';

/** 모든 블록이 LF 정규화한 원문의 부분 문자열이고 위치가 맞는지 (서버 포함 검사와 같은 조건) */
function assertSubstrings(md) {
  const src = toLf(md);
  const blocks = splitAnswerBlocks(md);
  for (const b of blocks) {
    assert.equal(src.slice(b.start, b.end), b.text);
    assert.ok(src.includes(b.text));
    assert.notEqual(b.text.trim(), '');
  }
  return blocks;
}

describe('splitAnswerBlocks', () => {
  it('ChatGPT style: heading, numbered findings with bold, closing paragraph', () => {
    const md = [
      '## 주요 위험',
      '',
      '1. **DB 단일 장애점**: PostgreSQL이 단일 인스턴스입니다.',
      '   Replica와 자동 장애 조치를 두세요.',
      '',
      '2. **캐시 만료**: Redis TTL이 정의되지 않았습니다.',
      '',
      '요약하면 DB 가용성이 가장 큽니다.',
    ].join('\n');
    const blocks = assertSubstrings(md);
    assert.deepEqual(blocks.map((b) => b.kind), ['heading', 'list', 'list', 'text']);
    assert.deepEqual(blocks.map((b) => b.selectable), [false, true, true, true]);
    assert.equal(blocks[1].text, '1. **DB 단일 장애점**: PostgreSQL이 단일 인스턴스입니다.\n   Replica와 자동 장애 조치를 두세요.');
  });

  it('Claude style: heading attached to a nested list stays one block', () => {
    const md = '### 신뢰성\n- Order API\n  - 재시도 정책 없음\n  - 타임아웃 3초\n- Gateway\n\n### 비용\n과한 Replica 수';
    const blocks = assertSubstrings(md);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].kind, 'text');   // 제목 + 목록 → 제목만 있는 블록이 아니므로 선택 가능
    assert.equal(blocks[0].selectable, true);
    assert.match(blocks[0].text, /타임아웃 3초\n- Gateway$/);
  });

  it('keeps blank lines inside code fences', () => {
    const md = '설정 예시:\n\n```yaml\nspring:\n\n  datasource:\n    url: jdbc:postgresql://db\n```\n\n~~~\na\n\n~~~\n끝';
    const blocks = assertSubstrings(md);
    assert.deepEqual(blocks.map((b) => b.kind), ['text', 'code', 'code']);
    assert.equal(blocks[1].text, '```yaml\nspring:\n\n  datasource:\n    url: jdbc:postgresql://db\n```');
    assert.equal(blocks[2].text, '~~~\na\n\n~~~\n끝');   // 닫는 펜스 다음 줄은 빈 줄이 아니면 같은 블록
  });

  it('tables and quotes', () => {
    const md = '| 항목 | 위험 |\n|---|---|\n| DB | 높음 |\n\n> 참고: 추정입니다.';
    const blocks = assertSubstrings(md);
    assert.deepEqual(blocks.map((b) => b.kind), ['table', 'quote']);
  });

  it('CRLF input, whitespace-only lines, and oversized blocks', () => {
    const md = '첫 문단\r\n둘째 줄\r\n   \r\n\r\n둘째 문단\r\n';
    const blocks = assertSubstrings(md);
    assert.deepEqual(blocks.map((b) => b.text), ['첫 문단\n둘째 줄', '둘째 문단']);
    const big = splitAnswerBlocks('x'.repeat(EXCERPT_MAX + 1));
    assert.equal(big[0].selectable, false);
    assert.deepEqual(splitAnswerBlocks(''), []);
    assert.deepEqual(splitAnswerBlocks('\n\n  \n'), []);
  });
});

describe('titleFromExcerpt', () => {
  it('strips markdown from the first line', () => {
    assert.equal(titleFromExcerpt('1. **DB 단일 장애점**: PostgreSQL이 단일 인스턴스입니다.\n둘째'), 'DB 단일 장애점: PostgreSQL이 단일 인스턴스입니다.');
    assert.equal(titleFromExcerpt('```yaml\nspring:'), 'spring:');
    assert.equal(titleFromExcerpt('| DB | 높음 |'), 'DB · 높음');
    assert.equal(titleFromExcerpt('- `Redis` [TTL](http://x) 없음'), 'Redis TTL 없음');
    assert.equal(titleFromExcerpt('가'.repeat(200)).length, 120);
  });
});
