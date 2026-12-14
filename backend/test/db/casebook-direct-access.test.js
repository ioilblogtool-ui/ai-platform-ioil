// Casebook: 브라우저 세션(anon 키 + 로그인 JWT)으로 cb_* 테이블 직접 접근은 모두 거부 — Express API 전용 경계.
// 로컬 Supabase(backend/.env.test.local)가 있어야 돈다. AA DB 테스트와 같은 테스트 사용자 A를 쓴다.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, USER_A } = require('../helpers/aa-env');

const TABLES = ['cb_settings', 'cb_cases', 'cb_events', 'cb_retros', 'cb_improvements', 'cb_versions', 'cb_scores'];

describe('Casebook direct browser access is blocked', { skip: dbSkipReason }, () => {
  let browser;
  before(async () => {
    browser = (await getTokens()).clients.A;
  });

  const denied = (r) => r.error && r.error.code === '42501';

  for (const table of TABLES) {
    it(`${table} 읽기 거부`, async () => {
      assert.ok(denied(await browser.from(table).select('*').limit(1)));
    });
  }

  it('cb_cases·cb_settings 쓰기 거부', async () => {
    assert.ok(denied(await browser.from('cb_cases').insert({
      user_id: USER_A, kind: 'test', package_code: 'x', stage: 'x', started_month: '2026-12',
    })));
    assert.ok(denied(await browser.from('cb_settings').upsert({ user_id: USER_A, codes: {} })));
  });
});
