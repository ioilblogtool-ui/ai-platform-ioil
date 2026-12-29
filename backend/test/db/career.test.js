// 커리어 이력을 실제 DB(로컬 Supabase)에 쓴다. 테스트 사용자 A의 [aa-test] 회사만 만들고 지운다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, USER_A, USER_B } = require('../helpers/aa-env');

const NAME = '[aa-test] 가상상점';

describe('커리어 이력 on local DB', { skip: dbSkipReason }, () => {
  let db, A;
  const clean = async () => {
    await db.from('career_employments').delete().in('user_id', [USER_A, USER_B]).like('company', '[aa-test]%');
    await db.from('career_goals').delete().eq('user_id', USER_A).like('title', '[aa-test]%');
    await db.from('career_skills').delete().eq('user_id', USER_B);
    await db.from('career_credentials').delete().eq('user_id', USER_A).like('name', '[aa-test]%');
  };
  before(async () => {
    const { api } = require('../helpers/aa-api');
    db = require('../../lib/supabase');
    A = api((await getTokens()).A);
    await clean();
  });
  after(async () => { if (db) await clean(); });

  it('일괄 등록한 이력을 그대로 돌려받고, 회사를 지우면 프로젝트도 지워진다', async () => {
    const project = { name: '주문 개편', start_month: '2020-02', end_month: null, duties: ['설계, "개발"', '배포 {자동화}'], outcomes: ['3초 → 1초'], techs: ['Java 21', 'Kafka(발행, 소비)'],
      basis: 'guess', category: '구축', scope: '설계', own_techs: ['Kafka'], decisions: [{ title: '큐 "선택"', options: 'A, B', choice: 'A', reason: '순서', result: '' }],
      problems: [{ title: '지연', action: '분리', result: '해소' }], evidence: ['설계서 {v1}'], retro: '배운 점', interview: [{ question: '왜?', answer: '순서 때문에' }] };
    const res = await A.post('/api/my-ai/career/import', {
      employments: [{ company: NAME, start_month: '2020-01', projects: [project] }], credentials: [{ kind: 'award', name: '[aa-test] 상', end_month: '2020-05' }],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { data } = (await A.get('/api/my-ai/career')).body;
    const e = data.employments.find((x) => x.company === NAME);
    const saved = data.projects.filter((p) => p.employment_id === e.id);
    assert.deepEqual([e.basis, e.end_month, saved.length], ['self', null, 1]);
    assert.deepEqual(Object.fromEntries(Object.keys(project).map((k) => [k, saved[0][k]])), project);
    assert.equal((await A.patch(`/api/my-ai/career/employments/${e.id}`, { end_month: '2021-03' })).status, 200);
    assert.equal((await A.del(`/api/my-ai/career/employments/${e.id}`)).status, 200);
    assert.equal((await db.from('career_projects').select('id').eq('employment_id', e.id)).data.length, 0);
  });

  it('목표를 저장하고, DB도 모르는 상태와 목록이 아닌 의사결정을 막는다', async () => {
    const res = await A.post('/api/my-ai/career/goals', { title: '[aa-test] 자격증', due_month: '2027-03' });
    assert.deepEqual([res.status, res.body.data.status], [201, 'planned'], JSON.stringify(res.body));
    assert.equal((await db.from('career_goals').update({ status: 'x' }).eq('id', res.body.data.id)).error?.code, '23514');
    const { data: e } = await db.from('career_employments').insert({ user_id: USER_A, company: NAME, start_month: '2020-01' }).select('id').single();
    const bad = await db.from('career_projects').insert({ user_id: USER_A, employment_id: e.id, name: '하나', start_month: '2020-01', decisions: {} });
    assert.equal(bad.error?.code, '23514');
  });

  it('역량은 영역마다 하나이고, DB도 1~5가 아닌 수준을 막는다', async () => {
    const B = require('../helpers/aa-api').api((await getTokens()).B);
    for (const level of [2, 3]) assert.equal((await B.put('/api/my-ai/career/skills/infra', { level, target: 5 })).status, 200);
    const { data } = await db.from('career_skills').select('area, level, target').eq('user_id', USER_B);
    assert.deepEqual(data, [{ area: 'infra', level: 3, target: 5 }]);
    assert.equal((await db.from('career_skills').update({ level: 6 }).eq('user_id', USER_B)).error?.code, '23514');
    const goal = await A.post('/api/my-ai/career/goals', { title: '[aa-test] 공부', subject: 'CKA', study_hours: 60, area: 'infra' });
    assert.deepEqual([goal.status, goal.body.data.study_hours, goal.body.data.area], [201, 60, 'infra'], JSON.stringify(goal.body));
  });

  it('DB도 잘못된 달과 다른 사용자의 회사에 붙는 프로젝트를 막는다', async () => {
    const bad = await db.from('career_employments').insert({ user_id: USER_A, company: NAME, start_month: '2020-13' });
    assert.equal(bad.error?.code, '23514');
    const reversed = await db.from('career_employments').insert({ user_id: USER_A, company: NAME, start_month: '2020-05', end_month: '2020-01' });
    assert.equal(reversed.error?.code, '23514');
    const { data: mine } = await db.from('career_employments').insert({ user_id: USER_A, company: NAME, start_month: '2020-01' }).select('id').single();
    const cross = await db.from('career_projects').insert({ user_id: USER_B, employment_id: mine.id, name: '끼워 넣기', start_month: '2020-01' });
    assert.equal(cross.error?.code, '23503');
  });
});
