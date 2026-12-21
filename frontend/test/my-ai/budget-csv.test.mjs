// 가계부 CSV 내려받기 (lib/my-ai/budget-csv.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { budgetCsvFileName, budgetToCsv } from '../../lib/my-ai/budget-csv.ts';

const rec = (over) => ({ record_type: 'expense', category: '식비', amount: 12000, memo: '점심', recorded_at: '2026-12-03', ...over });
const lines = (records) => budgetToCsv(records).replace('\uFEFF', '').trimEnd().split('\r\n');

describe('budgetToCsv', () => {
  it('starts with a BOM and keeps the header when there are no records', () => {
    assert.equal(budgetToCsv([]), '\uFEFF날짜,구분,분류,금액,메모\r\n');
  });

  it('sorts by date, then by entry time, and leaves the input as it was', () => {
    const input = [
      rec({ recorded_at: '2026-12-10', memo: '셋째' }),
      rec({ memo: '둘째', created_at: '2026-12-03T05:00:00Z' }),
      rec({ memo: '첫째', created_at: '2026-12-03T01:00:00Z' }),
    ];
    assert.deepEqual(lines(input).slice(1).map((l) => l.split(',')[4]), ['첫째', '둘째', '셋째']);
    assert.equal(input[0].memo, '셋째');
  });

  it('writes amounts as plain numbers, also when the API returns strings', () => {
    assert.equal(lines([rec({ record_type: 'income', category: '월급', amount: '3500000.00', memo: null })])[1], '2026-12-03,수입,월급,3500000,');
  });

  it('quotes commas, quotes and line breaks', () => {
    assert.ok(budgetToCsv([rec({ memo: '커피, "라떼"\n2잔' })]).includes(',"커피, ""라떼""\n2잔"\r\n'));
  });

  it('keeps text that looks like a formula from running in a spreadsheet', () => {
    for (const memo of ['=1+1', '+82', '-할인', '@메모', ' =1+1']) {
      assert.equal(lines([rec({ memo })])[1].split(',')[4], `'${memo}`);
    }
    assert.equal(lines([rec({ memo: '1-2월' })])[1].split(',')[4], '1-2월');
  });
});

describe('budgetCsvFileName', () => {
  it('names monthly and yearly files', () => {
    assert.equal(budgetCsvFileName(2026, 3), '가계부_2026-03.csv');
    assert.equal(budgetCsvFileName(2026), '가계부_2026.csv');
  });
});
