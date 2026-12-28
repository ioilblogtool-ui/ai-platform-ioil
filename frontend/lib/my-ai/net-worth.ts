// 나만의 AI 자산의 부채 구분. 순자산은 서버(backend/lib/myHome.js)가 계산한다. 순수 함수 (런타임 import 없음, Node 테스트 대상: test/my-ai/net-worth.test.mjs)
import type { AssetType } from '../api';

// 부채 유형. backend/lib/assetStats.js의 DEBT_TYPES와 같아야 한다.
const DEBT_TYPES: readonly AssetType[] = ['loan_mortgage', 'loan_credit', 'loan_minus', 'debt'];

export function isDebtType(type: string): boolean {
  return (DEBT_TYPES as readonly string[]).includes(type);
}
