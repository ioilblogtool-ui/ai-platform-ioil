// K8s 타입: 사양 글자, 비교·전환, 점검, 장애 영향, 초안, 상자 제목을 피하는 관계 이름
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { specLines } from '../../lib/aa/aws-capacity.ts';
import { comparablePlans, planFacts } from '../../lib/aa/compare-plans.ts';
import { designChecks } from '../../lib/aa/design-check.ts';
import { labelSize, textWidth } from '../../lib/aa/diagram-geometry.ts';
import { buildDraft, draftRows } from '../../lib/aa/draft-views.ts';
import { pointOnPath } from '../../lib/aa/edge-routes.ts';
import { failureImpact } from '../../lib/aa/failure-impact.ts';
import { toFlow } from '../../lib/aa/graph-mapper.ts';
import { inventorySheets } from '../../lib/aa/inventory.ts';
import { transition } from '../../lib/aa/transition.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const { validateModel } = require('../../../backend/lib/aa/architecture-validator.js');

const K = 'view_k8s_a', K2 = 'view_k8s_b';
/** plans: { viewId: [[id, 타입, 속성, 부모, 구현 대상]] }, links: [[from, to, 속성]] */
function design(logical, plans, links = [], kind = 'kubernetes') {
  const m = { schemaVersion: 1, components: {}, relations: {}, flows: {}, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] };
  let n = 0;
  const add = (view, id, type, properties = {}, parent) => {
    m.components[`cmp_${id}`] = { id: `cmp_${id}`, type, layer: registry.types[type].layer, name: id, properties, requirementIds: [], decisionIds: [] };
    view.nodes.push({ id: `nd_${id}`, kind: 'component', componentId: `cmp_${id}`, position: { x: 0, y: 0 }, ...(parent ? { parentId: `nd_${parent}` } : {}), ...(registry.types[type].container ? { width: 400, height: 300 } : {}) });
  };
  for (const [id, [type, properties]] of Object.entries(logical)) add(m.views[0], id, type, properties);
  for (const [viewId, items] of Object.entries(plans)) {
    const view = { id: viewId, kind, name: 'K8s', variant: viewId, nodes: [], edges: [] };
    m.views.push(view);
    for (const [id, type, properties, parent, target] of items) {
      add(view, id, type, properties, parent);
      if (target) m.relations[`rel_r${++n}`] = { id: `rel_r${n}`, type: 'realizes', from: `cmp_${id}`, to: `cmp_${target}`, requirementIds: [] };
    }
  }
  for (const [from, to, extra] of links) {
    const id = `rel_c${++n}`;
    m.relations[id] = { id, type: 'calls', from: `cmp_${from}`, to: `cmp_${to}`, requirementIds: [], ...extra };
    for (const v of m.views) if ([from, to].every((x) => v.nodes.some((node) => node.componentId === `cmp_${x}`))) v.edges.push({ id: `ed_${n}`, relationId: id });
  }
  return m;
}
const spof = (m) => designChecks(m).filter((i) => i.rule === 'spof').map((i) => [i.level, i.title, i.message.replace(/^.*?: /, '')]);
const fact = (m, label, view = K) => planFacts(m, view, { registry }).find((f) => f.label === label).value;
const SELECTS = { type: 'depends_on' };

describe('사양 글자', () => {
  const lines = (type, properties = {}) => specLines({ type, properties });
  it('적은 것만 보이고, 아무것도 적지 않으면 지어내지 않는다', () => {
    assert.deepEqual(lines('k8s.cronjob', { schedule: '0 2 * * *', timeZone: 'Asia/Seoul', concurrency: 'Forbid', parallelism: 6, backoffLimit: 2, deadlineSeconds: 3600 }), ['0 2 * * * · Asia/Seoul', '겹쳐 실행 안 함 · Pod 6개 · 재시도 2회 · 한도 3600초']);
    assert.deepEqual(lines('k8s.job', { backoffLimit: 0 }), ['재시도 0회']);
    assert.deepEqual(lines('k8s.statefulset', { replicas: 3, cpuRequest: '1', volumeSize: '100Gi' }), ['복제 3 · 1', '볼륨 100Gi']);
    assert.deepEqual(lines('k8s.pvc', { capacity: '2Ti', accessMode: 'ReadWriteMany', storageClass: 'nfs' }), ['2Ti · RWX · nfs']);
    assert.deepEqual(lines('k8s.node', { role: 'control-plane', count: 3, cpu: 4, memoryGb: 8, os: 'RHEL 9' }), ['컨트롤 플레인 노드', '4 vCPU · 8 GiB × 3대', 'RHEL 9']);
    assert.deepEqual(lines('k8s.egress', { fixedIp: true, proxy: 'Istio' }), ['고정 IP · Istio']);
    assert.deepEqual(lines('k8s.pdb', { minAvailable: '3' }), ['최소 3 유지']);
    for (const type of Object.keys(registry.types)) if (type.startsWith('k8s.') && type !== 'k8s.daemonset') assert.deepEqual(lines(type), [], type);
  });
});

describe('설계 점검', () => {
  it('CronJob과 Job은 한 대뿐인 구성으로 세지 않고, StatefulSet은 복제 수로 본다', () => {
    const m = design({ load: ['worker'], fix: ['worker'], db: ['database'], api: ['service'], files: ['storage'] }, { [K]: [
      ['cron', 'k8s.cronjob', { parallelism: 1 }, undefined, 'load'], ['once', 'k8s.job', {}, undefined, 'fix'],
      ['sts', 'k8s.statefulset', { replicas: 1 }, undefined, 'db'], ['dep', 'k8s.deployment', {}, undefined, 'api'], ['vol', 'k8s.pvc', {}, undefined, 'files'],
    ] });
    assert.deepEqual(validateModel(m).errors, []);
    assert.deepEqual(spof(m), [['risk', 'db', '1대로 적혀 있습니다.'], ['blank', 'api', '대수를 적지 않아 한 대로 보입니다.']]);
    m.components.cmp_sts.properties.replicas = 3;
    assert.deepEqual(spof(m).map((x) => x[1]), ['api']);
  });

  it('클러스터 노드가 하나라고 적었을 때만 알린다', () => {
    const nodes = (...list) => spof(design({}, { [K]: list.map((p, i) => [`n${i}`, 'k8s.node', p]) }));
    assert.deepEqual(nodes({ role: 'control-plane', count: 1 }, { role: 'worker', count: 3 }), [['risk', 'n0', '컨트롤 플레인 노드가 하나입니다.']]);
    assert.equal(nodes({ role: 'control-plane', count: 3 }, { role: 'worker', count: 1 })[0][1], 'n1');
    assert.deepEqual(nodes({ role: 'all', count: 1 }), [['risk', 'n0', '노드가 하나뿐인 클러스터입니다.']]);
    assert.deepEqual(nodes({ role: 'control-plane', count: 3 }, { role: 'worker', count: 3 }), []);
    assert.deepEqual(nodes({ role: 'worker' }), []);
    assert.deepEqual(nodes({ role: 'worker', count: 1 }, { role: 'worker', count: 2 }), []);
    assert.deepEqual(nodes({ role: 'worker', count: 1 }, { count: 2 }), []);
  });
});

describe('비교와 목록', () => {
  const model = () => design({ api: ['service'], load: ['worker'] }, {
    [K]: [['cp', 'k8s.node', { role: 'control-plane', count: 3, cpu: 4, memoryGb: 8 }], ['wk', 'k8s.node', { role: 'worker', count: 3, cpu: 8, memoryGb: 32 }], ['dep', 'k8s.deployment', { replicas: 4 }, undefined, 'api'], ['cron', 'k8s.cronjob', { schedule: '0 2 * * *' }, undefined, 'load']],
    [K2]: [['sts', 'k8s.statefulset', { replicas: 2, memoryRequest: '2Gi' }, undefined, 'api']],
  });
  it('직접 운영하는 클러스터도 비교하고 노드를 역할별로 센다', () => {
    const m = model();
    assert.deepEqual(comparablePlans(m).map((p) => [p.viewId, p.kind]), [[K, 'K8s'], [K2, 'K8s']]);
    assert.equal(fact(m, '서버'), '컨트롤 플레인 노드 3대 · 워커 노드 3대 · Pod 4개');
    assert.equal(fact(m, 'CPU·메모리 합계'), '36 vCPU · 120 GiB');
    assert.equal(fact(m, '서버', K2), 'Pod 2개 · 그린 서버 없음');
    delete m.components.cmp_wk.properties.count;
    assert.equal(fact(m, '서버'), '컨트롤 플레인 노드 3대 · 워커 노드 대수 적지 않음 · Pod 4개');
  });

  it('AWS 구성도에 워커 노드가 있으면 이어진 K8s View의 노드를 다시 세지 않는다', () => {
    const m = design({}, { view_aws_a: [['eks', 'aws.eks', {}], ['ng', 'aws.nodegroup', { count: 2, cpu: 4, memoryGb: 16 }]] }, [], 'aws');
    const other = design({}, { [K]: [['wk', 'k8s.node', { role: 'worker', count: 2, cpu: 4, memoryGb: 16 }]] });
    Object.assign(m.components, other.components);
    m.views.push({ ...other.views[1], clusterRef: 'cmp_eks' });
    assert.deepEqual(validateModel(m).errors, []);
    assert.deepEqual(comparablePlans(m).map((p) => p.viewId), ['view_aws_a']);
    assert.equal(fact(m, '서버', 'view_aws_a'), '워커 노드 2대');
    assert.equal(fact(m, 'CPU·메모리 합계', 'view_aws_a'), '8 vCPU · 32 GiB');
  });

  it('전환 비교에 복제 수와 일정이 나온다', () => {
    const t = transition(model(), K, K2, { registry });
    const row = (name) => t.rows.find((r) => r.name === name);
    assert.equal(row('api').from.runs, '4개');
    assert.equal(row('api').to.runs, '2개');
    assert.equal(row('api').to.spec, 'Pod당 2Gi');
    assert.equal(row('load').from.spec, '0 2 * * *');
  });

  it('Excel 서버 시트에 노드·작업·볼륨이 들어간다', () => {
    const m = design({}, { [K]: [['wk', 'k8s.node', { role: 'worker', count: 3, cpu: 8, memoryGb: 32 }], ['cron', 'k8s.cronjob', { schedule: '0 2 * * *', backoffLimit: 2 }], ['vol', 'k8s.pvc', { capacity: '2Ti', accessMode: 'ReadWriteMany' }]] });
    const sheet = JSON.stringify(inventorySheets(m, [], registry, []).find((s) => s.name === '서버 사양'));
    for (const text of ['워커 노드', '0 2 * * * · 재시도 2회', '2Ti', 'RWX']) assert.ok(sheet.includes(text), text);
  });
});

describe('장애 영향', () => {
  const model = () => design({ api: ['service'], partner: ['external'] }, { [K]: [
    ['gw', 'k8s.gateway'], ['svc', 'k8s.service'], ['dep', 'k8s.deployment', { replicas: 2 }, undefined, 'api'], ['out', 'k8s.egress', { fixedIp: true }],
    ['policy', 'k8s.networkpolicy'], ['pdb', 'k8s.pdb'], ['hpa', 'k8s.hpa'], ['cfg', 'k8s.config', { kind: 'Secret' }], ['vol', 'k8s.pvc'], ['wk', 'k8s.node', { role: 'worker', count: 3 }], ['cp', 'k8s.node', { role: 'control-plane', count: 3 }],
  ] }, [['gw', 'svc'], ['svc', 'dep', SELECTS], ['dep', 'out', { onFailure: 'propagate' }], ['policy', 'dep', SELECTS], ['pdb', 'dep', SELECTS], ['hpa', 'dep', SELECTS], ['cfg', 'dep', SELECTS], ['dep', 'vol', SELECTS]]);
  const at = (id) => failureImpact(model(), { viewId: K, nodeId: `nd_${id}` });

  it('Pod가 멈추면 진입점까지 번지고, 정책과 설정에는 번지지 않는다', () => {
    const { levels } = at('dep');
    assert.equal(levels.get('cmp_svc'), 'blocked');
    assert.equal(levels.get('cmp_gw'), 'blocked');
    for (const id of ['policy', 'pdb', 'hpa', 'cfg', 'vol']) assert.ok(!levels.has(`cmp_${id}`), id);
  });
  it('Gateway가 멈추면 뒤쪽에 요청이 닿지 않는다', () => assert.equal(at('gw').levels.get('cmp_svc'), 'maybe'));
  it('나가는 길과 볼륨이 멈추면 쓰는 쪽이 영향을 받는다', () => {
    assert.equal(at('out').levels.get('cmp_dep'), 'blocked');
    assert.equal(at('vol').levels.get('cmp_dep'), 'maybe');
  });
  it('노드는 어느 Pod가 도는지 모른다고 알린다', () => {
    assert.match(at('wk').notes.join(), /어느 Pod/);
    assert.match(at('cp').notes.join(), /이미 도는 Pod는 계속/);
  });
});

describe('배치 초안', () => {
  const model = () => design({ nightly: ['worker', { trigger: 'schedule', schedule: '0 3 * * *' }], mail: ['worker', { trigger: 'queue' }], api: ['service'] }, {}, [['nightly', 'api']]);
  const options = { target: null, variant: '초안', stage: 'prod', entry: null };
  it('정해진 시각에 도는 작업은 CronJob으로 그리고 일정만 옮긴다', () => {
    for (const form of ['k8s', 'eks']) {
      const m = model(), rows = draftRows(m, form);
      assert.deepEqual(Object.fromEntries(rows.map((r) => [r.name, r.place])), { nightly: 'cronjob', mail: 'workload', api: 'workload' });
      let n = 0;
      const built = buildDraft(m, form, rows, options, registry, (p) => `${p}_new${++n}`);
      assert.deepEqual(validateModel(built.model).errors, []);
      const made = Object.values(built.model.components).find((c) => c.type === 'k8s.cronjob');
      assert.deepEqual([made.name, made.properties], ['nightly', { schedule: '0 3 * * *' }]);
    }
  });
});

describe('관계 이름의 자리', () => {
  it('상자 제목을 가리지 않는다', () => {
    const name = '한가운데에 놓인 이름이 긴 상자';
    const m = design({}, { view_dep_a: [['a', 'dep.lb'], ['b', 'dep.lb'], ['box', 'dep.vm', { cpu: 4, memoryGb: 16, count: 2 }]] }, [['a', 'b', { label: '푸시' }]], 'deployment');
    m.components.cmp_box.name = name;
    const [a, b, box] = m.views[1].nodes;
    // 선의 가운데가 상자 제목줄을 지난다
    Object.assign(a, { position: { x: 0, y: 0 } }); Object.assign(b, { position: { x: 900, y: 0 } });
    const mid = toFlow(m, 'view_dep_a', new Set(), new Map(), new Map(), null, new Set(), { level: 'detail', registry }).edges[0];
    const center = pointOnPath(mid.data.path, 0.5);
    Object.assign(box, { position: { x: center.x - 60, y: center.y - 14 }, width: 420, height: 200 });
    const edge = toFlow(m, 'view_dep_a', new Set(), new Map(), new Map(), null, new Set(), { level: 'detail', registry }).edges[0];
    const p = pointOnPath(edge.data.path, edge.data.spot.t), size = labelSize(edge.data.text);
    const label = { x: p.x - size.width / 2, y: p.y + edge.data.spot.dy - size.height / 2, w: size.width, h: size.height };
    const title = { x: box.position.x, y: box.position.y, w: textWidth(name, 12) + 32, h: 24 };
    assert.ok(label.x >= title.x + title.w || label.x + label.w <= title.x || label.y >= title.y + title.h || label.y + label.h <= title.y, JSON.stringify({ label, title }));
  });
});
