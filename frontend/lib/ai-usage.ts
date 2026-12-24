/** AI 사용량 응답(GET /api/ai-usage)의 모양과 표시 규칙. 집계와 비용 계산은 서버가 한다 (backend/lib/aiUsage.js) */
export interface UsageTotal {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  /** 단가를 아는 호출의 합계. 하나도 없으면 null */
  cost_usd: number | null;
  /** 단가를 몰라 비용에서 빠진 호출 수 */
  unpriced_calls: number;
}

export interface UsageMonth extends UsageTotal {
  /** YYYY-MM (한국 시간) */
  month: string;
  features: (UsageTotal & { feature: string; label: string })[];
  models: (UsageTotal & { model: string })[];
}

export interface AiUsage {
  /** 기록이 있는 달만, 최근 달부터 */
  months: UsageMonth[];
  prices_checked_at: string;
}

/** 달러. 1센트보다 작은 값은 0으로 보이지 않게 한다. 단가를 모르면 – */
export function formatUsd(value: number | null): string {
  if (value === null) return '–';
  if (value > 0 && value < 0.01) return '$0.01 미만';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString('ko-KR');
}

/** '2026-12' → '2026년 12월' */
export function formatMonth(month: string): string {
  const [year, m] = month.split('-');
  return `${year}년 ${Number(m)}월`;
}
