// 채용 화면의 회사 정보: 표시 규칙과 companies.json 형식
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { companyFacts, findCompany, formatMoney, mapUrl } from '../../lib/my-ai/company.ts';

const DATA = createRequire(import.meta.url)('../../lib/my-ai/companies.json');
const src = 'https://example.test';
const company = (over = {}) => ({ name: '예시', hq: null, employees: null, revenue: null, operatingProfit: null, benefits: [], benefitsSource: null, ...over });

describe('회사 정보 표시', () => {
  for (const [eok, text] of [[12345, '1조 2,345억원'], [20000, '2조원'], [340, '340억원'], [0, '0억원'], [-12, '-12억원'], [-10001, '-1조 1억원']]) {
    it(`${eok}억`, () => assert.equal(formatMoney(eok), text));
  }
  it('확인하지 못한 값도 줄을 남긴다', () => {
    assert.deepEqual(companyFacts(company()).map((f) => [f.label, f.value, f.source]), ['본사', '임직원', '매출', '영업이익'].map((l) => [l, '확인하지 못함', null]));
  });
  it('기준 시점, 영업수익, 손실을 표시한다', () => {
    const facts = companyFacts(company({
      employees: { value: 1234, asOf: '2025-12', source: src }, revenue: { value: 500, year: 2025, basis: '연결', label: '영업수익', source: src },
      operatingProfit: { value: -30, year: 2024, basis: '', source: src },
    }));
    assert.deepEqual(facts.slice(1).map((f) => [f.label, f.value, f.when]), [['임직원', '1,234명', '2025.12 기준'], ['영업수익', '500억원', '2025년 연결'], ['영업이익', '-30억원 (손실)', '2024년']]);
  });
  it('이름이 정확히 같은 회사만 찾는다', () => {
    const list = [company({ name: '예시' }), company({ name: '예시뱅크' })];
    assert.equal(findCompany(list, '예시뱅크').name, '예시뱅크');
    assert.equal(findCompany(list, '예시증권'), null);
  });
  it('지도 주소', () => assert.equal(mapUrl('서울 1'), 'https://map.naver.com/p/search/%EC%84%9C%EC%9A%B8%201'));
});

describe('companies.json', () => {
  const https = (v, what) => assert.match(v ?? '', /^https:\/\/\S+$/, what);
  it('확인한 날짜가 있고 회사 이름이 겹치지 않는다', () => {
    assert.match(DATA.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Set(DATA.companies.map((c) => c.name)).size, DATA.companies.length);
  });
  for (const c of DATA.companies) {
    it(`${c.name}: 값마다 출처와 기준이 있다`, () => {
      for (const key of ['hq', 'employees', 'revenue', 'operatingProfit']) if (c[key]) https(c[key].source, key);
      if (c.employees) { assert.ok(Number.isInteger(c.employees.value) && c.employees.value > 0); assert.match(c.employees.asOf, /^\d{4}(-\d{2})?$/); }
      for (const m of [c.revenue, c.operatingProfit]) {
        if (!m) continue;
        assert.ok(Number.isInteger(m.value) && m.year >= 2023, '억원 정수와 연도');
        assert.ok(['연결', '별도', ''].includes(m.basis));
      }
      assert.ok(c.benefits.length <= 8 && c.benefits.every((b) => b && b.length <= 40), '복지는 짧게');
      if (c.benefits.length) https(c.benefitsSource, '복지 출처');
      assert.ok(c.hq || c.employees || c.revenue || c.operatingProfit || c.benefits.length, '빈 회사는 넣지 않는다');
    });
  }
});
