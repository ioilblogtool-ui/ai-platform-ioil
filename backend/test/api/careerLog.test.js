// 커리어 업무 기록 API: 정리는 저장하지 않고, 이력에는 확인한 문장만 한 번 들어간다
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;
const send = (method, path, body) => http(method, `/api/my-ai/career/logs${path}`).set(auth(USERS.A)).send(body);
const reply = (data, over) => setClaudeReply({ content: [{ type: 'text', text: JSON.stringify(data) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, ...over });
const log = (over) => ({ type: '성과', title: '배치 개선', recorded_at: '2026-12-28', ...over });
const stored = (id) => supabase.rows('user_module_records').find((r) => r.id === id);
const project = () => supabase.rows('career_projects').find((r) => r.id === A.careerProject);

beforeEach(() => { resetDb(); seedUser('A'); seedUser('B'); });

test('정리한 후보만 돌려주고 저장하지 않는다. 이력과 이름은 AI에 보내지 않는다', async () => {
  const before = supabase.rows('user_module_records').length;
  reply({ type: '성과', title: '배치 개선', role: '', sentence: '배치 분리로 30분 → 10분 단축', outcomes: ['30분 → 10분'], skills: [], techs: ['Kafka'], questions: ['대상 건수는?'] });
  const res = await send('post', '/draft', { text: '배치를 나눠 30분이 10분이 됐다' });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual([res.body.data.title, res.body.data.techs, res.body.data.questions, res.body.data.unsupported], ['배치 개선', [], ['대상 건수는?'], []]);
  assert.equal(supabase.rows('user_module_records').length, before);
  assert.equal(claudeCalls.length, 1);
  const sent = JSON.stringify(claudeCalls[0]);
  assert.ok(!sent.includes(project().name) && !sent.includes(supabase.rows('career_employments')[0].company));
});

test('막은 글은 AI를 부르지 않고, 거절·잘림은 이유를 알린다', async () => {
  assert.equal((await send('post', '/draft', { text: '서버 10.20.30.40 점검' })).status, 400);
  assert.equal(claudeCalls.length, 0);
  reply({}, { stop_reason: 'refusal' });
  assert.deepEqual([(await send('post', '/draft', { text: '한 일' })).status], [424]);
  reply({}, { stop_reason: 'max_tokens' });
  assert.match((await send('post', '/draft', { text: '한 일' })).body.error, /나눠서/);
});

test('저장하고 고친다. 커리어가 아닌 기록은 고칠 수 없다', async () => {
  const made = await send('post', '', log({ project_id: A.careerProject, module_key: 'health', user_id: USERS.B.id }));
  assert.equal(made.status, 201, made.text);
  const { id } = made.body.data;
  assert.deepEqual([stored(id).user_id, stored(id).module_key, stored(id).data.project_id], [USERS.A.id, 'career', A.careerProject]);
  const fixed = await send('patch', `/${id}`, log({ title: '새 제목' }));
  assert.deepEqual([fixed.status, fixed.body.data.data.title, fixed.body.data.data.project_id], [200, '새 제목', null]);
  assert.equal((await send('post', '', log({ title: '' }))).status, 400);

  const other = '00000000-0000-4000-8000-00000000abcd';
  supabase.seed('user_module_records', [{ id: other, user_id: USERS.A.id, module_key: 'health', data: { weight: 1 }, recorded_at: '2026-12-28' }]);
  assert.equal((await send('patch', `/${other}`, log())).status, 404);
});

test('확인한 문장을 이력에 한 번만 더하고, 기록을 고쳐도 넣은 표시는 남는다', async () => {
  const body = { project_id: A.careerProject, section: 'outcomes', text: '30분 → 10분 단축' };
  const first = await send('post', `/${A.careerLog}/apply`, body);
  assert.equal(first.status, 200, first.text);
  await send('post', `/${A.careerLog}/apply`, body);
  assert.deepEqual(project().outcomes, ['30분 → 10분 단축']);
  await send('patch', `/${A.careerLog}`, log({ project_id: A.careerProject }));
  assert.deepEqual(stored(A.careerLog).data.applied, body);

  // 이력의 줄 수 한도를 넘기지 않는다
  const lines = Array.from({ length: 40 }, (_, i) => `줄 ${i}`);
  await http('patch', `/api/my-ai/career/projects/${A.careerProject}`).set(auth(USERS.A)).send({ duties: lines });
  assert.equal((await send('post', `/${A.careerLog}/apply`, { ...body, section: 'duties' })).status, 400);
  assert.equal(project().duties.length, 40);
  assert.equal((await send('post', `/${A.careerLog}/apply`, { ...body, section: 'skills' })).status, 400);
});
