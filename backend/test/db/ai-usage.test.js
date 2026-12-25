// AI 사용 기록을 실제 DB(로컬 Supabase)에 쓰고 API로 읽는다. 테스트 사용자 A·B의 기록만 만들고 지운다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, USER_A, USER_B } = require('../helpers/aa-env');

const MODEL = 'claude-db-test'; // 이 테스트가 만든 행을 구분하는 이름

describe('AI usage on local DB', { skip: dbSkipReason }, () => {
  let db, logAiUsage, A;
  const clean = () => db.from('ai_usage').delete().eq('model', MODEL).in('user_id', [USER_A, USER_B]);
  const rows = async () => (await db.from('ai_usage').select('*').eq('model', MODEL)).data;

  before(async () => {
    const { api } = require('../helpers/aa-api');
    db = require('../../lib/supabase');
    ({ logAiUsage } = require('../../lib/aiUsageLog'));
    A = api((await getTokens()).A);
    await clean();
  });
  after(async () => { if (db) await clean(); });

  it('기록한 행을 그 사용자의 합계로만 돌려준다', async () => {
    const usage = { input_tokens: 70, output_tokens: 30 };
    await logAiUsage({ userId: USER_A, feature: 'chat', model: MODEL, usage });
    await logAiUsage({ userId: USER_B, feature: 'chat', model: MODEL, usage });
    assert.equal((await rows()).length, 2);
    const res = await A.get('/api/ai-usage');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const mine = res.body.data.months[0].models.find((m) => m.model === MODEL);
    assert.deepEqual([mine.calls, mine.input_tokens, mine.output_tokens, mine.cost_usd], [1, 70, 30, null]);
  });

  it('잘못된 값은 DB가 거절하고 오류를 던지지 않는다', async (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    const before = (await rows()).length;
    await logAiUsage({ userId: USER_A, feature: 'Bad Name', model: MODEL, usage: { input_tokens: 1, output_tokens: 1 } });
    await logAiUsage({ userId: USER_A, feature: 'chat', model: MODEL, usage: { input_tokens: -1, output_tokens: 1 } });
    await logAiUsage({ userId: undefined, feature: 'chat', model: MODEL, usage: { input_tokens: 1, output_tokens: 1 } });
    assert.equal(errors.mock.callCount(), 3);
    assert.equal((await rows()).length, before);
  });
});
