// 커리어 문서 API: 저장 규칙, 공고에 맞는 프로젝트, AI 소개 글에 보내는 범위
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');

const URL = '/api/my-ai/career/documents';
const send = (method, path = '', body) => http(method, URL + path).set(auth(USERS.A)).send(body);
const doc = (over) => ({ kind: 'resume', title: '이력서 1', content: '# 이력서\n\n- 주문 개편', settings: {}, ...over });
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const project = (n, over) => ({ id: uuid(n), user_id: USERS.A.id, employment_id: uuid(90), name: `비밀고객 ${n}`, public_name: `공개 ${n}`, role: '', start_month: `202${n}-01`, end_month: null, overview: '', duties: [], outcomes: [], techs: [], category: '', scope: '', own_techs: [], decisions: [], problems: [], ...over });
const answer = (data) => setClaudeReply({ content: [{ type: 'text', text: JSON.stringify(data) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
const sent = () => JSON.stringify(claudeCalls.at(-1));

beforeEach(resetDb);

test('문서를 만들고 고치고 지운다. 종류는 바뀌지 않는다', async () => {
  const made = await send('post', '', doc({ user_id: USERS.B.id, settings: { project_ids: [uuid(1), uuid(1)], open: false, extra: 1 } }));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { id } = made.body.data;
  assert.equal(supabase.rows('career_documents')[0].user_id, USERS.A.id);
  assert.deepEqual(made.body.data.settings, { project_ids: [uuid(1)], open: false, from: null, to: null, job_id: null });
  const fixed = await send('patch', `/${id}`, { title: '이력서 2', kind: 'review' });
  assert.deepEqual([fixed.body.data.title, fixed.body.data.kind, fixed.body.data.content], ['이력서 2', 'resume', doc().content]);
  assert.equal((await send('get')).body.data.length, 1);
  assert.equal((await send('delete', `/${id}`)).status, 200);
  assert.equal((await send('get', `/${id}`)).status, 404);
  assert.equal((await send('get', '/not-an-id')).status, 404);
});

test('비었거나 너무 길거나 연락처·주소가 든 문서는 저장하지 않는다', async () => {
  const bad = [{ kind: 'memo' }, { title: ' ' }, { content: '' }, { content: 'a'.repeat(30001) }, { content: '연락처 010-1234-5678' }, { content: 'https://wiki.example.com' },
    { settings: { project_ids: ['x'] } }, { settings: { from: '2026-12', to: '2026-01' } }, { settings: { job_id: 'x' } }, { settings: [] }];
  for (const over of bad) assert.equal((await send('post', '', doc(over))).status, 400, JSON.stringify(over).slice(0, 80));
  assert.equal(supabase.rows('career_documents').length, 0);
});

test('공고가 바라는 단어가 나오는 프로젝트를 찾고, 표시한 공고를 앞에 둔다', async () => {
  const job = (n, over) => ({ id: uuid(n), user_id: USERS.A.id, company: '예시회사', title: `공고 ${n}`, mark: null, deadline: null, closed_at: null, judgement: { verdict: '추천', score: 90, needs: [{ area: 'integration', must: true, words: ['Kafka', 'EAI·ESB'], quote: '' }] }, ...over });
  supabase.seed('recruit_jobs', [job(51), job(52, { mark: 'interest', judgement: { ...job(1).judgement, score: 10 } }), job(53, { mark: 'hidden' }), job(54, { judgement: { verdict: '추천' } })]);
  supabase.seed('career_projects', [project(1, { techs: ['Kafka'] }), project(2)]);
  const { data } = (await send('get', '/jobs')).body;
  assert.deepEqual(data.map((j) => j.title), ['공고 52', '공고 51']);
  assert.deepEqual(data[0].words, [{ name: 'Kafka', must: true, project_ids: [uuid(1)] }, { name: 'EAI·ESB', must: true, project_ids: [] }]);
  assert.equal(claudeCalls.length, 0);
});

test('소개 글은 고른 프로젝트만 보내고, 근거 없는 문장은 버리고, 없는 숫자를 알린다', async () => {
  supabase.seed('career_employments', [{ id: uuid(90), user_id: USERS.A.id, company: '가상상점' }]);
  supabase.seed('career_projects', [
    project(1, { duties: ['가상상점 주문 API 설계', '위키 https://wiki.example.com'], outcomes: ['응답 3초 → 1초'], evidence: ['비밀 근거'] }), project(2, { duties: ['고르지 않은 일'] }),
  ]);
  supabase.seed('user_module_records', [{ id: uuid(70), user_id: USERS.A.id, module_key: 'career', record_type: '업무', recorded_at: '2026-05-01', data: { title: '기록 제목', detail: '비밀 원문', salary: 98765432 } }]);
  answer({ summary: '주문 API를 설계해 응답을 70% 줄였습니다.', points: [{ text: 'API 설계', evidence: ['P1', 'P9'] }, { text: '근거 없음', evidence: ['P9'] }] });
  const res = await send('post', '/intro', { kind: 'resume', settings: { project_ids: [uuid(1)] } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.points, [{ text: 'API 설계', evidence: ['비밀고객 1'] }]);
  assert.deepEqual(res.body.data.unsupported, ['70']);
  assert.match(sent(), /공개 1.*주문 API 설계/s);
  for (const hidden of ['비밀', '가상상점', 'wiki', '고르지 않은', '기록 제목', '98765432']) assert.ok(!sent().includes(hidden), hidden);
  assert.equal(supabase.rows('career_documents').length, 0);

  // 성과평가는 그 기간의 업무 기록만 보낸다
  const review = (from, to) => send('post', '/intro', { kind: 'review', settings: { project_ids: [uuid(1)], from, to } });
  assert.equal((await review('2026-06', '2026-12')).status, 422);
  answer({ summary: '정리했습니다.', points: [] });
  assert.equal((await review('2026-01', '2026-05')).status, 200);
  assert.ok(sent().includes('기록 제목') && !sent().includes('주문 API') && !sent().includes('비밀 원문'));
});

test('고른 것이 없거나 틀리면 AI를 부르지 않고, 쓸 수 없는 답은 실패로 알린다', async () => {
  assert.equal((await send('post', '/intro', { kind: 'resume', settings: { project_ids: [] } })).status, 422);
  assert.equal((await send('post', '/intro', { kind: 'memo', settings: {} })).status, 400);
  assert.equal((await send('post', '/intro', { kind: 'resume' })).status, 400);
  assert.equal(claudeCalls.length, 0);
  supabase.seed('career_projects', [project(1)]);
  answer({ summary: '메일은 a@example.com 입니다', points: [] });
  assert.equal((await send('post', '/intro', { kind: 'resume', settings: { project_ids: [uuid(1)] } })).status, 424);
});
