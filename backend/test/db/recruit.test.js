// 채용 저장을 실제 DB(로컬 Supabase)에 대고 확인: 중복 방지, 수집 중 표시 유지, 종료, 정리, 주소 제약.
// 테스트 사용자 B로만 쓰고 끝나면 이 테스트가 만든 행을 지운다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, USER_B } = require('../helpers/aa-env');

describe('채용 수집 on local DB', { skip: dbSkipReason }, () => {
  let db, api, collectAll, savedSettings;
  const SRC = 'test-src';
  const item = (n, over = {}) => ({ externalId: String(n), company: '예시식당', title: `한식 요리사 ${n}`, careerText: '경력', deadline: '2026-12-31', url: `https://example.test/${n}`, ...over });
  const run = (items, now, detail = async () => ['담당업무', '- 한식 조리', '자격요건', '- 경력 5년 이상']) =>
    collectAll(USER_B, { sources: [{ key: SRC, name: '예시', page: 'https://example.test', list: async () => ({ total: items.length, items }), detail }], wait: async () => {}, now });
  const rows = async () => (await db.from('recruit_jobs').select('*').eq('user_id', USER_B).eq('source_key', SRC).order('external_id')).data;
  const clean = async () => {
    await db.from('recruit_jobs').delete().eq('user_id', USER_B).eq('source_key', SRC);
    await db.from('recruit_sources').delete().eq('user_id', USER_B).eq('source_key', SRC);
  };

  before(async () => {
    api = require('../helpers/aa-api').api((await getTokens()).B);
    db = require('../../lib/supabase');
    ({ collectAll } = require('../../lib/recruit/collect'));
    savedSettings = (await db.from('recruit_settings').select('*').eq('user_id', USER_B).maybeSingle()).data;
    await clean();
    const { error } = await db.from('recruit_settings').upsert({ user_id: USER_B, criteria: { years: 8, fields: ['요리'], roles: [{ name: '한식', keywords: ['한식'] }] } });
    assert.equal(error, null);
  });
  after(async () => {
    await clean();
    if (savedSettings) await db.from('recruit_settings').upsert(savedSettings);
    else await db.from('recruit_settings').delete().eq('user_id', USER_B);
  });

  it('수집하는 동안 바꾼 표시를 덮어쓰지 않고, 같은 공고를 두 번 넣지 않는다', async () => {
    await run([item(1), item(2)], '2026-12-20T00:00:00.000Z');
    await run([item(1, { title: '한식 요리사 하나' }), item(2)], '2026-12-21T00:00:00.000Z', async () => {
      await db.from('recruit_jobs').update({ mark: 'interest' }).eq('user_id', USER_B).eq('source_key', SRC).eq('external_id', '2');
      return ['담당업무', '- 한식 조리', '자격요건', '- 경력 6년 이상'];
    });
    const [one, two] = await rows();
    assert.equal((await rows()).length, 2);
    assert.deepEqual([one.title, one.min_years, two.mark], ['한식 요리사 하나', 6, 'interest']);
    assert.equal(new Date(one.first_seen_at).toISOString(), '2026-12-20T00:00:00.000Z');
  });

  it('사라진 공고는 종료로 표시하고, 표시한 공고는 오래돼도 남긴다', async () => {
    await run([item(3)], '2026-12-22T00:00:00.000Z');
    assert.deepEqual((await rows()).map((r) => !!r.closed_at), [true, true, false]);
    await run([item(3)], '2027-03-01T00:00:00.000Z');
    assert.deepEqual((await rows()).map((r) => r.external_id), ['2', '3']);
  });

  it('API로 조회하고 표시를 바꾼다', async () => {
    const list = await api.get('/api/my-ai/recruit');
    assert.equal(list.status, 200);
    const job = list.body.data.jobs.find((j) => j.source_key === SRC && !j.closed_at);
    const res = await api.patch(`/api/my-ai/recruit/jobs/${job.id}`, { mark: 'hidden' });
    assert.equal(res.status, 200);
    assert.equal((await rows()).find((r) => r.id === job.id).mark, 'hidden');
  });

  it('https가 아닌 주소와 모르는 표시 값은 DB가 거부한다', async () => {
    const [row] = await rows();
    assert.equal((await db.from('recruit_jobs').update({ url: 'javascript:alert(1)' }).eq('id', row.id)).error?.code, '23514');
    assert.equal((await db.from('recruit_jobs').update({ mark: 'x' }).eq('id', row.id)).error?.code, '23514');
  });
});
