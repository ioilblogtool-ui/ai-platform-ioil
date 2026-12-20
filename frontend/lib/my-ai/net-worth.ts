// 나만의 AI 순자산 계산. 순수 함수 (런타임 import 없음, Node 테스트 대상: test/my-ai/net-worth.test.mjs)
import type { AssetType } from '../api';

// 부채 유형. backend/routes/my-ai/reports.js의 DEBT_TYPES와 같아야 한다.
const DEBT_TYPES: readonly AssetType[] = ['loan_mortgage', 'loan_credit', 'loan_minus', 'debt'];

export function isDebtType(type: string): boolean {
  return (DEBT_TYPES as readonly string[]).includes(type);
}

/** 자산 합계 - 부채 합계. 부채 금액은 양수로 저장된다. 숫자가 아닌 금액은 0으로 본다. */
export function calcNetWorth(assets: readonly { asset_type: string; amount: unknown }[]): number {
  return assets.reduce((sum, a) => {
    const amount = Number(a.amount) || 0;
    return isDebtType(a.asset_type) ? sum - amount : sum + amount;
  }, 0);
}
