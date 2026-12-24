// Casebook API 동작: 설정 코드 검사, 메모 검사, 케이스 상세 묶음, 개선 항목 상태 전이, 버전 중복
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;

beforeEach(() => {
  resetDb();
  seedUser('A');
  seedUser('B');
});

const send = (method, path, body) => {
  const req = http(method, path).set(auth(USERS.A));
  return body === undefined ? req : req.send(body);
};

const validCase = { kind: 'test', package_code: 'pkg-a', stage: 'stage-1', started_month: '2026-12' };

test('설정: 조회하면 모든 목록 키가 있고, 저장하면 정규화된다', async () => {
  let res = await send('get', '/api/casebook/settings');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.codes.package.map(c => c.code), ['pkg-a', 'pkg-b']);

  res = await send('put', '/api/casebook/settings', { codes: { package: [{ code: 'x1', label: 'X' }] } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.codes.package, [{ code: 'x1', label: 'X' }]);
  assert.deepEqual(res.body.data.codes.step, []);
  const row = supabase.rows('cb_settings').find(r => r.user_id === USERS.A.id);
  assert.deepEqual(row.codes.package, [{ code: 'x1', label: 'X' }]);
});

test('설정: 잘못된 형식은 400 VALIDATION_FAILED', async () => {
  const res = await send('put', '/api/casebook/settings', { codes: { package: [{ code: 'a' }, { code: 'a' }] } });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'VALIDATION_FAILED');
});

test('설정이 없는 사용자도 빈 목록을 받는다', async () => {
  supabase.reset();
  supabase.addUser(USERS.A.token, { id: USERS.A.id, email: USERS.A.email, app_metadata: USERS.A.app_metadata });
  const res = await send('get', '/api/casebook/settings');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.codes.package, []);
});

test('케이스 생성: 설정 코드만 받고 user_id는 서버가 정한다', async () => {
  const res = await send('post', '/api/casebook/cases', { ...validCase, user_id: USERS.B.id, career_band: 'band-1' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.user_id, USERS.A.id);
  assert.equal(res.body.data.career_band, 'band-1');
  assert.equal(res.body.data.ai_used, false);
});

test('케이스 생성: 설정에 없는 코드·잘못된 월·필수 누락은 400', async () => {
  for (const body of [
    { ...validCase, package_code: 'unknown' },
    { ...validCase, stage: 'stage-9' },
    { ...validCase, role_group: 'nope' },
    { ...validCase, started_month: '2026-12-01' },
    { ...validCase, kind: 'other' },
    { kind: 'test', stage: 'stage-1', started_month: '2026-12' },
  ]) {
    const res = await send('post', '/api/casebook/cases', body);
    assert.equal(res.status, 400, `${JSON.stringify(body)} → ${res.status}`);
    assert.equal(res.body.code, 'VALIDATION_FAILED');
  }
});

test('케이스 수정: 필수 칸은 비울 수 없다', async () => {
  const res = await send('patch', `/api/casebook/cases/${A.cbCase}`, { stage: '' });
  assert.equal(res.status, 400);
  const ok = await send('patch', `/api/casebook/cases/${A.cbCase}`, { stage: 'stage-2', local_ref_removed: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.data.stage, 'stage-2');
  assert.equal(ok.body.data.local_ref_removed, true);
});

test('케이스 목록: 이벤트 수와 총 소요 분을 붙인다', async () => {
  await send('post', `/api/casebook/cases/${A.cbCase}/events`, { step_code: 'step-2', minutes: 15 });
  const res = await send('get', '/api/casebook/cases');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].event_count, 2);
  assert.equal(res.body.data[0].total_minutes, 45);
});

test('케이스 상세: 이벤트(시간순)·회고·연결된 개선 항목을 함께 준다', async () => {
  await send('post', `/api/casebook/cases/${A.cbCase}/events`, { step_code: 'step-2', occurred_at: '2026-11-30T00:00:00Z' });
  const res = await send('get', `/api/casebook/cases/${A.cbCase}`);
  assert.equal(res.status, 200);
  const { case: c, events, retro, improvements } = res.body.data;
  assert.equal(c.id, A.cbCase);
  assert.deepEqual(events.map(e => e.step_code), ['step-2', 'step-1']);
  assert.equal(retro.went_well, 'A 메모');
  assert.deepEqual(improvements.map(i => i.id), [A.cbImprovement]);
});

test('이벤트: 설정에 없는 스텝·결과 코드, 잘못된 분은 400', async () => {
  for (const body of [{ step_code: 'step-9' }, { step_code: 'step-1', result_code: 'bad' }, { step_code: 'step-1', minutes: -5 }, {}]) {
    const res = await send('post', `/api/casebook/cases/${A.cbCase}/events`, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const ok = await send('post', `/api/casebook/cases/${A.cbCase}/events`, { step_code: 'step-1', result_code: 'ok', tool_version: 'v2', minutes: 10 });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.ok(ok.body.data.occurred_at);
});

test('회고: 저장·덮어쓰기, 이메일·전화번호·300자 초과는 400', async () => {
  let res = await send('put', `/api/casebook/cases/${A.cbCase}/retro`, { went_well: '순서가 명확했다', blocked: '', next_change: '체크리스트 추가' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.blocked, null);
  assert.equal(supabase.rows('cb_retros').filter(r => r.case_id === A.cbCase).length, 1);

  for (const body of [{ went_well: 'me@example.com 회신' }, { blocked: '010-1234-5678' }, { next_change: '가'.repeat(301) }]) {
    res = await send('put', `/api/casebook/cases/${A.cbCase}/retro`, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.body.code, 'VALIDATION_FAILED');
  }
});

test('개선 항목: proposed로 만들고 한 단계씩 옮긴다. applied는 반영 버전 필요', async () => {
  let res = await send('post', '/api/casebook/improvements', { source_case_id: A.cbCase, target_type: 'pattern', method_note: '순서 바꾸기' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const id = res.body.data.id;
  assert.equal(res.body.data.status, 'proposed');

  res = await send('patch', `/api/casebook/improvements/${id}`, { status: 'applied', applied_version: 'v2' });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'INVALID_TRANSITION');

  res = await send('patch', `/api/casebook/improvements/${id}`, { status: 'approved' });
  assert.equal(res.status, 200);
  res = await send('patch', `/api/casebook/improvements/${id}`, { status: 'applied' });
  assert.equal(res.status, 400);
  assert.equal(res.body.details.field, 'applied_version');
  res = await send('patch', `/api/casebook/improvements/${id}`, { status: 'applied', applied_version: 'v2', before_metric: 40 });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  res = await send('patch', `/api/casebook/improvements/${id}`, { status: 'verified', after_metric: '32.5' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.after_metric, 32.5);
  res = await send('patch', `/api/casebook/improvements/${id}`, { applied_version: null });
  assert.equal(res.status, 400);
});

test('개선 항목: 메모 검사, 처음부터 다른 상태로 만들 수 없음', async () => {
  for (const body of [
    { target_type: 'command', method_note: '' },
    { target_type: 'command', method_note: '담당 a@b.io' },
    { target_type: 'other', method_note: 'x' },
    { target_type: 'command', method_note: 'x', status: 'applied', applied_version: 'v1' },
  ]) {
    const res = await send('post', '/api/casebook/improvements', body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('개선 항목 목록: 상태·출처 케이스로 거른다', async () => {
  const res = await send('get', `/api/casebook/improvements?status=proposed&source_case_id=${A.cbCase}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(i => i.id), [A.cbImprovement]);
  const none = await send('get', '/api/casebook/improvements?status=verified');
  assert.deepEqual(none.body.data, []);
});

test('버전: 생성(released_at 기본 오늘), 같은 대상·버전 중복은 409, 메모 검사', async () => {
  let res = await send('post', '/api/casebook/versions', { target_type: 'rubric', version: 'v1', change_note: '첫 버전' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.match(res.body.data.released_at, /^\d{4}-\d{2}-\d{2}$/);

  res = await send('post', '/api/casebook/versions', { target_type: 'command', version: 'v1' });
  assert.equal(res.status, 409);
  res = await send('post', '/api/casebook/versions', { target_type: 'command', version: 'v2', change_note: '+82 10 1234 5678' });
  assert.equal(res.status, 400);
  res = await send('patch', `/api/casebook/versions/${A.cbVersion}`, { target_type: 'rubric' });
  assert.equal(res.status, 409);
  res = await send('patch', `/api/casebook/versions/${A.cbVersion}`, { change_note: '설명 수정' });
  assert.equal(res.status, 200);
});

test('케이스 삭제: 내 케이스는 지워진다', async () => {
  const res = await send('delete', `/api/casebook/cases/${A.cbCase}`);
  assert.equal(res.status, 200);
  assert.equal(supabase.rows('cb_cases').some(r => r.id === A.cbCase), false);
});

test('전체 요약: 내 케이스만 세고 종류로 거른다', async () => {
  const other = '00000000-0000-4000-8000-00000000c0de';
  supabase.seed('cb_cases', [{ id: other, user_id: USERS.A.id, kind: 'real', package_code: 'pkg-a', stage: 'stage-1', started_month: '2026-11' }]);
  // 1000행 한도를 넘는 기록도 빠짐없이 센다
  supabase.seed('cb_events', Array.from({ length: 1001 }, (_, i) => ({ id: `e${i}`, case_id: other, user_id: USERS.A.id, step_code: 'step-2', minutes: 1 })));

  let res = await send('get', '/api/casebook/summary');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.case_count, 2);
  assert.deepEqual(res.body.data.months.map(m => m.month), ['2026-12', '2026-11']);
  assert.equal(res.body.data.steps.find(s => s.step_code === 'step-2').total_minutes, 1001);
  assert.equal(res.body.data.steps.find(s => s.step_code === 'step-1').total_minutes, 30);

  res = await send('get', '/api/casebook/summary?kind=real');
  assert.equal(res.body.data.case_count, 1);
  assert.deepEqual(res.body.data.steps.map(s => s.step_code), ['step-2']);

  res = await send('get', '/api/casebook/summary?kind=nope');
  assert.equal(res.status, 400);
});
