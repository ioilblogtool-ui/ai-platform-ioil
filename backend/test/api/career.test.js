// 커리어 이력 API: 저장·수정·삭제, 일괄 등록과 되돌리기, 연봉을 AI에 보내지 않기
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');

const URL = '/api/my-ai/career';
const send = (method, path, body) => http(method, URL + path).set(auth(USERS.A)).send(body);
const company = (over = {}) => ({ company: '가상상점', start_month: '2020-01', ...over });

beforeEach(resetDb);

test('이력이 없으면 빈 목록을 준다', async () => {
  const res = await http('get', URL).set(auth(USERS.A));
  assert.deepEqual(res.body.data, { profile: { headline: '', goal: '', stages: [], stage: '' }, employments: [], projects: [], credentials: [], goals: [] });
});

test('회사와 프로젝트를 만들고 고치고 지운다', async () => {
  const e = await send('post', '/employments', company());
  assert.equal(e.status, 201, JSON.stringify(e.body));
  const p = await send('post', '/projects', { employment_id: e.body.data.id, name: '주문 개편', start_month: '2020-02', user_id: USERS.B.id });
  assert.equal(p.status, 201, JSON.stringify(p.body));
  assert.equal(supabase.rows('career_projects')[0].user_id, USERS.A.id);

  // 저장된 시작 월과 견준다
  assert.equal((await send('patch', `/projects/${p.body.data.id}`, { end_month: '2020-01' })).status, 400);
  const fixed = await send('patch', `/projects/${p.body.data.id}`, { end_month: '2020-12', outcomes: ['3초 → 1초'] });
  assert.deepEqual([fixed.status, fixed.body.data.end_month, fixed.body.data.outcomes], [200, '2020-12', ['3초 → 1초']]);
  assert.equal((await send('delete', `/projects/${p.body.data.id}`)).status, 200);
  assert.equal((await send('delete', `/projects/${p.body.data.id}`)).status, 404);
  assert.equal((await send('patch', '/projects/not-a-uuid', { name: '이름' })).status, 404);
});

test('프로젝트에 의사결정과 근거를 적고, 내부 주소는 거절한다', async () => {
  const e = (await send('post', '/employments', company())).body.data;
  const p = (await send('post', '/projects', { employment_id: e.id, name: '하나', start_month: '2020-01' })).body.data;
  const decisions = [{ title: '메시지 큐', options: 'A, B', choice: 'A', reason: '순서 보장', result: '' }];
  const saved = await send('patch', `/projects/${p.id}`, { decisions, evidence: ['설계서 v1'], basis: 'guess' });
  assert.deepEqual([saved.status, saved.body.data.decisions, saved.body.data.evidence, saved.body.data.basis], [200, decisions, ['설계서 v1'], 'guess']);
  const refused = await send('patch', `/projects/${p.id}`, { evidence: ['https://wiki.example.com/1'] });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /인터넷 주소/);
  assert.deepEqual(supabase.rows('career_projects')[0].evidence, ['설계서 v1']);
});

test('목표를 만들고 끝냄으로 바꾸고 지운다', async () => {
  const goal = await send('post', '/goals', { title: '자격증', due_month: '2027-03', user_id: USERS.B.id });
  assert.equal(goal.status, 201, JSON.stringify(goal.body));
  assert.equal(supabase.rows('career_goals')[0].user_id, USERS.A.id);
  const done = await send('patch', `/goals/${goal.body.data.id}`, { status: 'done' });
  assert.deepEqual([done.status, done.body.data.status, done.body.data.due_month], [200, 'done', '2027-03']);
  assert.equal((await send('patch', `/goals/${goal.body.data.id}`, { status: 'later' })).status, 400);
  assert.equal((await send('delete', `/goals/${goal.body.data.id}`)).status, 200);
});

test('프로젝트를 다른 회사로 옮긴다', async () => {
  const [a, b] = [await send('post', '/employments', company()), await send('post', '/employments', company({ company: '예시은행' }))].map((r) => r.body.data.id);
  const p = (await send('post', '/projects', { employment_id: a, name: '하나', start_month: '2020-01' })).body.data;
  const moved = await send('patch', `/projects/${p.id}`, { employment_id: b });
  assert.deepEqual([moved.status, moved.body.data.employment_id], [200, b]);
});

test('프로필은 한 사람에 하나다', async () => {
  await send('put', '/profile', { headline: '하나', goal: '목표' });
  const res = await send('put', '/profile', { headline: '둘' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(supabase.rows('career_profiles').map((r) => r.headline), ['둘']);
});

test('일괄 등록은 회사·프로젝트를 이어 넣고, 있던 회사에는 프로젝트만 더한다', async () => {
  const first = await send('post', '/import', { employments: [{ ...company(), projects: [{ name: '하나', start_month: '2020-01' }] }], credentials: [{ kind: 'award', name: '상' }] });
  assert.deepEqual([first.status, first.body.data], [201, { employments: 1, projects: 1, credentials: 1 }]);
  const id = supabase.rows('career_employments')[0].id;
  await send('post', '/import', { employments: [{ id, projects: [{ name: '둘', start_month: '2020-03' }] }] });
  assert.equal(supabase.rows('career_employments').length, 1);
  assert.deepEqual(supabase.rows('career_projects').map((p) => [p.name, p.employment_id]), [['하나', id], ['둘', id]]);
});

test('일괄 등록에 틀린 항목이 있으면 아무것도 넣지 않는다', async () => {
  const res = await send('post', '/import', { employments: [company(), { ...company({ company: '예시은행' }), projects: [{ name: '하나' }] }] });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /^하나 — /);
  assert.equal(supabase.rows('career_employments').length, 0);
});

test('일괄 등록이 도중에 실패하면 이번에 넣은 것만 지운다', async (t) => {
  await send('post', '/employments', company({ company: '있던 회사' }));
  const from = supabase.from.bind(supabase);
  t.mock.method(supabase, 'from', (table) => (table === 'career_projects' ? { insert: async () => ({ data: null, error: new Error('가짜 실패') }) } : from(table)));
  t.mock.method(console, 'error', () => {});
  const res = await send('post', '/import', { employments: [{ ...company(), projects: [{ name: '하나', start_month: '2020-01' }] }] });
  assert.equal(res.status, 500);
  assert.deepEqual(supabase.rows('career_employments').map((e) => e.company), ['있던 회사']);
});
