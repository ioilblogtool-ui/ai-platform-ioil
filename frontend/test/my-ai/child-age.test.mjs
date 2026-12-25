// 육아 화면의 아이별 나이 (lib/my-ai/child-age.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ageLabel, birthDateOf, childNames, monthsOld } from '../../lib/my-ai/child-age.ts';

const rec = (child_name, birth_date = null) => ({ child_name, birth_date });

describe('monthsOld', () => {
  it('태어난 날짜가 되어야 한 달이 찬다', () => {
    assert.equal(monthsOld('2025-10-20', '2026-12-19'), 13);
    assert.equal(monthsOld('2025-10-20', '2026-12-20'), 14);
  });

  it('그 날짜가 없는 달은 말일에 한 달이 찬다', () => {
    assert.equal(monthsOld('2026-01-31', '2026-02-27'), 0);
    assert.equal(monthsOld('2026-01-31', '2026-02-28'), 1);
  });

  it('태어나기 전이거나 날짜가 아니면 null', () => {
    assert.equal(monthsOld('2026-12-25', '2026-12-24'), null);
    assert.equal(monthsOld('모름', '2026-12-24'), null);
  });
});

describe('ageLabel', () => {
  it('24개월 전은 개월, 그 뒤는 세와 개월', () => {
    assert.equal(ageLabel('2026-12-24', '2026-12-24'), '0개월');
    assert.equal(ageLabel('2025-01-01', '2026-12-31'), '23개월');
    assert.equal(ageLabel('2025-01-01', '2027-01-01'), '2세');
    assert.equal(ageLabel('2025-01-01', '2027-04-01'), '2세 3개월');
  });

  it('생년월일이 없으면 빈 문자열', () => {
    assert.equal(ageLabel(null, '2026-12-24'), '');
  });
});

describe('아이별 생년월일', () => {
  // 최신순 목록. 생년월일은 첫 기록에만 있다
  const records = [rec('민준'), rec('서연', '2024-03-02'), rec(null), rec('민준', '2025-10-20')];

  it('최신 기록에 생년월일이 없어도 이전 기록에서 찾는다', () => {
    assert.equal(birthDateOf(records, '민준'), '2025-10-20');
  });

  it('다른 아이의 생년월일을 쓰지 않는다', () => {
    assert.equal(birthDateOf(records, '서연'), '2024-03-02');
    assert.equal(birthDateOf(records, '하준'), null);
  });

  it('이름은 중복 없이, 이름 없는 기록은 뺀다', () => {
    assert.deepEqual(childNames(records), ['민준', '서연']);
  });
});
