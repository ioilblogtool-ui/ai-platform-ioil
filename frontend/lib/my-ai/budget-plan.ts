/** 저축 목표·예산 화면의 표시 규칙 (순수 함수). 실적 계산은 서버(backend/lib/budgetPlan.js)가 한다 */

/** 367만, 1.2억, 9,000. 부호는 붙이지 않는다 */
export function compactWon(n: number): string {
  const abs = Math.abs(Math.round(n));
  if (abs >= 100_000_000) return `${(abs / 100_000_000).toFixed(2).replace(/\.?0+$/, '')}억원`;
  if (abs >= 10_000) return `${Math.round(abs / 10_000).toLocaleString('ko-KR')}만원`;
  return `${abs.toLocaleString('ko-KR')}원`;
}

export const signedWon = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${compactWon(n)}`;

/** 만원 입력칸 → 원. 빈 칸은 null, 숫자가 아니거나 음수면 NaN */
export function readManwon(text: string): number | null {
  const value = text.replace(/,/g, '').trim();
  if (!value) return null;
  return /^\d+(\.\d{1,4})?$/.test(value) ? Math.round(Number(value) * 10_000) : NaN;
}

export const toManwon = (won: number) => String(won / 10_000);

export type GoalDraft =
  | { ok: true; annual: number; months: Record<string, number>; each: number | null }
  | { ok: false; error: string };

/** 목표 입력칸을 읽는다. each는 비워 둔 달에 들어갈 금액 */
export function readGoalDraft(annualText: string, monthTexts: string[]): GoalDraft {
  const annual = readManwon(annualText);
  if (annual === null) return { ok: false, error: '' };
  if (!annual) return { ok: false, error: '연간 목표 금액을 숫자로 입력해주세요.' };
  const months: Record<string, number> = {};
  for (const [i, text] of monthTexts.entries()) {
    const amount = readManwon(text);
    if (Number.isNaN(amount)) return { ok: false, error: `${i + 1}월 목표를 숫자로 입력해주세요.` };
    if (amount !== null) months[i + 1] = amount;
  }
  const total = Object.values(months).reduce((a, b) => a + b, 0);
  const free = 12 - Object.keys(months).length;
  if (total > annual) return { ok: false, error: `월별 목표의 합이 연간 목표보다 ${compactWon(total - annual)} 많습니다.` };
  if (!free && total !== annual) return { ok: false, error: `월별 목표의 합이 연간 목표보다 ${compactWon(annual - total)} 적습니다.` };
  return { ok: true, annual, months, each: free ? (annual - total) / free : null };
}

/** 1월부터 쌓은 합 */
export function cumulative(values: number[]): number[] {
  let sum = 0;
  return values.map((v) => (sum += v));
}

/** 막대·선 차트의 세로 범위. 적자인 달이 있으면 0 아래까지 넓힌다 */
export function chartRange(values: number[]): { min: number; max: number } {
  return { min: Math.min(0, ...values), max: Math.max(1, ...values) };
}
