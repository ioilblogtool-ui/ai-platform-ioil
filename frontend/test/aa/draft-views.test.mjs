// 배치 초안: 만든 구성도가 서버 검사를 통과하고, 지어낸 값이 없고, 있던 것을 건드리지 않는다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import ELK from 'elkjs/lib/elk.bundled.js';
import { layoutProblems } from '../../lib/aa/auto-layout.ts';
import { designChecks } from '../../lib/aa/design-check.ts';
import { buildDraft, DRAFT_FORMS, draftRows, draftTargets, placeDraft } from '../../lib/aa/draft-views.ts';
import { layerCoverage } from '../../lib/aa/layer-links.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const { validateModel } = require('../../../backend/lib/aa/architecture-validator.js');
const elk = new ELK(), run = (graph) => elk.layout(graph);
let seq = 0;
const newId = (prefix) => `${prefix}_t${++seq}`;
const FORMS = DRAFT_FORMS.map((f) => f.key);
const OPTIONS = { target: null, variant: '초안', stage: 'prod', entry: null };

/** [id, type, 속성, technology] */
function logical(items, calls = []) {
  const model = { schemaVersion: 1, components: {}, relations: {}, flows: {}, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] };
  items.forEach(([id, type, properties = {}, technology], i) => {
    model.components[`cmp_${id}`] = { id: `cmp_${id}`, type, layer: 'logical', name: id, properties, ...(technology ? { technology } : {}), requirementIds: [], decisionIds: [] };
    model.views[0].nodes.push({ id: `nd_${id}`, kind: 'component', componentId: `cmp_${id}`, position: { x: i * 240, y: 0 } });
  });
  calls.forEach(([from, to, extra = {}], i) => {
    model.relations[`rel_${i}`] = { id: `rel_${i}`, type: 'calls', from: `cmp_${from}`, to: `cmp_${to}`, requirementIds: [], ...extra };
    model.views[0].edges.push({ id: `ed_${i}`, relationId: `rel_${i}` });
  });
  return model;
}
const shop = () => logical([
  ['web', 'client', { channel: 'web' }], ['gw', 'gateway'], ['order', 'service', { port: 8080, replicas: 3, runtime: 'Java 21' }, 'Spring Boot'], ['mail', 'worker', { trigger: 'queue' }],
  ['db', 'database', { engine: 'postgres', version: '16', ha: 'multi-az' }], ['session', 'cache', { engine: 'redis' }], ['events', 'data.broker', {}, 'Apache Kafka'], ['files', 'storage', { kind: 'object' }],
  ['llm', 'ai.model', { hosting: 'external-api' }], ['pg', 'external'],
], [['web', 'gw', { protocol: 'HTTPS' }], ['gw', 'order', { protocol: 'HTTP', timeoutMs: 3000, credential: 'jwt-bearer' }], ['order', 'db', { protocol: 'JDBC' }], ['order', 'session'], ['order', 'events', { mode: 'async' }],
  ['events', 'mail'], ['mail', 'db', { protocol: 'TCP' }], ['order', 'files'], ['order', 'llm'], ['order', 'pg']]);

async function draft(model, form, options = {}, change = {}) {
  const rows = draftRows(model, form, options.target ?? null).map((r) => ({ ...r, place: change[r.name] ?? r.place }));
  const built = buildDraft(model, form, rows, { ...OPTIONS, ...options }, registry, newId);
  assert.ok(!('error' in built), built.error);
  return { ...built, rows, model: await placeDraft(built, registry, run) };
}
const find = (m, name, type) => Object.values(m.components).find((c) => c.name === name && c.type === type);
const viewOf = (m, kind) => m.views.find((v) => v.kind === kind);
const parentName = (m, view, name) => { const n = view.nodes.find((x) => m.components[x.componentId]?.name === name); return m.components[view.nodes.find((x) => x.id === n.parentId)?.componentId]?.name; };
const lines = (m, view) => view.edges.map((e) => m.relations[e.relationId]).map((r) => `${m.components[r.from].name}>${m.components[r.to].name}`).sort();

describe('만든 초안', () => {
  for (const form of FORMS) it(`${form}: 서버 검사를 통과하고, 겹치지 않고, 원래 모델은 그대로다`, async () => {
    const model = shop(), original = JSON.stringify(model);
    const { model: out, views, rows } = await draft(model, form, { entry: 'internet-facing' });
    assert.equal(JSON.stringify(model), original);
    const { errors, warnings } = validateModel(out);
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, []);
    for (const v of views) assert.deepEqual(layoutProblems(out, v.viewId, registry), { overlaps: [], outside: [] });
    assert.deepEqual(out.views[0], model.views[0]);
    // 넣기로 한 것은 모두 실행 위치로 이어진다
    const { plans, rows: covered } = layerCoverage(out);
    assert.equal(plans.length, 1);
    const linked = new Set(covered.filter((r) => r.spots[0].length).map((r) => r.id));
    assert.deepEqual([...linked].sort(), rows.filter((r) => !['skip', 'system'].includes(r.place)).map((r) => r.id).sort());
  });

  it('VM: 구역을 나누고 DB는 VM에 둔다', async () => {
    const { model: m } = await draft(shop(), 'vm'), view = viewOf(m, 'deployment');
    assert.deepEqual(['web', 'order', 'db'].map((n) => parentName(m, view, n)), ['web VM', 'order VM', 'db VM']);
    assert.deepEqual(['gw VM', 'order VM', 'db VM', '앱 구역'].map((n) => parentName(m, view, n)), ['외부 연결 구역', '앱 구역', '데이터 구역', '운영']);
    assert.ok(view.strategyMd);
  });
  it('EKS: AWS와 K8s가 이어지고, 클러스터에 올린 호출은 EKS 하나로 모인다', async () => {
    const { model: m } = await draft(shop(), 'eks'), aws = viewOf(m, 'aws'), k8s = viewOf(m, 'kubernetes');
    assert.equal(m.components[k8s.clusterRef].type, 'aws.eks');
    assert.deepEqual(lines(m, k8s), []);
    assert.deepEqual(lines(m, aws), ['EKS>db', 'EKS>events', 'EKS>files', 'EKS>gw', 'EKS>llm', 'EKS>pg', 'EKS>session', 'events>EKS', 'gw>EKS']);
    // JDBC와 TCP가 섞인 선에는 프로토콜을 적지 않는다
    const db = Object.values(m.relations).find((r) => r.type === 'calls' && m.components[r.from].name === 'EKS' && m.components[r.to].name === 'db');
    assert.equal(db.protocol, undefined);
    assert.deepEqual([parentName(m, aws, 'db'), parentName(m, aws, 'session'), parentName(m, aws, 'files'), parentName(m, aws, 'pg')], ['데이터 서브넷 A', '데이터 서브넷 A', '서울 리전', undefined]);
  });
  it('공개 서브넷은 인터넷에서 들어올 때만 만든다', async () => {
    assert.ok(find((await draft(shop(), 'eks', { entry: 'internet-facing' })).model, '공개 서브넷 A', 'aws.subnet'));
    const { model } = await draft(shop(), 'eks');
    assert.equal(find(model, '공개 서브넷 A', 'aws.subnet'), undefined);
    assert.deepEqual(find(model, 'gw', 'aws.alb').properties, {});
  });
  it('Logical에 적힌 값만 옮기고 없는 사양은 비워 둔다', async () => {
    const vm = (await draft(shop(), 'vm')).model, eks = (await draft(shop(), 'eks')).model;
    assert.deepEqual(find(vm, 'order', 'dep.process').properties, { runtime: 'Java 21', port: 8080, instances: 3 });
    assert.deepEqual(find(vm, 'mail', 'dep.process').properties, {});
    assert.deepEqual(find(vm, 'order VM', 'dep.vm').properties, {});
    assert.deepEqual(find(eks, 'order', 'k8s.deployment').properties, { replicas: 3, containerPort: 8080 });
    assert.deepEqual(find(eks, 'db', 'aws.rds').properties, { engine: 'PostgreSQL 16', multiAz: true });
    assert.deepEqual(find(eks, 'EKS', 'aws.eks').properties, {});
    // timeout과 인증은 Logical 관계에만 있다
    assert.equal(Object.values(vm.relations).filter((r) => r.timeoutMs || r.credential).length, 1);
    // 대수를 모르는 것은 위험이 아니라 미기재로 나온다
    assert.ok(designChecks(vm).some((c) => c.title === 'mail' && c.rule === 'spof' && c.level === 'blank'));
  });
});

describe('기본값', () => {
  const pick = (type, form, properties, technology) => { const [r] = draftRows(logical([['x', type, properties, technology]]), form); return [r.place, r.note]; };
  it('적힌 기술로 AWS 서비스를 고르고, 모르면 비워 둔다', () => {
    assert.deepEqual([pick('queue', 'eks', { engine: 'sqs' })[1], pick('data.broker', 'eks', {}, 'RabbitMQ')[1]], ['Amazon SQS', 'Amazon MQ']);
    assert.deepEqual([pick('cache', 'eks', {}, 'Redis')[0], pick('data.broker', 'ec2', {}, 'Apache Kafka')[0], pick('queue', 'eks', { engine: 'kafka' })[0]], ['elasticache', 'msk', 'msk']);
    assert.deepEqual(pick('queue', 'eks'), ['service', '서비스 이름을 직접 적으세요']);
    assert.deepEqual([pick('ai.vector_db', 'eks', {}, 'pgvector')[0], pick('ai.vector_db', 'eks', {}, 'Qdrant')[0], pick('storage', 'eks', { kind: 'file' })[0], pick('worker', 'eks', {}, 'AWS Lambda')[0]], ['rds', 'statefulset', 'efs', 'service']);
    assert.deepEqual([pick('gateway', 'eks')[0], pick('gateway', 'eks', {}, 'Kong')[0]], ['alb', 'workload']);
  });
  it('배포하지 않는 것은 빼고 이유를 남긴다', () => {
    for (const [type, properties] of [['external'], ['client', { channel: 'mobile' }], ['ai.model', { hosting: 'external-api' }], ['ai.mcp_server', { transport: 'stdio' }]]) {
      const [place, note] = pick(type, 'vm', properties);
      assert.equal(place, 'skip', type);
      assert.ok(note, type);
    }
    assert.equal(pick('ai.model', 'eks', { hosting: 'self-hosted' })[0], 'workload');
  });
  it('기본값은 언제나 고를 수 있는 것이고, 등록된 모든 Logical 타입을 넣을 수 있다', async () => {
    const types = Object.entries(registry.types).filter(([, t]) => t.layer === 'logical' && t.nodeKind === 'component').map(([k]) => k);
    for (const form of FORMS) {
      const model = logical(types.map((t) => [t.replace(/\W/g, '_'), t]));
      for (const r of draftRows(model, form)) {
        assert.ok(r.choices.includes(r.place), `${form} ${r.type} ${r.place}`);
        for (const place of r.choices) if (place !== 'skip') {
          const built = buildDraft(model, form, [{ id: r.id, place }], OPTIONS, registry, newId);
          assert.ok(!('error' in built), `${form} ${r.type} ${place}: ${built.error}`);
          assert.deepEqual(validateModel(built.model).errors, [], `${form} ${r.type} ${place}`);
        }
      }
    }
  });
});

describe('있던 배치안', () => {
  it('빠진 것만 더하고, 있던 노드는 그대로 두고, 있던 구현체와 잇는다', async () => {
    const first = await draft(shop(), 'vm', {}, Object.fromEntries(['web', 'gw', 'mail', 'db', 'session', 'events', 'files'].map((n) => [n, 'skip'])));
    const target = first.views[0].viewId, before = first.model.views.find((v) => v.id === target);
    const rows = draftRows(first.model, 'vm', target);
    assert.ok(!rows.some((r) => r.name === 'order'));
    const { model: m } = await draft(first.model, 'vm', { target });
    const view = m.views.find((v) => v.id === target);
    assert.deepEqual(view.nodes.slice(0, before.nodes.length), before.nodes);
    assert.deepEqual(validateModel(m).errors, []);
    assert.deepEqual(layoutProblems(m, target, registry), { overlaps: [], outside: [] });
    assert.ok(lines(m, view).includes('order>db'));
    assert.equal(view.nodes.filter((n) => m.components[n.componentId].type === 'dep.environment').length, 1);
    // 다시 하면 넣을 것이 외부 시스템처럼 뺀 것뿐이다
    assert.ok(draftRows(m, 'vm', target).every((r) => r.place === 'skip'));
  });
  it('AWS는 빈 배치안에만 넣는다', async () => {
    const model = shop();
    model.views.push({ id: 'view_aws_1', kind: 'aws', name: 'AWS', variant: '빈 안', nodes: [], edges: [] });
    assert.equal(draftTargets(model, 'eks').length, 1);
    const { model: m } = await draft(model, 'eks', { target: 'view_aws_1' });
    assert.equal(m.views.filter((v) => v.kind === 'aws').length, 1);
    assert.equal(viewOf(m, 'kubernetes').variant, '빈 안');
    assert.equal(draftTargets(m, 'eks').length, 0);
    assert.ok('error' in buildDraft(m, 'eks', draftRows(m, 'eks'), { ...OPTIONS, target: 'view_aws_1' }, registry, newId));
  });
  it('자리가 없거나 이름이 겹치거나 고른 것이 없으면 이유를 돌려준다', () => {
    const model = shop(), rows = draftRows(model, 'eks');
    for (let i = 0; i < 5; i++) model.views.push({ id: `view_k${i}`, kind: 'kubernetes', name: 'K', variant: `k${i}`, nodes: [], edges: [] });
    assert.match(buildDraft(model, 'eks', rows, OPTIONS, registry, newId).error, /K8s View은 최대 5개/);
    assert.ok(!('error' in buildDraft(model, 'ec2', draftRows(model, 'ec2'), OPTIONS, registry, newId)));
    model.views.push({ id: 'view_dep_1', kind: 'deployment', name: 'D', variant: '초안', nodes: [], edges: [] });
    assert.match(buildDraft(model, 'vm', draftRows(model, 'vm'), OPTIONS, registry, newId).error, /같은 이름/);
    assert.match(buildDraft(model, 'paas', [], { ...OPTIONS, variant: 'a' }, registry, newId).error, /하나 이상/);
  });
  it('내부 구성의 컴포넌트는 후보에 없다', () => {
    const model = shop();
    model.components.cmp_in = { id: 'cmp_in', type: 'service', layer: 'logical', name: 'in', properties: {}, requirementIds: [], decisionIds: [] };
    model.views.push({ id: 'view_in', kind: 'logical', name: '안', ownerComponentId: 'cmp_order', nodes: [{ id: 'nd_in', kind: 'component', componentId: 'cmp_in', position: { x: 0, y: 0 } }], edges: [] });
    assert.ok(!draftRows(model, 'vm').some((r) => r.name === 'in'));
  });
});
