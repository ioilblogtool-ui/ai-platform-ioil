/** 가계부 내역을 엑셀에서 열 수 있는 CSV로 바꾼다 (화면과 무관한 순수 함수) */

type CsvRecord = {
  record_type: 'income' | 'expense';
  category: string | null;
  amount: number | string;
  memo: string | null;
  recorded_at: string;
  created_at?: string;
};

const HEADER = ['날짜', '구분', '분류', '금액', '메모'];

/** 엑셀이 수식으로 실행할 수 있는 글자로 시작하면 앞에 '를 붙여 글자로 읽게 한다 */
function textCell(value: string | null | undefined): string {
  const text = value ?? '';
  const safe = /^\s*[=+\-@]|^[\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** 날짜가 이른 순서로 적는다. 맨 앞 BOM이 있어야 엑셀에서 한글이 깨지지 않는다 */
export function budgetToCsv(records: CsvRecord[]): string {
  const rows = [...records]
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at) || (a.created_at ?? '').localeCompare(b.created_at ?? ''))
    .map((r) => [
      textCell(r.recorded_at.slice(0, 10)),
      r.record_type === 'income' ? '수입' : '지출',
      textCell(r.category),
      String(Number(r.amount)),
      textCell(r.memo),
    ].join(','));
  return '\uFEFF' + [HEADER.join(','), ...rows].join('\r\n') + '\r\n';
}

/** 가계부_2026-12.csv (월), 가계부_2026.csv (연) */
export function budgetCsvFileName(year: number, month?: number): string {
  return `가계부_${year}${month ? `-${String(month).padStart(2, '0')}` : ''}.csv`;
}
