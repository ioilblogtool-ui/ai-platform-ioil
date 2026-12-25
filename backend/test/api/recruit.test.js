// 채용: 수집 결과 저장(중복·종료·실패)과 API. 채용 사이트는 부르지 않고 가짜 출처를 쓴다
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { collectAll, isRunning } = require('../../lib/recruit/collect');
const { SOURCES } = require('../../lib/recruit/sources');

const A = USERS.A.id;
const T1 = '2026-12-20T00:00:00.000Z';
const T2 = '2026-12-21T00:00:00.000Z';
const CRITERIA = { years: 8, fields: ['요리'], roles: [{ name: '한식', keywords: ['한식'] }] };
const BODY = ['담당업무', '- 한식 조리', '자격요건', '- 경력 5년 이상'];
const item = (n, over = {}) => ({ externalId: String(n), company: '예시식당', title: `한식 요리사 ${n}`, category: '', location: '', employment: '', careerText: '경력', deadline: '2026-12-31', url: `https://example.test/${n}`, ...over });
const source = (items, over = {}) => ({ key: 'x', name: '예시', page: 'https://example.test', list: async () => ({ total: items.length, items }), detail: async () => BODY, ...over });
const run = (src, now) => collectAll(A, { sources: [].concat(src), wait: async () => {}, now });
const jobs = () => supabase.rows('recruit_jobs').sort((a, b) => a.external_id.localeCompare(b.external_id));
const state = (key = 'x') => supabase.rows('recruit_sources').find((s) => s.source_key === key);
const send = (method, path, body) => { const r = http(method, `/api/my-ai/recruit${path}`).set(auth(USERS.A)); return body === undefined ? r : r.send(body); };

const originalError = console.error;
beforeEach(() => { resetDb(); supabase.seed('recruit_settings', [{ user_id: A, criteria: CRITERIA, updated_at: T1 }]); console.error = () => {}; });
afterEach(() => { delete process.env.RECRUIT_USER_ID; console.error = originalError; });

test('같은 공고는 한 번만 저장하고 처음 본 날과 표시를 지킨다', async () => {
  await run(source([item(1), item(1), item(2)]), T1);
  assert.equal(jobs().length, 2);
  assert.equal(jobs()[0].judgement.verdict, '추천');
  assert.equal(jobs()[0].min_years, 5);
  await supabase.from('recruit_jobs').update({ mark: 'interest' }).eq('external_id', '1');
  await run(source([item(1, { deadline: '2027-01-10' }), item(2)]), T2);
  const [one] = jobs();
  assert.equal(jobs().length, 2);
  assert.deepEqual([one.first_seen_at, one.last_seen_at, one.mark], [T1, T2, 'interest']);
  assert.deepEqual(one.changes, [{ at: T2, what: '마감 2026-12-31 → 2027-01-10' }]);
});

test('목록에서 사라지면 종료, 다시 나오면 다시 연다', async () => {
  await run(source([item(1), item(2)]), T1);
  await run(source([item(1)]), T2);
  assert.deepEqual(jobs().map((j) => j.closed_at), [null, T2]);
  await run(source([item(1), item(2)]), '2026-12-22T00:00:00.000Z');
  assert.equal(jobs()[1].closed_at, null);
  assert.equal(jobs()[1].changes.at(-1).what, '다시 열림');
});

test('일부만 읽었거나 급감했으면 종료로 처리하지 않고 알린다', async () => {
  const many = Array.from({ length: 12 }, (_, i) => item(i));
  await run(source(many), T1);
  await run(source([item(0)]), T2);
  assert.ok(jobs().every((j) => !j.closed_at));
  assert.match(state().warning, /급감/);
  await run(source([], { list: async () => ({ total: 20, items: many.slice(0, 11) }) }), T2);
  assert.ok(jobs().every((j) => !j.closed_at));
  assert.match(state().warning, /건만 읽음/);
});

test('한 출처가 실패해도 나머지는 저장하고, 마지막 성공 시각을 남긴다', async () => {
  await run([source([item(1)]), source([item(9)], { key: 'y' })], T1);
  await run([source([], { list: async () => { throw new Error('HTTP 503'); } }), source([item(9), item(10)], { key: 'y' })], T2);
  assert.deepEqual([state().error, state().last_try_at, state().last_success_at], ['HTTP 503', T2, T1]);
  assert.equal(state('y').error, '');
  assert.equal(jobs().filter((j) => j.source_key === 'y').length, 2);
  assert.equal(jobs().find((j) => j.source_key === 'x').closed_at, null);
});

test('0건이면 실패로 본다. 출처가 정상 0건이라고 알리면 성공', async () => {
  await run(source([]), T1);
  assert.match(state().error, /0건/);
  await run(source([], { list: async () => ({ total: 0, items: [], emptyOk: true }) }), T2);
  assert.equal(state().error, '');
});

test('상세 요청이 거부되면 그 출처의 상세를 더 부르지 않는다', async () => {
  let calls = 0;
  const detail = async () => { calls++; throw Object.assign(new Error('HTTP 403'), { httpStatus: 403 }); };
  await run(source([item(1), item(2), item(3)], { detail }), T1);
  assert.equal(calls, 1);
  assert.ok(jobs().every((j) => j.judgement.verdict === '확인 필요'));
  assert.match(state().warning, /상세 3건/);
});

test('바뀐 것이 없으면 상세를 다시 읽지 않고, 조건을 바꾸면 다시 읽는다', async () => {
  let calls = 0;
  const src = source([item(1)], { detail: async () => { calls++; return BODY; } });
  await run(src, T1); await run(src, T2);
  assert.equal(calls, 1);
  await supabase.from('recruit_settings').update({ criteria: { ...CRITERIA, years: 3 } }).eq('user_id', A);
  await run(src, T2);
  assert.equal(calls, 2);
  assert.match(jobs()[0].judgement.concerns.join(), /5년이 내 경력 3년보다/);
});

test('관심 조건이 없으면 상세를 읽지 않고 목록만 저장한다', async () => {
  await supabase.from('recruit_settings').delete().eq('user_id', A);
  await run(source([item(1)], { detail: async () => assert.fail('상세를 불렀다') }), T1);
  assert.equal(jobs()[0].judgement, null);
});

test('표시하지 않은 오래된 종료 공고만 지운다', async () => {
  await run(source([item(1), item(2), item(3)]), '2026-10-01T00:00:00.000Z');
  await supabase.from('recruit_jobs').update({ closed_at: '2026-10-02T00:00:00.000Z' }).in('external_id', ['1', '2']);
  await supabase.from('recruit_jobs').update({ mark: 'applied' }).eq('external_id', '1');
  await run(source([item(3)]), T1);
  assert.deepEqual(jobs().map((j) => j.external_id), ['1', '3']);
});

test('GET: 공고와 상태를 주고 내부 값은 빼며 1000건이 넘어도 모두 준다', async () => {
  await run(source(Array.from({ length: 1005 }, (_, i) => item(i)), { detail: null }), T1);
  const res = await send('get', '');
  assert.equal(res.status, 200);
  assert.equal(new Set(res.body.data.jobs.map((j) => j.id)).size, 1005);
  assert.equal('rules_hash' in res.body.data.jobs[0], false);
  assert.equal('user_id' in res.body.data.jobs[0], false);
  assert.deepEqual([res.body.data.hasCriteria, res.body.data.running, res.body.data.enabled], [true, false, false]);
});

test('PATCH 표시: 저장·해제, 틀린 값은 400, 없는 공고는 404', async () => {
  await run(source([item(1)]), T1);
  const path = `/jobs/${jobs()[0].id}`;
  assert.equal((await send('patch', path, { mark: 'hidden' })).status, 200);
  assert.equal(jobs()[0].mark, 'hidden');
  assert.equal((await send('patch', path, { mark: null })).status, 200);
  assert.equal(jobs()[0].mark, null);
  assert.equal((await send('patch', path, { mark: 'x' })).status, 400);
  assert.equal((await send('patch', path, {})).status, 400);
  assert.equal((await send('patch', '/jobs/not-a-uuid', { mark: null })).status, 404);
});

test('관심 조건: 저장하고 다시 읽는다. 틀리면 400이고 바뀌지 않는다', async () => {
  const saved = await send('put', '/settings', { criteria: { years: 5, fields: ['제과'] } });
  assert.equal(saved.status, 200);
  const bad = await send('put', '/settings', { criteria: { years: -1 } });
  assert.deepEqual([bad.status, bad.body.code], [400, 'VALIDATION_FAILED']);
  const { data } = (await send('get', '/settings')).body;
  assert.deepEqual([data.criteria.years, data.criteria.fields, data.saved], [5, ['제과'], true]);
});

test('지금 수집: 지정한 계정만, 도는 중이거나 방금 했으면 거절', async (t) => {
  assert.equal((await send('post', '/collect')).status, 403);
  process.env.RECRUIT_USER_ID = USERS.B.id;
  assert.equal((await send('post', '/collect')).status, 403);
  process.env.RECRUIT_USER_ID = A;

  // 실제 사이트 대신 문이 열릴 때까지 기다리는 가짜 목록으로 바꾼다
  let open;
  const gate = new Promise((r) => { open = r; });
  for (const src of SOURCES) t.mock.method(src, 'list', async () => { await gate; return { total: 0, items: [], emptyOk: true }; });
  assert.equal((await send('post', '/collect')).status, 202);
  assert.equal((await send('get', '/status')).body.data.running, true);
  assert.equal((await send('post', '/collect')).body.code, 'ALREADY_RUNNING');
  open();
  while (isRunning(A)) await new Promise((r) => setTimeout(r, 5));
  assert.equal(supabase.rows('recruit_sources').length, SOURCES.length);
  assert.equal((await send('post', '/collect')).body.code, 'TOO_SOON');
  // 조건을 바꾸면 바로 다시 수집할 수 있다
  await new Promise((r) => setTimeout(r, 5));
  await send('put', '/settings', { criteria: CRITERIA });
  assert.equal((await send('post', '/collect')).status, 202);
  while (isRunning(A)) await new Promise((r) => setTimeout(r, 5));
});
