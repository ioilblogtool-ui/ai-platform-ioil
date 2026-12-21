// 모든 public 테이블은 브라우저 세션(anon 키 + 로그인 JWT)으로 직접 읽을 수 없다.
// 읽을 수 있으면 비밀번호만 확인한 토큰으로 2단계 로그인을 우회할 수 있다.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { dbSkipReason, getTokens, anonClient } = require('../helpers/aa-env');

const DIR = path.resolve(__dirname, '../../../supabase/migrations');
const sql = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).map((f) => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n');
const TABLES = [...new Set([...sql.matchAll(/create table (?:if not exists )?"?public"?\."?(\w+)"?/gi)].map((m) => m[1]))];

describe('브라우저에서 테이블 직접 접근 차단', { skip: dbSkipReason }, () => {
  let clients;
  before(async () => { clients = { login: (await getTokens()).clients.A, anon: anonClient() }; });

  it('마이그레이션에서 테이블 목록을 찾았다', () => assert.ok(TABLES.length >= 35, `${TABLES.length}개`));
  for (const table of TABLES) {
    it(table, async () => {
      for (const client of Object.values(clients)) {
        const { error } = await client.from(table).select('*').limit(1);
        assert.equal(error?.code, '42501');
      }
    });
  }
});
