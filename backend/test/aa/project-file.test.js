// 프로젝트 파일(내보내기·가져오기), 단계·근거 칸, 커리어 연결
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { validateModel } = require('../../lib/aa/architecture-validator');
const { canonModel } = require('../../lib/aa/model-canon');
const { diffModels } = require('../../lib/aa/graph-diff');
const { buildReadme } = require('../../lib/aa/readme-export');
const { buildContext } = require('../../lib/aa/detail-assist');
const { LIMITS, buildProjectFile, readProjectFile, summarize } = require('../../lib/aa/project-file');
const { createSeededProject, SampleSeedError } = require('../../lib/aa/sample-project');
const { dbSkipReason, getTokens, deleteProjects, api, aaDb, sampleModel, USER_A, USER_B, TEST_PREFIX } = require('../helpers/aa-api');

const API = 'cmp_api00001', FLOW = 'flw_abcdefghij';
const ids = { fr: randomUUID(), nfr: randomUUID(), old: randomUUID(), now: randomUUID() };
/** 요구사항·결정이 여러 자리에 이어진 설계 */
function design(link = ids) {
  const m = sampleModel();
  Object.assign(m.components[API], { requirementIds: [link.fr, link.nfr], decisionIds: [link.now], basis: 'guess' });
  Object.assign(m.relations.rel_b, { requirementIds: [link.nfr], basis: 'check' });
  m.flows[FLOW] = { id: FLOW, name: '조회', mermaid: 'sequenceDiagram\n  A->>B: 조회', participantIds: ['cmp_client01', API], outcomes: [{ id: 'out_abc123', kind: 'success', label: '성공' }], requirementIds: [link.fr] };
  m.views.push({ id: 'view_dep_old', kind: 'deployment', name: '당시', variant: '당시 VM', stage: 'asis', nodes: [], edges: [] });
  return m;
}
const rows = () => ({
  project: { name: '가상 주문 시스템', description: null, readme_md: '# 개요' }, model: design(),
  requirements: [
    { id: ids.nfr, code: 'NFR-007', kind: 'nfr', category: 'performance', title: '응답', description: null, target: 'p95 1초', metric: null, priority: 'must', status: 'active', measurement: { flowId: FLOW }, sort_order: 1 },
    { id: ids.fr, code: 'FR-002', kind: 'fr', category: null, title: '조회', description: '설명', target: null, metric: null, priority: 'should', status: 'deprecated', measurement: {}, sort_order: 0 },
  ],
  decisions: [
    { id: ids.now, code: 'ADR-003', title: '두 대로', status: 'accepted', context: '배경', options: [{ name: '두 대', viewId: 'view_dep_old', chosen: true, effort: null, cost: '', pros: '', cons: '', facts: [] }], decision: '두 대', consequences: '', supersedes_id: ids.old, decided_at: '2026-01-02T00:00:00.000Z' },
    { id: ids.old, code: 'ADR-001', title: '한 대로', status: 'superseded', context: '', options: [], decision: '한 대', consequences: '', supersedes_id: null, decided_at: '2025-01-02T00:00:00.000Z' },
  ],
});
const file = (change = () => {}) => { const f = JSON.parse(JSON.stringify(buildProjectFile(rows()))); change(f); return f; };
const errorPaths = (f) => readProjectFile(f).errors.map((e) => e.path);

describe('프로젝트 파일', () => {
  it('ID 대신 코드로 잇고, 내부 ID가 남지 않는다', () => {
    const f = file();
    assert.deepEqual(f.requirements.map((r) => r.code), ['FR-002', 'NFR-007']);
    assert.deepEqual(f.model.components[API].requirementIds, ['FR-002', 'NFR-007']);
    assert.deepEqual([f.model.components[API].decisionIds, f.decisions[1].supersedes], [['ADR-003'], 'ADR-001']);
    for (const id of Object.values(ids)) assert.ok(!JSON.stringify(f).includes(id));
  });
  it('가져온 행을 다시 내보내면 같은 파일이 된다. ID는 모두 새것이다', () => {
    const read = readProjectFile(file());
    assert.equal(read.errors, undefined, JSON.stringify(read.errors));
    assert.deepEqual(read.counters, { FR: 2, NFR: 7, ADR: 3 });
    assert.ok(![...read.requirements, ...read.decisions].some((r) => Object.values(ids).includes(r.id)));
    assert.deepEqual(buildProjectFile({ ...read, project: { ...read.project, readme_md: read.project.readmeMd } }), file());
    assert.deepEqual(summarize(read).counts, { components: 3, relations: 2, views: 2, flows: 1, requirements: 2, decisions: 2 });
  });
  it('요구사항과 결정이 없는 파일도 읽는다', () => {
    const read = readProjectFile(file((f) => { f.model = sampleModel(); delete f.requirements; delete f.decisions; }));
    assert.deepEqual([read.errors, read.requirements, read.decisions, read.counters], [undefined, [], [], {}]);
  });
  it('다른 파일과 잘못된 값은 어디인지 알려 준다', () => {
    for (const bad of [undefined, null, [], 'x', {}, { format: 'other' }]) assert.deepEqual(errorPaths(bad), ['format']);
    const cases = {
      version: (f) => { f.version = 2; }, project: (f) => { f.project = null; }, model: (f) => { f.model = []; },
      'project.name': (f) => { f.project.name = ' '; }, 'project.readmeMd': (f) => { f.project.readmeMd = 'x'.repeat(LIMITS.readmeBytes + 1); },
      requirements: (f) => { f.requirements = Array(LIMITS.requirements + 1).fill({}); f.model = sampleModel(); },
      'requirements[0].title': (f) => { f.requirements[0].title = ''; }, 'requirements[0].code': (f) => { f.requirements[0].code = 'NFR-002'; },
      'requirements[1].measurement.flowId': (f) => { f.model.flows = {}; },
      'decisions[1].status': (f) => { f.decisions[1].status = 'done'; }, 'decisions[1]': (f) => { f.decisions[1].decidedAt = 'x'; },
      'decisions[1].supersedes': (f) => { f.decisions[1].supersedes = 'ADR-009'; },
      [`model.components.${API}.requirementIds`]: (f) => { f.model.components[API].requirementIds = ['FR-404']; },
      [`model.components.${API}.decisionIds`]: (f) => { f.model.components[API].decisionIds = ['ADR-404']; },
      'model.views[1].stage': (f) => { f.model.views[1].stage = 'later'; },
    };
    for (const [path, change] of Object.entries(cases)) assert.ok(errorPaths(file(change)).includes(path), `${path}: ${errorPaths(file(change))}`);
  });
  it('코드가 겹치면 거절하고, 모양이 깨진 설계에도 예외를 내지 않는다', () => {
    assert.ok(errorPaths(file((f) => { f.requirements.push({ ...f.requirements[0] }); })).includes('requirements[2].code'));
    for (const model of [{}, { components: null, views: 1 }, { components: { a: null }, relations: [], views: [null] }, { components: { a: { decisionIds: 'x', requirementIds: [1] } } }]) {
      assert.ok(readProjectFile(file((f) => { f.model = model; })).errors.length);
    }
  });
  it('키·토큰은 막고, IP·이메일은 알리기만 한다', () => {
    const key = `AKIA${'A'.repeat(16)}`;
    assert.ok(errorPaths(file((f) => { f.project.readmeMd = key; })).includes('project.readmeMd'));
    assert.ok(errorPaths(file((f) => { f.decisions[0].context = key; })).includes('decisions[0].context'));
    const read = readProjectFile(file((f) => { f.project.readmeMd = '10.0.0.7'; }));
    assert.deepEqual(read.sensitive.map((w) => [w.rule, w.path]), [['ip_address', 'project.readmeMd']]);
  });
});

describe('배치안 단계와 근거', () => {
  const codes = (change) => { const m = design(); change(m); return validateModel(m).errors.map((e) => [e.rule, e.path]); };
  it('정해진 값만 받고, 단계는 배치안에만 둔다 (V21)', () => {
    assert.deepEqual(codes(() => {}), []);
    assert.deepEqual(codes((m) => { m.components[API].basis = '사실'; }), [['V21', `components.${API}.basis`]]);
    assert.deepEqual(codes((m) => { m.relations.rel_a.basis = null; }), [['V21', 'relations.rel_a.basis']]);
    assert.deepEqual(codes((m) => { m.views[0].stage = 'asis'; }), [['V21', 'views[0].stage']]);
    assert.deepEqual(codes((m) => { m.views[1].stage = 'constructor'; }), [['V21', 'views[1].stage']]);
  });
  it('적지 않으면 정규 모양이 그대로이고, 바꾸면 버전 비교에 나온다', () => {
    assert.ok(!JSON.stringify(canonModel(sampleModel())).match(/"(stage|basis)"/));
    const before = design(), after = design();
    after.views[1].stage = 'proposal';
    after.components[API].basis = 'fact';
    const { changes } = diffModels({ model: before }, { model: after });
    assert.deepEqual(changes.find((c) => c.kind === 'view.stage'), { kind: 'view.stage', viewId: 'view_dep_old', before: 'asis', after: 'proposal' });
    assert.ok(JSON.stringify(changes).includes('"basis"'));
  });
  it('README에는 적은 것이 있을 때만 근거 열과 단계가 나온다', () => {
    const text = (m) => buildReadme({ project: { name: 'x', readmeMd: '' }, model: m, revision: 1, requirements: [], decisions: [], sections: { overview: true, logicalDiagram: true, nfr: true, deployment: true } }).body;
    assert.match(text(design()), /근거 \|/);
    assert.match(text(design()), /당시 VM \(당시 이전\)/);
    assert.doesNotMatch(text(sampleModel()), /근거 \|/);
  });
  it('AI 제안에는 근거를 보내지 않는다', () => {
    const sent = buildContext(design(), API, []);
    assert.equal(sent.context.target.name, 'Reports API');
    assert.doesNotMatch(JSON.stringify(sent.context), /guess|추정|basis/);
  });
});

describe('프로젝트 파일 API (DB)', { skip: dbSkipReason }, () => {
  const created = [];
  let A, B;
  before(async () => { ({ A, B } = await getTokens()); });
  after(async () => { await deleteProjects(created); });
  const send = async (f, name = `${TEST_PREFIX} file ${Date.now()}`) => { const res = await api(A).post('/api/aa/projects/import', { file: f, name }); if (res.status === 201) created.push(res.body.data.id); return res; };

  it('가져왔다가 내보내면 이름만 빼고 같고, 다음 번호가 이어진다', async () => {
    const preview = await api(A).post('/api/aa/projects/import/preview', { file: file() });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.data.name, '가상 주문 시스템');
    const res = await send(file());
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const id = res.body.data.id, base = `/api/aa/projects/${id}`;
    const out = await api(A).get(`${base}/file`);
    assert.equal(out.status, 200);
    assert.deepEqual({ ...out.body.data.file, project: null }, { ...file(), project: null });
    assert.match(out.body.data.filename, /\.aa-project\.json$/);
    assert.equal((await api(A).post(`${base}/requirements`, { kind: 'nfr', title: '다음' })).body.data.code, 'NFR-008');
    assert.equal((await api(A).post(`${base}/decisions`, { title: '다음' })).body.data.code, 'ADR-004');
    // 가져온 설계는 그대로 다시 저장된다
    const { model, revision } = (await api(A).get(`${base}/architecture`)).body.data;
    assert.deepEqual((await api(A).put(`${base}/architecture/draft`, { baseRevision: revision, model })).body.warnings, []);
    assert.equal((await api(B).get(`${base}/file`)).status, 404);
  });
  it('잘못된 파일이면 아무것도 만들지 않는다', async () => {
    const count = async () => (await aaDb().from('aa_projects').select('id', { count: 'exact', head: true }).eq('user_id', USER_A)).count;
    const before = await count();
    const res = await send(file((f) => { f.requirements[0].title = ''; }));
    assert.deepEqual([res.status, res.body.code, res.body.details[0].path], [400, 'INVALID_FILE', 'requirements[0].title']);
    assert.equal((await send(file(), ' ')).status, 400);
    assert.equal(await count(), before);
  });
  it('넣다가 실패하면 만든 프로젝트를 지운다', async () => {
    let made;
    await assert.rejects(createSeededProject(aaDb(), { userId: USER_A, name: `${TEST_PREFIX} broken`, description: null, readmeMd: '', model: sampleModel() },
      async (p) => { made = p.id; throw new Error('simulated'); }, { log: { error: () => {} } }), (e) => e instanceof SampleSeedError && e.compensated);
    assert.equal((await aaDb().from('aa_projects').select('id').eq('id', made)).data.length, 0);
  });

  it('커리어 프로젝트를 잇고, 경력을 지워도 설계는 남는다. 남의 경력은 이을 수 없다', async () => {
    const career = [];
    const add = async (token, path, body) => { const res = await api(token).post(`/api/my-ai/career/${path}`, body); assert.equal(res.status, 201, JSON.stringify(res.body)); career.push([token, path, res.body.data.id]); return res.body.data.id; };
    try {
      const make = async (token) => add(token, 'projects', { employment_id: await add(token, 'employments', { company: `${TEST_PREFIX} 가상 회사`, start_month: '2020-01' }), name: `${TEST_PREFIX} 가상 프로젝트`, start_month: '2020-02', role: '설계', outcomes: ['결과'] });
      const [mine, other] = [await make(A), await make(B)];
      const id = (await send(file())).body.data.id, url = `/api/aa/projects/${id}`;
      assert.equal((await api(A).get(url)).body.data.career, null);
      const linked = await api(A).patch(url, { careerProjectId: mine });
      assert.equal(linked.status, 200, JSON.stringify(linked.body));
      assert.deepEqual([linked.body.data.career.company, linked.body.data.career.role, linked.body.data.career.outcomes], [`${TEST_PREFIX} 가상 회사`, '설계', ['결과']]);
      assert.ok((await api(A).get('/api/my-ai/career')).body.data.designs.some((d) => d.id === id && d.career_project_id === mine));

      assert.equal((await api(A).patch(url, { careerProjectId: other })).status, 404);
      const direct = await aaDb().from('aa_projects').update({ career_project_id: other }).eq('id', id);
      assert.equal(direct.error?.code, '23503', 'DB도 남의 경력을 막아야 한다');
      assert.equal(USER_A === USER_B, false);

      assert.equal((await api(A).del(`/api/my-ai/career/projects/${mine}`)).status, 200);
      const after = (await api(A).get(url)).body.data;
      assert.deepEqual([after.id, after.careerProjectId, after.career], [id, null, null]);
    } finally {
      for (const [token, path, id] of career.reverse()) await api(token).del(`/api/my-ai/career/${path}/${id}`);
    }
  });
});
