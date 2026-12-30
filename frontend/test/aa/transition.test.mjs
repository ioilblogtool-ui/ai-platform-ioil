// AS-IS/TO-BE 대응표: 짝짓기, 바뀐 것과 모르는 것의 구분, Excel 내용, 버전 비교의 지운 것 표시
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { layerCoverage } from '../../lib/aa/layer-links.ts';
import { miniCanvasLayout, withRemoved } from '../../lib/aa/overview.ts';
import { defaultTransition, transition, transitionPlans, transitionSheets } from '../../lib/aa/transition.ts';
import { buildXlsx } from '../../lib/aa/xlsx.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');

const FROM = 'view_dep_a', TO = 'view_dep_b';
/** plans: { viewId: { logical: [[type, 속성, technology, parentVm속성]] } } */
function design(logical, plans) {
  const m = { schemaVersion: 1, components: {}, relations: {}, flows: {}, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] };
  const add = (view, id, type, name, properties = {}, technology, parentId) => {
    m.components[id] = { id, type, layer: registry.types[type].layer, name, properties, ...(technology ? { technology } : {}), requirementIds: [], decisionIds: [] };
    view.nodes.push({ id: `nd_${id}`, kind: 'component', componentId: id, position: { x: 0, y: 0 }, ...(parentId ? { parentId } : {}), ...(registry.types[type].container ? { width: 200, height: 100 } : {}) });
  };
  for (const [key, type] of Object.entries(logical)) add(m.views[0], `cmp_${key}`, type, key);
  let n = 0;
  for (const [id, { kind = 'deployment', variant, items = [], extra = [] }] of Object.entries(plans)) {
    const view = { id, kind, name: variant, variant, nodes: [], edges: [] };
    m.views.push(view);
    for (const [target, type, properties, technology, vm] of items) {
      const cid = `cmp_r${++n}`;
      if (vm) add(view, `cmp_vm${n}`, 'dep.vm', `vm${n}`, vm);
      add(view, cid, type, `${target} 실행`, properties, technology, vm ? `nd_cmp_vm${n}` : undefined);
      m.relations[`rel_${n}`] = { id: `rel_${n}`, type: 'realizes', from: cid, to: `cmp_${target}`, requirementIds: [] };
    }
    for (const [type, name] of extra) add(view, `cmp_x${++n}`, type, name);
  }
  return m;
}
const compare = (logical, from, to) => transition(design(logical, { [FROM]: { variant: '현재', items: from }, [TO]: { variant: '목표', items: to } }), FROM, TO, { registry });
const row = (t, name) => t.rows.find((r) => r.name === name);

describe('짝짓기', () => {
  it('다섯 가지로 나누고, 바뀐 것을 앞에 둔다', () => {
    const t = compare({ api: 'service', batch: 'worker', db: 'database', web: 'client', mail: 'worker', pg: 'external' }, [
      ['api', 'dep.process', { runtime: 'Java 8', instances: 2 }, undefined, { count: 2, cpu: 4, memoryGb: 16 }],
      ['db', 'dep.managed_db', { engine: 'Oracle 12' }], ['mail', 'dep.process', { runtime: 'Node 20' }], ['batch', 'dep.process', {}],
    ], [['api', 'k8s.deployment', { replicas: 3 }, 'Java 21'], ['db', 'dep.managed_db', { engine: 'PostgreSQL 16' }], ['mail', 'dep.process', { runtime: 'node  20' }]]);
    assert.deepEqual(t.rows.map((r) => [r.name, r.status]), [['api', 'moved'], ['db', 'changed'], ['batch', 'removed'], ['web', 'none'], ['mail', 'same']]);
    const api = row(t, 'api');
    assert.deepEqual(api.changed, ['kind', 'tech', 'runs']);
    assert.deepEqual(api.unknown, ['spec']);
    assert.deepEqual([api.from.tech, api.from.runs, api.from.spec, api.to.runs], ['Java 8', '2개', 'VM 2대 · 8 vCPU · 32 GiB', '3개']);
    assert.match(api.from.kind, /^VM의 /);
    assert.equal(api.to.kind, 'K8s Deployment');
    assert.equal(Object.values(t.counts).reduce((a, b) => a + b, 0), t.rows.length);
  });
  it('한쪽에만 적힌 값은 바뀐 것으로 세지 않는다', () => {
    const t = compare({ api: 'service' }, [['api', 'dep.process', { runtime: 'Java 8' }]], [['api', 'dep.process', { instances: 2 }]]);
    assert.deepEqual([row(t, 'api').status, row(t, 'api').changed, row(t, 'api').unknown], ['same', [], ['tech', 'runs']]);
  });
  it('여러 곳에서 실행되면 더하고, 하나라도 모르면 합계를 비운다', () => {
    const vm = { cpu: 2, memoryGb: 4, count: 1 };
    const t = compare({ api: 'service', job: 'worker' }, [['api', 'dep.process', { instances: 1 }, undefined, vm], ['api', 'dep.process', { instances: 2 }, undefined, vm], ['job', 'dep.process', { instances: 1 }], ['job', 'dep.process', {}]], []);
    assert.deepEqual([row(t, 'api').from.runs, row(t, 'api').from.spec], ['3개', 'VM 2대 · 4 vCPU · 8 GiB']);
    assert.equal(row(t, 'job').from.runs, '');
  });
  it('같은 배치안이나 없는 배치안이면 null이다', () => {
    const m = design({ api: 'service' }, { [FROM]: { variant: 'a' }, [TO]: { variant: 'b' } });
    assert.equal(transition(m, FROM, FROM), null);
    assert.equal(transition(m, FROM, 'view_none'), null);
  });
  it('Logical과 이어지지 않은 구성은 따로 모은다. 상자는 빼고 빈 서버는 넣는다', () => {
    const m = design({ api: 'service' }, { [FROM]: { variant: 'a', items: [['api', 'dep.process', {}, undefined, {}]], extra: [['dep.zone', '구역'], ['dep.lb', 'L4'], ['dep.vm', '빈 서버']] }, [TO]: { variant: 'b' } });
    const t = transition(m, FROM, TO, { registry });
    assert.deepEqual(t.loose.from.map((x) => x.name), ['L4', '빈 서버']);
    assert.deepEqual(t.loose.to, []);
  });
});

describe('샘플 (VM → EKS)', () => {
  const model = require('../../../backend/lib/aa/templates/sample-migration.js').model();
  const plans = transitionPlans(model);
  it('이름으로 AS-IS와 TO-BE를 고르고, 배치 여부가 연결 현황과 같다', () => {
    const pair = defaultTransition(plans, 'view_aws_migration');
    assert.deepEqual(pair, ['view_dep_migration', 'view_aws_migration']);
    assert.deepEqual(defaultTransition(plans, 'view_dep_migration'), pair);
    assert.deepEqual(defaultTransition(plans), pair);
    assert.equal(defaultTransition(plans.slice(0, 1)), null);
    const t = transition(model, ...pair, { registry }), covered = layerCoverage(model);
    for (const r of t.rows) {
      const spots = covered.rows.find((x) => x.id === r.id).spots, at = (key) => spots[covered.plans.findIndex((p) => p.key === key)].length > 0;
      assert.deepEqual([Boolean(r.from), Boolean(r.to)], [at(pair[0]), at(pair[1])], r.name);
    }
    assert.deepEqual([row(t, '조회 API').status, row(t, '정산 배치').status, row(t, '조회 DB').status, row(t, 'Web Client').status], ['moved', 'removed', 'added', 'none']);
  });
  it('원래 모델을 바꾸지 않고, Excel 줄 수가 표와 같다', () => {
    const before = JSON.stringify(model), t = transition(model, 'view_dep_migration', 'view_aws_migration', { registry }), sheets = transitionSheets(t);
    assert.equal(JSON.stringify(model), before);
    assert.deepEqual(sheets.map((s) => s.rows.length), [t.rows.length, t.facts.length, t.loose.from.length + t.loose.to.length]);
    for (const s of sheets) for (const r of s.rows) assert.equal(r.length, s.columns.length, s.name);
    assert.ok(buildXlsx(sheets).length > 0);
  });
});

describe('버전 비교에서 지운 것', () => {
  const canvas = (ids, edges, shift = 0) => miniCanvasLayout({
    components: Object.fromEntries(ids.map((id) => [id, { id, type: 'service', name: id, layer: 'logical', properties: {} }])),
    relations: Object.fromEntries(edges.map(([a, b]) => [`${a}${b}`, { id: `${a}${b}`, type: 'calls', from: a, to: b }])),
    views: [{ id: 'view_logical', kind: 'logical', nodes: ids.map((id, i) => ({ id: `nd_${id}`, kind: 'component', componentId: id, position: { x: i * 300 + shift, y: 0 } })), edges: edges.map(([a, b]) => ({ id: `ed_${a}${b}`, relationId: `${a}${b}` })) }],
  });
  it('지운 상자와 선만 더하고, 선은 지금 자리에 맞춘다', () => {
    const now = canvas(['a', 'b'], [], 1000), { layout, removed } = withRemoved(now, canvas(['a', 'b', 'c'], [['a', 'b'], ['b', 'c']]));
    assert.deepEqual([...removed].sort(), ['ed_ab', 'ed_bc', 'nd_c']);
    const a = layout.boxes.find((b) => b.id === 'nd_a'), line = layout.lines.find((l) => l.id === 'ed_ab');
    assert.deepEqual([a.x, line.x1], [1000, 1000 + a.w]);
    assert.ok(layout.viewBox.x <= 600 && layout.viewBox.x + layout.viewBox.w >= 1300 + a.w);
  });
  it('지운 것이 없거나 새 View면 그대로다', () => {
    const now = canvas(['a', 'b'], [['a', 'b']]);
    assert.deepEqual(withRemoved(now, now), { layout: now, removed: new Set() });
    assert.equal(withRemoved(now, null).layout, now);
    assert.deepEqual([...withRemoved(null, canvas(['a'], [])).removed], ['nd_a']);
  });
});
