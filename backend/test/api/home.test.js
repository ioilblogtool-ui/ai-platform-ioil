// GET /api/home: 자기 데이터만 모으고, 한 서비스가 실패해도 나머지는 보낸다
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const uid = USERS.A.id;
const get = async () => {
  const res = await http('get', '/api/home').set(auth(USERS.A));
  assert.equal(res.status, 200);
  return res.body.data.services;
};
const group = (service, kind) => service.groups.find((g) => g.kind === kind);
const realFrom = supabase.from;
const realError = console.error;

beforeEach(() => { resetDb(); seedUser('A'); seedUser('B'); });
afterEach(() => { supabase.from = realFrom; console.error = realError; });

test('자기 데이터만 세고 보여 준다', async () => {
  const services = await get();
  assert.deepEqual(group(services.ops, 'job_failed').items.map((i) => i.id), [IDS.A.job]);
  assert.deepEqual(group(services.ops, 'document_pending').items.map((i) => i.contentId), [IDS.A.item]);
  assert.equal(services.ops.count, 1);
  assert.equal(services.casebook.count, 1);
  assert.ok(!JSON.stringify(services).includes('B 소유'));
});

test('마지막으로 수집한 날의 새 추천 공고를 세고, 그날 처음 수집한 출처는 뺀다', async () => {
  const day = '2026-12-20T23:10:00.000Z';
  await supabase.from('recruit_sources').update({ last_success_at: day }).eq('user_id', uid);
  const job = (n, source_key, over) => ({ id: `job-${n}`, user_id: uid, source_key, external_id: `x${n}`, company: '예시회사', title: '개발자', mark: null, deadline: null, closed_at: null, judgement: { verdict: '추천' }, first_seen_at: day, ...over });
  supabase.seed('recruit_jobs', [job(1, 'src'), job(2, 'first'), job(3, 'src', { first_seen_at: '2026-12-10T00:00:00.000Z' })]);
  assert.deepEqual(group((await get()).my, 'recruit_new').items, [{ count: 1, at: day }]);
});

test('관심 공고의 마감을 알리고 메모는 보내지 않는다', async () => {
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  await supabase.from('recruit_jobs').update({ mark: 'interest', deadline: today }).eq('user_id', uid);
  await supabase.from('cb_improvements').update({ status: 'approved' }).eq('user_id', uid);
  const services = await get();
  assert.equal(services.my.count, 1);
  assert.equal(group(services.my, 'recruit_deadline').items[0].daysLeft, 0);
  assert.equal(group(services.casebook, 'improvement_approved').items[0].count, 1);
  assert.ok(!JSON.stringify(services).includes('메모'));
});

test('한 서비스가 실패하면 그 서비스만 null이다', async () => {
  console.error = () => {};
  supabase.from = (table) => {
    if (table === 'aa_projects') throw new Error('연결 끊김');
    return realFrom.call(supabase, table);
  };
  const services = await get();
  assert.equal(services.aa, null);
  assert.equal(services.ops.count, 1);
});
