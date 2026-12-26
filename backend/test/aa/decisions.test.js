// 결정 기록(ADR): 입력 규칙, 상태 변경, 설계 연결, README
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { parseDecision, LIMITS } = require('../../lib/aa/decision-rules');
const { buildReadme, normalizeSections } = require('../../lib/aa/readme-export');
const { diffModels } = require('../../lib/aa/graph-diff');
const { dbSkipReason, getTokens, deleteProjects, api, aaDb, createProject, sampleModel } = require('../helpers/aa-api');

const API_ID = 'cmp_api00001';
const option = (over = {}) => ({ viewId: 'view_dep_vm', name: 'VM 2대', chosen: true, effort: 'low', cost: '월 100만 원', pros: '익숙하다\n빠르다', cons: '수동 확장', facts: [{ label: '대수', value: '2대' }], ...over });

describe('결정 기록 규칙', () => {
  it('정해진 칸만 남기고, 없는 값은 비운다', () => {
    const { row } = parseDecision({ title: ' 배치 ', options: [{ name: '현행 유지', evil: 1 }], status: 'accepted', code: 'X' }, true);
    assert.deepEqual(row, { title: '배치', options: [{ name: '현행 유지', viewId: null, chosen: false, effort: null, cost: '', pros: '', cons: '', facts: [] }] });
  });
  it('잘못된 값은 어느 칸인지 알려 준다', () => {
    const field = (body, creating = true) => parseDecision(body, creating).error?.field;
    assert.equal(field({}), 'title');
    assert.equal(field({ title: 'a'.repeat(LIMITS.title + 1) }), 'title');
    assert.equal(field({ title: 'a', context: 'a'.repeat(LIMITS.text + 1) }), 'context');
    assert.equal(field({ title: 'a', options: Array(4).fill(option()) }), 'options');
    assert.equal(field({ title: 'a', options: [option(), option()] }), 'options');
    assert.equal(field({ title: 'a', options: [option({ effort: 'huge' })] }), 'options[0].effort');
    assert.equal(field({ title: 'a', options: [option({ viewId: '../x' })] }), 'options[0].viewId');
    assert.equal(field({ title: 'a', options: [option({ facts: [{ label: '', value: 'x' }] })] }), 'options[0].facts');
    assert.equal(field({ title: 'a', supersedesId: 'x' }), 'supersedesId');
    assert.equal(field({}, false), 'body');
  });
  it('한도까지 채워도 본문 100KB 안에 든다', () => {
    const long = (n) => '가'.repeat(n);
    const body = { title: long(LIMITS.title), context: long(LIMITS.text), decision: long(LIMITS.text), consequences: long(LIMITS.text),
      options: [0, 1, 2].map((i) => option({ chosen: !i, name: long(LIMITS.name), cost: long(LIMITS.cost), pros: long(LIMITS.note), cons: long(LIMITS.note),
        facts: Array(LIMITS.facts).fill({ label: long(LIMITS.factLabel), value: long(LIMITS.factValue) }) })) };
    assert.ok(parseDecision(body, true).row);
    assert.ok(Buffer.byteLength(JSON.stringify(body)) < 100 * 1024, String(Buffer.byteLength(JSON.stringify(body))));
  });
});

describe('결정 기록과 README·버전 비교', () => {
  const id = '11111111-1111-4111-8111-111111111111', old = '22222222-2222-4222-8222-222222222222';
  const base = { context: '', options: [], decision: '', consequences: '', supersedesId: null, decidedAt: null };
  const decisions = [
    { ...base, id, code: 'ADR-002', title: 'EKS로 옮긴다', status: 'accepted', supersedesId: old, decidedAt: '2026-12-27T01:00:00Z', context: '# 배경 제목\n트래픽 증가', decision: 'EKS', consequences: '교육 필요',
      options: [option({ name: 'VM | 유지', chosen: false }), option({ name: 'EKS', facts: [{ label: '대수', value: '3대' }] })] },
    { ...base, id: old, code: 'ADR-001', title: 'VM 유지', status: 'superseded', context: '숨김', decision: 'VM' },
  ];
  const model = sampleModel();
  model.components[API_ID].decisionIds = [id];

  it('켰을 때만 나오고, 채택은 전문, 대체된 것은 한 줄이다', () => {
    assert.ok(!('decisions' in normalizeSections({})));
    const make = (sections, basis) => buildReadme({ project: { name: 'p', readmeMd: '' }, model, revision: 1, basis, decisions, sections }).body;
    assert.ok(!make({}).includes('ADR-002'));
    const body = make({ decisions: true });
    for (const text of ['## 설계 결정 (ADR)', '### ADR-002 EKS로 옮긴다', '- 상태: 채택 (2026-12-27)', '- 대체한 결정: ADR-001', '- 관련 컴포넌트: Reports API',
      '| 항목 | VM \\| 유지 | EKS (선택) |', '| 대수 | 2대 | 3대 |', '| 전환 난이도 | 낮음 | 낮음 |', '익숙하다 / 빠르다', '- 상태: 대체됨 (ADR-002)', '###### 배경 제목']) assert.ok(body.includes(text), text);
    assert.ok(!body.includes('숨김'));
    assert.ok(!body.includes('내보낸 시점의 내용'));
    assert.ok(make({ decisions: true }, { source: 'version', label: 'v1.0', publishedAt: '2026-12-27' }).includes('내보낸 시점의 내용'));
  });
  it('버전 비교에 연결 변경이 코드로 나온다', () => {
    const { changes } = diffModels({ model: sampleModel(), snapshot: {} }, { model, snapshot: {} }, { decisionCodes: new Map([[id, 'ADR-002']]) });
    assert.deepEqual(changes, [{ kind: 'component.decisions', componentId: API_ID, name: 'Reports API', added: ['ADR-002'], removed: [], viewIds: ['view_logical'] }]);
  });
});

describe('결정 기록 API', { skip: dbSkipReason }, () => {
  const created = [];
  let A, B, P, project, browser;
  const post = (body, token = A) => api(token).post(`${P}/decisions`, body);
  const patch = (d, body) => api(A).patch(`${P}/decisions/${d.id}`, { updatedAt: d.updatedAt, ...body });
  const status = (d, from, to) => api(A).post(`${P}/decisions/${d.id}/status`, { status: to, fromStatus: from });
  const read = async (d) => (await api(A).get(`${P}/decisions/${d.id}`)).body.data;
  const make = async (over = {}) => { const r = await post({ title: '결정', decision: '이유', ...over }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data; };

  before(async () => {
    const tokens = await getTokens();
    ({ A, B } = tokens);
    browser = tokens.clients.A;
    project = await createProject(A, created, 'decisions');
    P = `/api/aa/projects/${project.id}`;
  });
  after(async () => { await deleteProjects(created); });

  it('만들고 고치고 개수를 센다. 오래된 화면의 저장은 막는다', async () => {
    const d = await make({ options: [option()], basisRevision: 1 });
    assert.match(d.code, /^ADR-\d{3}$/);
    assert.equal(d.status, 'proposed');
    assert.equal(d.options[0].facts[0].value, '2대');
    const saved = await patch(d, { title: '고친 결정' });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.data.context, d.context);
    const stale = await patch(d, { title: '늦은 저장' });
    assert.deepEqual([stale.status, stale.body.code], [409, 'DECISION_CHANGED']);
    assert.equal((await api(A).get(P)).body.data.counts.decisions, 1);
    assert.equal((await api(A).get(`${P}/decisions`)).body.total, 1);
    const secret = await post({ title: '비밀', context: `sk-${'a'.repeat(24)}` });
    assert.equal(secret.body.code, 'SENSITIVE_DATA_DETECTED');
  });

  it('채택하면 이전 결정이 대체되고, 취소하면 되돌아온다', async () => {
    const first = await make({ title: '처음' });
    assert.equal((await status(first, 'proposed', 'accepted')).body.data.status, 'accepted');
    assert.ok((await read(first)).decidedAt);
    const a = await make({ supersedesId: first.id }), b = await make({ supersedesId: first.id });
    assert.equal((await status(a, 'proposed', 'accepted')).status, 200);
    assert.equal((await read(first)).status, 'superseded');
    // 이미 대체된 결정을 또 대체할 수 없다
    assert.equal((await status(b, 'proposed', 'accepted')).body.code, 'SUPERSEDE_BLOCKED');
    assert.equal((await read(b)).status, 'proposed');
    assert.equal((await patch(b, { title: '제목만 고치기', supersedesId: first.id })).status, 200);
    assert.equal((await status(first, 'superseded', 'accepted')).body.code, 'INVALID_TRANSITION');
    assert.equal((await status(a, 'proposed', 'accepted')).body.code, 'STATUS_CHANGED');
    // 채택한 결정은 고치거나 지울 수 없다
    assert.equal((await patch(await read(a), { title: 'x' })).body.code, 'DECISION_LOCKED');
    assert.equal((await api(A).del(`${P}/decisions/${a.id}`)).body.code, 'DECISION_LOCKED');
    assert.equal((await status(a, 'accepted', 'proposed')).body.data.decidedAt, null);
    assert.equal((await read(first)).status, 'accepted');
  });

  it('결정 내용 없이 채택하거나, 채택되지 않은 결정을 대체할 수 없다', async () => {
    const empty = await make({ decision: ' ' });
    assert.equal((await status(empty, 'proposed', 'accepted')).status, 400);
    assert.equal((await post({ title: 'x', supersedesId: empty.id })).status, 400);
    assert.equal((await patch(empty, { supersedesId: empty.id })).status, 400);
    assert.equal((await post({ title: 'x' }, B)).status, 404);
  });

  it('연결된 결정은 지울 수 없고, 없는 결정의 연결은 저장할 때 빠진다', async () => {
    const d = await make();
    const ghost = '33333333-3333-4333-8333-333333333333';
    const save = async (ids) => {
      const { revision } = (await api(A).get(`${P}/architecture`)).body.data;
      const model = sampleModel();
      model.components[API_ID].decisionIds = ids;
      const r = await api(A).put(`${P}/architecture/draft`, { baseRevision: revision, model });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body;
    };
    const saved = await save([d.id, ghost]);
    assert.ok(JSON.stringify(saved).includes(`components.${API_ID}.decisionIds`));
    assert.deepEqual((await api(A).get(`${P}/architecture`)).body.data.model.components[API_ID].decisionIds, [d.id]);
    const used = await api(A).del(`${P}/decisions/${d.id}`);
    assert.deepEqual([used.status, used.body.code, used.body.details.components], [409, 'IN_USE', [{ id: API_ID, name: 'Reports API' }]]);
    const readme = await api(A).post(`${P}/export`, { format: 'readme-md', source: { type: 'draft' }, sections: { decisions: true } });
    assert.equal(readme.status, 200, JSON.stringify(readme.body));
    assert.ok(JSON.stringify(readme.body).includes(d.code));
    await save([]);
    assert.equal((await api(A).del(`${P}/decisions/${d.id}`)).status, 204);
  });

  it('DB: 브라우저에서 읽거나 상태 함수를 부를 수 없고, 다른 프로젝트의 결정을 대체하지 못한다', async () => {
    assert.ok((await browser.from('aa_decisions').select('*').limit(1)).error);
    assert.ok((await browser.rpc('aa_set_decision_status', { p_project: project.id, p_user: project.id, p_decision: project.id, p_from: 'proposed', p_to: 'accepted' })).error);
    const d = await make();
    const other = await createProject(A, created, 'decisions-other');
    const { data: owner } = await aaDb().from('aa_projects').select('user_id').eq('id', other.id).single();
    const { error } = await aaDb().from('aa_decisions').insert({ project_id: other.id, user_id: owner.user_id, code: 'ADR-900', title: 'x', supersedes_id: d.id });
    assert.equal(error?.code, '23503');
  });
});
