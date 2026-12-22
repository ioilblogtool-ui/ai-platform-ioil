// 대출 추가(중도) 상환 계산. 순수 함수 (런타임 import 없음, Node 테스트 대상: test/my-ai/loan-prepay.test.mjs)
// 입력값만으로 계산하고 저장하지 않는다. 금리는 연 고정, 월 복리(연 금리 / 12)로 본다.

export type RepaymentMethod = '원리금균등' | '원금균등' | '만기일시';

export const REPAYMENT_METHODS: readonly RepaymentMethod[] = ['원리금균등', '원금균등', '만기일시'];

export type LoanInput = {
  balance: number;        // 남은 원금 (원)
  annualRatePct: number;  // 연 금리 (%)
  months: number;         // 남은 기간 (개월)
  method: RepaymentMethod;
};

export type LoanPlan = {
  months: number;         // 다 갚을 때까지 남은 개월 수
  totalInterest: number;  // 앞으로 낼 이자 합계
  firstPayment: number;   // 다음 달 납입액 (원금 + 이자)
};

export type PrepayResult = {
  base: LoanPlan;         // 추가 상환하지 않을 때
  shorten: LoanPlan;      // 추가 상환 + 월 납입액(원금균등은 월 원금) 유지 → 기간 단축
  reduce: LoanPlan;       // 추가 상환 + 기간 유지 → 월 납입액 감소
  fee: number;            // 중도상환수수료
};

const MAX_MONTHS = 1200;

/** 원리금균등 월 납입액 */
export function annuityPayment(balance: number, monthlyRate: number, months: number): number {
  if (balance <= 0 || months <= 0) return 0;
  if (monthlyRate === 0) return balance / months;
  return (balance * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months));
}

/**
 * 한 달씩 상환해 남은 기간과 이자 합계를 구한다.
 * fixed.payment(원리금균등) 또는 fixed.principal(원금균등)을 주면 그 금액을 유지한다.
 */
export function simulateLoan(
  input: LoanInput,
  fixed: { payment?: number; principal?: number } = {},
): LoanPlan {
  const { balance, months, method } = input;
  const r = input.annualRatePct / 100 / 12;
  if (balance <= 0) return { months: 0, totalInterest: 0, firstPayment: 0 };

  if (method === '만기일시') {
    return { months, totalInterest: balance * r * months, firstPayment: balance * r };
  }

  const payment = method === '원리금균등' ? (fixed.payment ?? annuityPayment(balance, r, months)) : 0;
  const principalPerMonth = method === '원금균등' ? (fixed.principal ?? balance / months) : 0;

  let rest = balance;
  let totalInterest = 0;
  let count = 0;
  let firstPayment = 0;
  while (rest > 0.5 && count < MAX_MONTHS) {
    const interest = rest * r;
    const principal = Math.min(method === '원리금균등' ? payment - interest : principalPerMonth, rest);
    if (principal <= 0) break; // 납입액이 이자보다 작아 줄지 않음
    if (count === 0) firstPayment = principal + interest;
    rest -= principal;
    totalInterest += interest;
    count += 1;
  }
  return { months: count, totalInterest, firstPayment };
}

/** 추가 상환 전후 비교. 입력이 계산할 수 없는 값이면 null */
export function calcPrepay(input: LoanInput, extra: number, feeRatePct = 0): PrepayResult | null {
  const { balance, annualRatePct, months } = input;
  if (!(balance > 0) || !(months >= 1) || !(annualRatePct >= 0) || !(extra > 0) || !(feeRatePct >= 0)) return null;
  const wholeMonths = Math.round(months);
  const loan = { ...input, months: wholeMonths };
  const paid = Math.min(extra, balance);
  const after = { ...loan, balance: balance - paid };
  const r = annualRatePct / 100 / 12;

  const base = simulateLoan(loan);
  const shorten = simulateLoan(after, {
    payment: annuityPayment(balance, r, wholeMonths),
    principal: balance / wholeMonths,
  });
  const reduce = simulateLoan(after);
  return { base, shorten, reduce, fee: (paid * feeRatePct) / 100 };
}

/**
 * 대출 시작일과 기간(년)으로 오늘 기준 남은 개월 수. 알 수 없으면 null.
 * today는 'YYYY-MM-DD'.
 */
export function remainingMonths(startDate: string | undefined, termYears: number | undefined, today: string): number | null {
  if (!startDate || !termYears || termYears <= 0) return null;
  const s = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate);
  const t = /^(\d{4})-(\d{2})-(\d{2})/.exec(today);
  if (!s || !t) return null;
  let elapsed = (Number(t[1]) - Number(s[1])) * 12 + (Number(t[2]) - Number(s[2]));
  if (Number(t[3]) < Number(s[3])) elapsed -= 1; // 이번 달 납입일이 아직 안 옴
  return Math.max(0, Math.round(termYears * 12) - Math.max(0, elapsed));
}
