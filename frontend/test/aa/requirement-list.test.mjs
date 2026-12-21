// 요구사항 목록: 원문 제목 묶음, 하위 번호 표시
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupBySection, NO_SECTION, sourceNumbers } from '../../lib/aa/requirement-list.ts';

const row = (id, number, section) => ({ id, source: { ...(number && { externalIds: [number] }), ...(section && { section }) } });

describe('groupBySection', () => {
  it('이어지는 같은 제목을 묶고 원문 순서를 지킨다', () => {
    const groups = groupBySection([row('a', '', '2.1 사용자'), row('b', '', '2.1 사용자'), row('c', '', '2.2 접근'), row('d', '', '2.1 사용자')]);
    assert.deepEqual(groups.map((g) => [g.title, g.items.map((x) => x.id)]), [['2.1 사용자', ['a', 'b']], ['2.2 접근', ['c']], ['2.1 사용자', ['d']]]);
    assert.equal(new Set(groups.map((g) => g.key)).size, 3);
  });
  it('직접 만든 요구사항뿐이면 제목 없이 한 묶음, 섞여 있으면 따로 묶는다', () => {
    assert.deepEqual(groupBySection([{ id: 'a' }, row('b')]).map((g) => [g.title, g.items.length]), [[null, 2]]);
    assert.deepEqual(groupBySection([row('a', '', '1. 개요'), { id: 'b' }]).map((g) => g.title), ['1. 개요', NO_SECTION]);
    assert.deepEqual(groupBySection([]), []);
  });
});

describe('sourceNumbers', () => {
  const shown = (...rows) => rows.length && [...sourceNumbers(rows).values()];
  it('하위 번호에 상위 번호를 붙인다', () => {
    assert.deepEqual(shown(row('a', 'ADM-01', 's'), row('b', '1-1', 's'), row('c', '1-2', 's'), row('d', 'ADM-02', 's'), row('e', 'ADM-03', 's'), row('f', '3-1', 's')),
      ['ADM-01', 'ADM-01 › 1-1', 'ADM-01 › 1-2', 'ADM-02', 'ADM-03', 'ADM-03 › 3-1']);
  });
  it('번호가 다르거나 제목이 다르면 붙이지 않는다', () => {
    assert.deepEqual(shown(row('a', 'SFR-008', 's'), row('b', '가', 's'), row('c', '1-1', 's')), ['SFR-008', '가', '1-1']);
    assert.deepEqual(shown(row('a', 'ADM-01', 's'), row('b', '1-1', 't')), ['ADM-01', '1-1']);
  });
  it('번호가 처음부터 다시 매겨지면 가까운 쪽을 상위로 본다', () => {
    assert.deepEqual(shown(row('a', 'ADM-01', 's'), row('b', 'SEC-01', 's'), row('c', '1-1', 's')), ['ADM-01', 'SEC-01', 'SEC-01 › 1-1']);
  });
  it('번호 없는 요구사항은 넣지 않는다', () => {
    assert.deepEqual([...sourceNumbers([{ id: 'a' }, row('b', '', 's')])], []);
  });
});
