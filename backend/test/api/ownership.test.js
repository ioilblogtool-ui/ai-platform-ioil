// 소유권(IDOR) 검사: 사용자 A가 사용자 B의 데이터를 조회·수정·삭제할 수 없는지 확인한다.
// 모든 요청 뒤에 DB 전체가 그대로인지도 확인한다 (응답 코드가 맞아도 몰래 바뀌면 실패).
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { ROUTES, supabase, USERS, resetDb, auth, http, claudeCalls } = require('../helpers/testApp');
const { listEndpoints } = require('../helpers/endpoints');
const { IDS, seedUser, B_ID_SET } = require('../helpers/fixtures');

const B = IDS.B;

beforeEach(() => {
  resetDb();
  seedUser('A');
  seedUser('B');
});

async function send(method, path, body) {
  const req = http(method, path).set(auth(USERS.A));
  return body === undefined ? req : req.send(body);
}

// 응답 본문에 B의 ID나 user_id가 들어 있으면 그 값을 모은다
function findBValues(value, found = []) {
  if (Array.isArray(value)) value.forEach(v => findBValues(v, found));
  else if (value && typeof value === 'object') Object.values(value).forEach(v => findBValues(v, found));
  else if (typeof value === 'string' && (B_ID_SET.has(value) || value === USERS.B.id)) found.push(value);
  return found;
}

// ── 대조군: 자기 데이터는 정상 조회된다 (가짜 DB가 망가져 404가 나는 경우를 걸러냄) ──
test('대조군: A는 자기 데이터를 조회할 수 있다', async () => {
  const A = IDS.A;
  const checks = [
    ['get', `/api/contents/${A.item}`],
    ['get', `/api/documents/${A.document}`],
    ['get', `/api/jobs/${A.job}`],
    ['get', `/api/conversations/${A.conversation}/messages`],
    ['get', `/api/tasks?project_id=${A.project}`],
    ['get', `/api/git?content_item_id=${A.item}`],
    ['get', `/api/my-ai/reports/${A.report}`],
    ['get', `/api/my-ai/apartments/${A.aptWatch}`],
    ['get', '/api/my-ai/career'],
    ['get', `/api/my-ai/career/documents/${A.careerDoc}`],
    ['get', `/api/casebook/cases/${A.cbCase}`],
    ['get', '/api/home'],
  ];
  for (const [method, path] of checks) {
    const res = await send(method, path);
    assert.equal(res.status, 200, `${method.toUpperCase()} ${path} → ${res.status}`);
  }
});

test('대조군: A는 자기 나만의 AI 데이터를 수정할 수 있다', async () => {
  const A = IDS.A;
  const checks = [
    [`/api/my-ai/assets/${A.asset}`, { amount: 999 }, 'user_assets', 'amount', 999],
    [`/api/my-ai/goals/${A.goal}`, { name: '수정' }, 'user_asset_goals', 'name', '수정'],
    [`/api/my-ai/realestate/${A.realestate}`, { name: '수정' }, 'realestate_watchlist', 'name', '수정'],
    [`/api/my-ai/snapshots/${A.snapshot}`, { cash: 999 }, 'user_asset_snapshots', 'cash', 999],
    [`/api/my-ai/budget/fixed/${A.budgetFixed}`, { amount: 999 }, 'budget_fixed_items', 'amount', 999],
  ];
  for (const [path, body, table, column, expected] of checks) {
    const res = await send('put', path, body);
    assert.equal(res.status, 200, `PUT ${path} → ${res.status}: ${JSON.stringify(res.body)}`);
    const id = path.split('/').pop();
    assert.equal(supabase.rows(table).find(r => r.id === id)[column], expected, `${table}.${column} 미반영`);
  }
});

// ── B의 리소스에 대한 요청: 404 ──
const NOT_FOUND_CASES = [
  // 콘텐츠
  ['get',    `/api/contents/${B.item}`],
  ['patch',  `/api/contents/${B.item}`, { title: '탈취' }],
  ['post',   `/api/contents/${B.item}/transition`, { status: 'planned' }],
  ['delete', `/api/contents/${B.item}`],
  // 문서
  ['get',    `/api/documents/${B.document}`],
  ['patch',  `/api/documents/${B.document}`, { content: '탈취' }],
  ['post',   `/api/documents/${B.document}/approve`],
  ['delete', `/api/documents/${B.document}`],
  ['post',   '/api/documents', { content_item_id: B.item, doc_type: 'plan', content: '끼워넣기' }],
  // 아이디어
  ['post',   `/api/ideas/${B.idea}/select`],
  // 생성 작업
  ['get',    `/api/jobs/${B.job}`],
  ['post',   `/api/jobs/${B.job}/skip`],
  ['post',   `/api/jobs/${B.job}/retry`],
  // Git
  ['get',    `/api/git?content_item_id=${B.item}`],
  ['post',   '/api/git', { content_item_id: B.item, branch_name: 'x' }],
  ['patch',  `/api/git/${B.git}`, { branch_name: '탈취' }],
  // 배포
  ['post',   '/api/deployments', { content_item_id: B.item, platform: 'vercel' }],
  ['patch',  `/api/deployments/${B.deployment}`, { status: 'success' }],
  ['post',   `/api/deployments/${B.deployment}/mark-success`],
  // 프롬프트·템플릿
  ['patch',  `/api/prompts/${B.prompt}`, { title: '탈취' }],
  ['delete', `/api/prompts/${B.prompt}`],
  ['patch',  `/api/templates/${B.template}`, { name: '탈취' }],
  ['delete', `/api/templates/${B.template}`],
  // 채팅·대화·태스크
  ['get',    `/api/conversations/${B.conversation}/messages`],
  ['post',   '/api/chat', { conversation_id: B.conversation, message: '안녕' }],
  ['post',   '/api/chat', { project_id: B.project, message: '안녕' }],
  ['post',   '/api/chat/stream', { conversation_id: B.conversation, message: '안녕' }],
  ['get',    `/api/tasks?project_id=${B.project}`],
  ['post',   '/api/tasks', { project_id: B.project, title: '끼워넣기' }],
  ['patch',  `/api/tasks/${B.task}`, { title: '탈취' }],
  ['delete', `/api/tasks/${B.task}`],
  // AI 생성 (Claude 호출 전에 막혀야 함)
  ['post',   '/api/generate/ideas', { content_item_id: B.item }],
  ['post',   '/api/generate/plan', { content_item_id: B.item }],
  ['post',   '/api/generate/design', { content_item_id: B.item }],
  ['post',   '/api/generate/dev-request', { content_item_id: B.item }],
  // 나만의 AI: 수정·단건 조회 (.maybeSingle()로 0행 → 404)
  ['put',    `/api/my-ai/assets/${B.asset}`, { amount: 999 }],
  ['put',    `/api/my-ai/goals/${B.goal}`, { name: '탈취' }],
  ['put',    `/api/my-ai/realestate/${B.realestate}`, { name: '탈취' }],
  ['put',    `/api/my-ai/snapshots/${B.snapshot}`, { cash: 999 }],
  ['put',    `/api/my-ai/budget/fixed/${B.budgetFixed}`, { amount: 999 }],
  ['get',    `/api/my-ai/reports/${B.report}`],
  ['patch',  `/api/my-ai/recruit/jobs/${B.recruitJob}`, { mark: 'hidden' }],
  ['patch',  `/api/my-ai/content/brands/${B.studioBrand}`, { name: '탈취' }],
  ['delete', `/api/my-ai/content/brands/${B.studioBrand}`],
  ['post',   `/api/my-ai/content/brands/${B.studioBrand}/collect`],
  ['post',   '/api/my-ai/content/topics', { brand_id: B.studioBrand, title: '남의 브랜드에 넣기' }],
  ['patch',  `/api/my-ai/content/topics/${B.studioTopic}`, { status: 'dropped' }],
  ['delete', `/api/my-ai/content/topics/${B.studioTopic}`],
  ['get',    `/api/my-ai/apartments/${B.aptWatch}`],
  ['patch',  `/api/my-ai/apartments/${B.aptWatch}`, { note: '탈취' }],
  ['delete', `/api/my-ai/apartments/${B.aptWatch}`],
  // 커리어: 남의 이력을 고치거나, 남의 회사에 내 프로젝트를 붙일 수 없다
  ['patch',  `/api/my-ai/career/employments/${B.careerEmployment}`, { company: '탈취' }],
  ['delete', `/api/my-ai/career/employments/${B.careerEmployment}`],
  ['patch',  `/api/my-ai/career/projects/${B.careerProject}`, { name: '탈취' }],
  ['delete', `/api/my-ai/career/projects/${B.careerProject}`],
  ['patch',  `/api/my-ai/career/credentials/${B.careerCredential}`, { name: '탈취' }],
  ['delete', `/api/my-ai/career/credentials/${B.careerCredential}`],
  ['patch',  `/api/my-ai/career/goals/${B.careerGoal}`, { title: '탈취' }],
  ['delete', `/api/my-ai/career/goals/${B.careerGoal}`],
  ['get',    `/api/my-ai/career/documents/${B.careerDoc}`],
  ['patch',  `/api/my-ai/career/documents/${B.careerDoc}`, { title: '탈취' }],
  ['delete', `/api/my-ai/career/documents/${B.careerDoc}`],
  ['post',   `/api/my-ai/career/logs/${B.careerLog}/apply`, { section: 'decisions', index: 0, project_id: IDS.A.careerProject }],
  ['post',   '/api/my-ai/career/projects', { employment_id: B.careerEmployment, name: '끼워 넣기', start_month: '2020-01' }],
  ['patch',  `/api/my-ai/career/projects/${IDS.A.careerProject}`, { employment_id: B.careerEmployment }],
  ['patch',  `/api/my-ai/career/logs/${B.careerLog}`, { type: '업무', title: '탈취', recorded_at: '2026-01-01' }],
  ['patch',  `/api/my-ai/career/logs/${IDS.A.careerLog}`, { type: '업무', title: '끼워 넣기', recorded_at: '2026-01-01', project_id: B.careerProject }],
  ['post',   '/api/my-ai/career/logs', { type: '업무', title: '끼워 넣기', recorded_at: '2026-01-01', project_id: B.careerProject }],
  ['post',   `/api/my-ai/career/logs/${B.careerLog}/apply`, { section: 'outcomes', text: '끼워 넣기', project_id: IDS.A.careerProject }],
  ['post',   `/api/my-ai/career/logs/${IDS.A.careerLog}/apply`, { section: 'outcomes', text: '끼워 넣기', project_id: B.careerProject }],
  ['post',   '/api/my-ai/career/import', { employments: [{ id: B.careerEmployment, projects: [{ name: '끼워 넣기', start_month: '2020-01' }] }] }],
  // AA: 내 설계에 남의 경력을 이을 수 없다
  ['patch',  `/api/aa/projects/${IDS.A.aaProject}`, { careerProjectId: B.careerProject }],
  // AA 요구사항 자료: router.param의 소유권 확인을 거친다 (Claude 호출 전에 막혀야 함)
  ['get',    `/api/aa/intakes/${B.aaIntake}`],
  ['get',    `/api/aa/intakes/${B.aaIntake}/file`],
  ['post',   `/api/aa/intakes/${B.aaIntake}/extract`],
  ['post',   `/api/aa/intakes/${B.aaIntake}/analyze`, { transferConfirmed: true }],
  ['post',   `/api/aa/intakes/${B.aaIntake}/retry`],
  ['post',   `/api/aa/intakes/${B.aaIntake}/register`, { name: '탈취', requirements: [] }],
  ['delete', `/api/aa/intakes/${B.aaIntake}/source`],
  ['delete', `/api/aa/intakes/${B.aaIntake}`],
  ['delete', `/api/aa/tech/lifecycles/${B.aaLifecycle}`],
  // Casebook: 케이스 하위 경로는 loadCase, 개선·버전은 user_id 조건으로 막는다
  ['get',    `/api/casebook/cases/${B.cbCase}`],
  ['patch',  `/api/casebook/cases/${B.cbCase}`, { stage: 'stage-2' }],
  ['delete', `/api/casebook/cases/${B.cbCase}`],
  ['post',   `/api/casebook/cases/${B.cbCase}/events`, { step_code: 'step-1' }],
  ['patch',  `/api/casebook/cases/${B.cbCase}/events/${B.cbEvent}`, { minutes: 1 }],
  ['delete', `/api/casebook/cases/${B.cbCase}/events/${B.cbEvent}`],
  ['put',    `/api/casebook/cases/${B.cbCase}/retro`, { went_well: '탈취' }],
  // 내 케이스 경로에 B의 이벤트 ID를 넣어도 404
  ['patch',  `/api/casebook/cases/${IDS.A.cbCase}/events/${B.cbEvent}`, { minutes: 1 }],
  ['delete', `/api/casebook/cases/${IDS.A.cbCase}/events/${B.cbEvent}`],
  ['patch',  `/api/casebook/improvements/${B.cbImprovement}`, { method_note: '탈취' }],
  ['delete', `/api/casebook/improvements/${B.cbImprovement}`],
  // 내 개선 항목·새 항목의 출처로 B의 케이스를 연결할 수 없다
  ['post',   '/api/casebook/improvements', { source_case_id: B.cbCase, target_type: 'command', method_note: '끼워넣기' }],
  ['patch',  `/api/casebook/improvements/${IDS.A.cbImprovement}`, { source_case_id: B.cbCase }],
  ['patch',  `/api/casebook/versions/${B.cbVersion}`, { change_note: '탈취' }],
  ['delete', `/api/casebook/versions/${B.cbVersion}`],
];

for (const [method, path, body] of NOT_FOUND_CASES) {
  test(`A → B 리소스 ${method.toUpperCase()} ${path} 는 404, DB 변화 없음`, async () => {
    const before = supabase.snapshot();
    const res = await send(method, path, body);
    assert.equal(res.status, 404, `응답 ${res.status}: ${JSON.stringify(res.body)}`);
    assert.deepEqual(findBValues(res.body), []);
    assert.deepEqual(supabase.snapshot(), before);
    assert.equal(claudeCalls.length, 0, 'Claude가 호출됨');
  });
}

// ── AA Workbench: B의 프로젝트 아래 모든 경로는 404 (router.param의 loadProject가 먼저 막는다) ──
// 하위 라우터까지 자동으로 모으므로 새 AA 엔드포인트도 검사에 들어간다. 첫 매개변수 = 프로젝트 ID, 나머지는 임의 ID
const OTHER_ID = '44444444-4444-4444-8444-444444444444';
const AA_PROJECT_CASES = listEndpoints(ROUTES)
  .filter(([, path]) => path.startsWith('/api/aa/projects/:'))
  .map(([method, path]) => {
    let first = true;
    return [method, path.replace(/:\w+/g, () => (first ? ((first = false), B.aaProject) : OTHER_ID))];
  });

test('AA: B 프로젝트 하위 경로를 충분히 찾았다', () => {
  assert.ok(AA_PROJECT_CASES.length >= 25, `${AA_PROJECT_CASES.length}개만 찾음`);
});

test('AA: A → B 프로젝트의 모든 하위 경로는 404 NOT_FOUND, DB 변화 없음', async () => {
  const failures = [];
  for (const [method, path] of AA_PROJECT_CASES) {
    const before = supabase.snapshot();
    const res = await send(method, path, {});
    if (res.status !== 404 || res.body.code !== 'NOT_FOUND') failures.push(`${method.toUpperCase()} ${path} → ${res.status} ${res.body.code}`);
    else if (findBValues(res.body).length) failures.push(`${method.toUpperCase()} ${path} → 응답에 B 값`);
    else if (JSON.stringify(supabase.snapshot()) !== JSON.stringify(before)) failures.push(`${method.toUpperCase()} ${path} → DB 변경`);
  }
  assert.deepEqual(failures, []);
});

test('AA 대조군: A는 자기 프로젝트를 조회할 수 있다', async () => {
  const res = await send('get', `/api/aa/projects/${IDS.A.aaProject}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

// ── 삭제는 200을 돌려주지만 B의 데이터는 지워지지 않아야 한다 (user_id 조건으로 0행 삭제) ──
const DELETE_NOOP_CASES = [
  `/api/conversations/${B.conversation}`,
  `/api/my-ai/assets/${B.asset}`,
  `/api/my-ai/goals/${B.goal}`,
  `/api/my-ai/realestate/${B.realestate}`,
  `/api/my-ai/snapshots/${B.snapshot}`,
  `/api/my-ai/keywords/${B.keyword}`,
  `/api/my-ai/parenting/${B.parenting}`,
  `/api/my-ai/records/${B.record}`,
  `/api/my-ai/budget/${B.budget}`,
  `/api/my-ai/budget/fixed/${B.budgetFixed}`,
];

for (const path of DELETE_NOOP_CASES) {
  test(`A → B 리소스 DELETE ${path} 는 B의 데이터를 지우지 않는다`, async () => {
    const before = supabase.snapshot();
    await send('delete', path);
    assert.deepEqual(supabase.snapshot(), before);
  });
}

// ── 합계만 돌려주는 API는 ID로 걸러낼 수 없으므로 숫자로 확인한다 ──
test('AI 사용량 합계에 B의 호출이 들어가지 않는다', async () => {
  supabase.seed('ai_usage', [{ user_id: USERS.B.id, feature: 'my_ai_report', model: 'claude-opus-5-5', input_tokens: 5, output_tokens: 5, created_at: new Date().toISOString() }]);
  const { months } = (await send('get', '/api/ai-usage')).body.data;
  assert.equal(months.length, 1);
  assert.equal(months[0].calls, 1);
  assert.equal(months[0].input_tokens, 1000);
  assert.deepEqual(months[0].features.map(f => f.feature), ['chat']);
});

// ── 목록 조회에 B의 데이터가 섞이지 않는다 ──
const LIST_PATHS = [
  '/api/my-ai/career',
  '/api/my-ai/career/documents',
  '/api/my-ai/career/documents/jobs',
  '/api/my-ai/apartments',
  '/api/my-ai/recruit',
  '/api/my-ai/content',
  '/api/my-ai/recruit/status',
  '/api/my-ai/recruit/settings',
  '/api/contents',
  '/api/contents/stats',
  '/api/documents',
  `/api/documents?content_item_id=${B.item}`,
  '/api/ideas',
  `/api/ideas?content_item_id=${B.item}`,
  '/api/jobs',
  `/api/jobs?content_item_id=${B.item}`,
  '/api/deployments',
  `/api/deployments?content_item_id=${B.item}`,
  '/api/activity',
  `/api/activity?content_item_id=${B.item}`,
  '/api/prompts',
  '/api/templates',
  '/api/conversations',
  `/api/conversations?project_id=${B.project}`,
  '/api/conversations/projects/list',
  '/api/conversations/stats',
  '/api/conversations/search?q=' + encodeURIComponent('소유'),
  '/api/my-ai/modules',
  '/api/my-ai/assets',
  '/api/my-ai/budget?year=2026&month=1',
  '/api/my-ai/budget/fixed',
  '/api/my-ai/budget/goal?year=2026',
  '/api/my-ai/budget/overview?year=2026&month=1',
  '/api/my-ai/budget/yearly?year=2026',
  '/api/my-ai/goals',
  '/api/my-ai/realestate',
  '/api/my-ai/keywords',
  '/api/my-ai/parenting',
  '/api/my-ai/records?module_key=health',
  '/api/my-ai/reports',
  '/api/my-ai/snapshots',
  '/api/aa/intakes',
  '/api/aa/tech',
  '/api/casebook/settings',
  '/api/casebook/cases',
  '/api/casebook/cases?package_code=pkg-a',
  '/api/casebook/improvements',
  `/api/casebook/improvements?source_case_id=${B.cbCase}`,
  '/api/casebook/versions',
  '/api/ai-usage',
];

test('목록 조회 응답에 B의 데이터가 없다', async () => {
  const leaks = [];
  for (const path of LIST_PATHS) {
    const res = await send('get', path);
    if (res.status !== 200) { leaks.push(`${path} → ${res.status}`); continue; }
    const found = findBValues(res.body);
    if (found.length) leaks.push(`${path} → B 데이터 ${found.join(', ')}`);
  }
  assert.deepEqual(leaks, []);
});

test('기술 현황에는 내 설계와 내 확인 기록만 모인다', async () => {
  const { data } = (await send('get', '/api/aa/tech')).body;
  assert.deepEqual(data.rows.map(r => [r.id, r.lifecycle.note, r.uses.map(u => u.projectId)]), [['tomcat@9.0', 'A 소유', [IDS.A.aaProject]]]);
});

test('대조군: 목록 조회에 A 자신의 데이터는 나온다', async () => {
  const res = await send('get', '/api/contents');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(r => r.id), [IDS.A.item]);
});
