// DB 깨워 두기가 실제 Supabase(로컬)에서 오류 없이 도는지 본다. 읽기만 한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason } = require('../helpers/aa-env');
const { warmDb } = require('../../lib/dbKeepWarm');

test('실제 DB에서 auth와 자료 조회가 모두 성공한다', { skip: dbSkipReason }, async () => {
  const supabase = require('@supabase/supabase-js').createClient(
    process.env.AA_TEST_SUPABASE_URL, process.env.AA_TEST_SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  assert.deepEqual((await warmDb(supabase)).failed, []);
});
