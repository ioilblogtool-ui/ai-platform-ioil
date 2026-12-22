const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readSource } = require('../lib/aa/intake-read');
const { dropOverlays, closeSpacing, closeLabel, openSides, findColumns } = require('../lib/aa/intake-pdf-layout');

const at = (s, x, y = 700, w = s.length * 10) => ({ s, x, y, w, h: 10 });

describe('PDF 글자 배치', () => {
  it('겹쳐 찍은 글은 하나만 남기고, 옆에 나란한 같은 글자는 남긴다', () => {
    assert.equal(dropOverlays([at('제목', 50), at('제목', 50.4)]).length, 1);
    assert.equal(dropOverlays([at('l', 50, 700, 2.5), at('l', 52.5, 700, 2.5)]).length, 2);
    assert.equal(dropOverlays([at('제목', 50, 700), at('제목', 50, 685)]).length, 2);
  });

  it('자간이 넓은 줄만 띄어쓰기를 지운다', () => {
    const text = (line) => closeSpacing(line).map((t) => t.s).join(' ');
    assert.equal(text([at('가 상', 50), at('주 문', 90), at('시 스 템 은', 130)]), '가상 주문 시스템은');
    assert.equal(text([at('볼 수 있는 화면', 50), at('다음 줄', 200)]), '볼 수 있는 화면 다음 줄');
    assert.equal(text([at('1 2 3', 50), at('4 5 6', 100)]), '1 2 3 4 5 6');
  });

  it('벌려 쓴 번호와 칸 이름을 붙이고, 보통 글은 그대로 둔다', () => {
    assert.equal(closeLabel('S F R - 0 0 1', false), 'SFR-001');
    assert.equal(closeLabel('SFR- 001', true), 'SFR-001');
    assert.equal(closeLabel('구 분', true), '구분');
    for (const s of ['가 나 다', '1 2 3 4', '제 3 조', 'SFR- 001 항목']) assert.equal(closeLabel(s, false), s);
    for (const s of ['필수 항목', '1 2 3 4', '10 - 20', '회원 100']) assert.equal(closeLabel(s, true), s);
  });

  it('가로선이 세로선 바깥까지 이어진 표만 양옆 칸을 더한다', () => {
    const lines = (x0, x1, n = 3) => Array.from({ length: n }, () => ({ x0, x1 }));
    assert.deepEqual(openSides([100, 200], lines(50, 300)), [50, 100, 200, 300]);
    assert.deepEqual(openSides([50, 100, 300], lines(50, 300)), [50, 100, 300]);
    assert.deepEqual(openSides([100, 200], lines(50, 300, 1)), [100, 200]);
  });

  it('문장으로 채워진 두 단만 나눈다', () => {
    const rows = (n, make) => Array.from({ length: n }, (_, i) => make(700 - i * 15, i));
    const title = [at('제목', 60, 720, 480)];
    const prose = [title, ...rows(8, (y, i) => [at(`왼${i}`, 60, y, 220), at(`오${i}`, 310, y, i % 3 ? 220 : 40)])];
    const found = findColumns(prose, 595);
    assert.equal(found.start, 1);
    assert.equal(found.end, 9);
    assert.deepEqual([found.left[1][0].s, found.right[1][0].s], ['왼1', '오1']);

    const names = rows(8, (y) => [at('이름', 60, y, 60), at('설명', 310, y, 220)]); // 선 없는 표
    assert.equal(findColumns(names, 595), null);
    assert.equal(findColumns(prose.slice(0, 4), 595), null); // 너무 짧다
    assert.equal(findColumns(rows(8, (y) => [at('본문', 60, y, 470)]), 595), null);
  });
});

it('가상 PDF: 양옆 선 없는 표, 벌린 글자, 겹친 글자, 2단을 바르게 읽는다', async () => {
  const { text } = await readSource(fs.readFileSync(path.join(__dirname, 'fixtures/intake-layouts.pdf')), 'pdf');
  assert.equal(text.split('1. 기능 요구사항').length, 2);
  assert.ok(text.includes('| 번호 | 구분 | 내용 | 비고 |'));
  assert.ok(text.includes('| SFR-001 | 기능 | 회원은 예약 내역을 조회할 수 있어야 한다. | 필수 |'));
  assert.ok(text.includes('자간을 넓게 준 문장도 그대로 읽는다.'));
  assert.ok(text.lastIndexOf('가상 예약 시스템') < text.indexOf('둘째 단의 문단'));
});
