// 커리어 이력 API: 저장·수정·삭제, 일괄 등록과 되돌리기, 업무 기록과 역량 추천에서 AI에 보내는 범위
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');

const URL = '/api/my-ai/career';
const send = (method, path, body) => http(method, URL + path).set(auth(USERS.A)).send(body);
const company = (over = {}) => ({ company: '가상상점', start_month: '2020-01', ...over });

beforeEach(resetDb);

test('이력이 없으면 빈 목록을 준다', async () => {
  const res = await http('get', URL).set(auth(USERS.A));
  assert.deepEqual(res.body.data, { profile: { headline: '', goal: '', stages: [], stage: '' }, employments: [], projects: [], credentials: [], goals: [], skills: [], study: [], designs: [] });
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

const answer = (json) => setClaudeReply({ content: [{ type: 'text', text: JSON.stringify(json) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
const sent = () => JSON.stringify(claudeCalls.at(-1));
const record = (module_key, data, over = {}) => supabase.seed('user_module_records', [{ id: `${module_key}-${data.title ?? data.subject}`, user_id: USERS.A.id, module_key, record_type: '업무', recorded_at: '2026-12-01', data, ...over }]);

test('업무 기록을 정리하며 그 무렵 프로젝트를 고르고, 의사결정을 프로젝트에 한 번만 더한다', async () => {
  const e = (await send('post', '/employments', company())).body.data;
  const add = async (over) => (await send('post', '/projects', { employment_id: e.id, start_month: '2026-11', ...over })).body.data;
  await add({ name: '끝난 일', start_month: '2020-01', end_month: '2020-05' });
  const p = await add({ name: '비밀고객 정산', public_name: '금융사 정산', techs: ['Kafka'] });
  const decision = { title: '전달 방식', options: 'DB 폴링', choice: 'Kafka', reason: '순서 보장', result: '' };
  answer({ type: '아키텍처 결정', title: '정산 전달 방식 결정', project: 'P1', areas: ['integration'], decisions: [decision] });
  const draft = await send('post', '/logs/draft', { text: 'Kafka로 정했다', recorded_at: '2026-12-10' });
  assert.deepEqual([draft.status, draft.body.data.project_id, draft.body.data.areas, draft.body.data.decisions], [200, p.id, ['integration'], [decision]], JSON.stringify(draft.body));
  assert.ok(sent().includes('금융사 정산'));
  for (const hidden of ['비밀고객', '끝난 일', '가상상점']) assert.ok(!sent().includes(hidden), hidden);
  assert.deepEqual(supabase.rows('career_projects').find((x) => x.id === p.id).decisions ?? [], []);   // 정리만으로는 바뀌지 않는다

  const log = (await send('post', '/logs', { type: '아키텍처 결정', title: '정산 전달 방식 결정', recorded_at: '2026-12-10', project_id: p.id, areas: ['integration'], decisions: [decision] })).body.data;
  for (let i = 0; i < 2; i += 1) assert.equal((await send('post', `/logs/${log.id}/apply`, { project_id: p.id, section: 'decisions', index: 0 })).status, 200);
  assert.deepEqual(supabase.rows('career_projects').find((x) => x.id === p.id).decisions, [decision]);
  assert.equal((await send('post', `/logs/${log.id}/apply`, { project_id: p.id, section: 'decisions', index: 3 })).status, 404);
});

test('역량은 추천만으로 저장되지 않고, 회사·본래 이름·연봉·근거는 보내지 않는다', async () => {
  const none = await send('post', '/skills/suggest');
  assert.deepEqual([none.status, claudeCalls.length], [422, 0]);
  const e = (await send('post', '/employments', company())).body.data;
  const p = (await send('post', '/projects', { employment_id: e.id, name: '비밀고객 전환', start_month: '2020-01', duties: ['EKS 전환 설계', '위키 https://wiki.example.com'], evidence: ['비밀 산출물'], retro: '비밀 회고' })).body.data;
  record('career', { title: '표준 정리', detail: '비밀 원문', salary: 98765432 });
  record('learning', { subject: 'CKA', study_min: 90 });
  answer({ skills: [{ area: 'infra', level: 4, reason: 'EKS 전환을 설계했다', evidence: ['P1'], next: '표준 수립' }, { area: 'cloud', level: 3, reason: '', evidence: ['S1'], next: '' }] });
  const res = await send('post', '/skills/suggest');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const infra = res.body.data.find((s) => s.area === 'infra');
  assert.deepEqual([res.body.data.length, infra.level, infra.evidence], [8, 4, [{ kind: 'project', id: p.id, name: '비밀고객 전환' }]]);
  assert.equal(res.body.data.find((s) => s.area === 'cloud').level, 2);
  assert.match(sent(), /EKS 전환 설계.*표준 정리.*CKA 2시간/s);
  for (const hidden of ['비밀', '가상상점', 'wiki', '98765432']) assert.ok(!sent().includes(hidden), hidden);
  assert.equal(supabase.rows('career_skills').length, 0);
});

test('확정한 역량은 영역마다 하나이고, 목표에 이은 과목의 공부 시간을 함께 준다', async () => {
  await send('put', '/skills/infra', { level: 2, target: 4, note: 'CKA 준비' });
  const saved = await send('put', '/skills/infra', { level: 3 });
  assert.deepEqual([saved.status, saved.body.data.level, saved.body.data.target], [200, 3, 4]);
  assert.equal(supabase.rows('career_skills').length, 1);
  assert.equal((await send('put', '/skills/infra', { level: 6 })).status, 400);
  assert.equal((await send('put', '/skills/cooking', { level: 1 })).status, 404);
  const goal = await send('post', '/goals', { title: 'CKA', subject: 'CKA', study_hours: 60, area: 'infra' });
  assert.deepEqual([goal.status, goal.body.data.study_hours], [201, 60], JSON.stringify(goal.body));
  for (const bad of [{ area: 'cooking' }, { study_hours: 1.5 }, { study_hours: '60' }]) assert.equal((await send('patch', `/goals/${goal.body.data.id}`, bad)).status, 400, JSON.stringify(bad));
  record('learning', { subject: 'CKA', study_min: 90 });
  const { data } = (await http('get', URL).set(auth(USERS.A))).body;
  assert.deepEqual(data.study, [{ subject: 'CKA', minutes: 90, last: '2026-12-01' }]);
  assert.deepEqual(data.skills.map((s) => [s.area, s.level]), [['infra', 3]]);
});

test('공고 비교는 내 공고와 이력만 쓰고, AI를 부르거나 저장하지 않는다', async () => {
  const needs = [{ area: 'integration', must: true, words: ['Kafka'], quote: '- Kafka 경험' }];
  const job = (id, user, over) => ({ id, user_id: user.id, source_key: 's', external_id: id, company: '예시회사', title: id, url: 'https://example.test', mark: 'interest', deadline: null, closed_at: null, first_seen_at: '2026-12-01', changes: [], judgement: { verdict: '추천', score: 70, needs }, ...over });
  supabase.seed('recruit_jobs', [job('mine', USERS.A), job('theirs', USERS.B)]);
  await send('put', '/skills/integration', { level: 2 });
  const get = async (q = '') => (await http('get', `${URL}/gap${q}`).set(auth(USERS.A))).body.data;
  const before = await get();
  assert.deepEqual([before.total, before.jobs.map((j) => j.title), before.areas[0].status, before.areas[0].words[0].have], [1, ['mine'], 'short', null]);
  const e = (await send('post', '/employments', company())).body.data;
  await send('post', '/projects', { employment_id: e.id, name: '정산', start_month: '2020-01', techs: ['Kafka'] });
  assert.deepEqual((await get('?scope=good')).areas[0].words[0].have, { kind: 'project', count: 1, names: ['정산'] });
  assert.equal(claudeCalls.length, 0);
  const list = (await http('get', '/api/my-ai/recruit').set(auth(USERS.A))).body.data.jobs;
  assert.deepEqual([list[0].judgement.verdict, 'needs' in list[0].judgement], ['추천', false]);   // 채용 목록에는 싣지 않는다
});
