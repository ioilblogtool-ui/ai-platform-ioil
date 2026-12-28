// 자산의 부채 구분 (lib/my-ai/net-worth.ts). 순자산 계산은 backend/test/myHome.test.js가 검사한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isDebtType } from '../../lib/my-ai/net-worth.ts';

const { DEBT_TYPES } = createRequire(import.meta.url)('../../../backend/lib/assetStats.js');

test('부채 유형이 백엔드와 같다', () => {
  assert.ok(DEBT_TYPES.length > 0);
  for (const type of DEBT_TYPES) assert.equal(isDebtType(type), true, type);
  for (const type of ['real_estate', 'stock', 'cash', 'pension', 'gold', 'crypto', 'other']) assert.equal(isDebtType(type), false, type);
});
