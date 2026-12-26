// 장애 영향 계산: 실패 시 동작에 따른 정도, 배치안의 여유분, 상자·EKS와 함께 멈추는 것
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { failureImpact } from '../../lib/aa/failure-impact.ts';

const require = createRequire(import.meta.url);
const sample = require('../../../backend/lib/aa/templates/sample-migration.js');
const DEP = 'view_dep_migration', AWS = 'view_aws_migration', K8S = 'view_k8s_migration', ROOT = 'view_logical';

/** 가상 Logical 설계: [부르는 쪽, 불리는 쪽, 관계 속성] */
function logical(calls, types = {}) {
  const m = { components: {}, relations: {}, flows: {}, views: [{ id: ROOT, name: 'Logical', kind: 'logical', nodes: [], edges: [] }] };
  for (const id of new Set(calls.flatMap(([a, b]) => [a, b]))) {
    m.components[id] = { id, type: types[id] ?? 'service', layer: 'logical', name: id, properties: {}, requirementIds: [], decisionIds: [] };
    m.views[0].nodes.push({ id: `nd_${id}`, kind: 'component', componentId: id, position: { x: 0, y: 0 } });
  }
  calls.forEach(([from, to, attrs], i) => {
    m.relations[`r${i}`] = { id: `r${i}`, type: 'calls', from, to, requirementIds: [], ...attrs };
    m.views[0].edges.push({ id: `e${i}`, relationId: `r${i}` });
  });
  return m;
}
const at = (m, viewId, componentId) => failureImpact(m, { viewId, nodeId: m.views.find((v) => v.id === viewId).nodes.find((n) => n.componentId === componentId).id });
const levels = (impact) => Object.fromEntries(impact.levels);

describe('Logical 관계를 따라 번진다', () => {
  it('실패 시 동작에 따라 정도가 다르고, 일부 영향에서 멈춘다', () => {
    const m = logical([
      ['web', 'api', { onFailure: 'propagate' }], ['api', 'db', { onFailure: 'propagate' }],
      ['report', 'db', { onFailure: 'fallback' }], ['admin', 'report', { onFailure: 'propagate' }],
      ['batch', 'db', {}], ['mail', 'db', { mode: 'async' }], ['api', 'cache', { onFailure: 'propagate' }],
    ]);
    const impact = at(m, ROOT, 'db');
    assert.deepEqual(levels(impact), { db: 'down', api: 'blocked', web: 'blocked', report: 'partial', batch: 'maybe', mail: 'partial' });
    assert.deepEqual(impact.rows.map((r) => r.componentId), ['api', 'web', 'batch', 'mail', 'report']);
    assert.ok(!impact.relationIds.has('r3') && !impact.relationIds.has('r6'));
  });

  it('"가능" 뒤로는 심해지지 않고, 더 심한 길이 있으면 그쪽을 따른다', () => {
    assert.equal(levels(at(logical([['web', 'api', { onFailure: 'propagate' }], ['api', 'db', {}]]), ROOT, 'db')).web, 'maybe');
    const two = logical([['web', 'a', { onFailure: 'ignore' }], ['web', 'b', { onFailure: 'propagate' }], ['a', 'db', { onFailure: 'propagate' }], ['b', 'db', { onFailure: 'propagate' }]]);
    assert.equal(levels(at(two, ROOT, 'db')).web, 'blocked');
  });

  it('서로 부르는 관계에서도 끝나고, 큐가 멈추면 받는 쪽도 일부 영향이다', () => {
    const loop = logical([['a', 'b', { onFailure: 'propagate' }], ['b', 'a', { onFailure: 'propagate' }]]);
    assert.deepEqual(levels(at(loop, ROOT, 'a')), { a: 'down', b: 'blocked' });
    const q = logical([['order', 'q', { mode: 'async', onFailure: 'queue_retry' }], ['q', 'mailer', { mode: 'async' }]], { q: 'queue' });
    assert.deepEqual(levels(at(q, ROOT, 'q')), { q: 'down', order: 'partial', mailer: 'partial' });
  });

  it('아무도 부르지 않으면 영향이 없고, 캔버스에서 지운 관계는 따르지 않는다', () => {
    const m = logical([['web', 'api', { onFailure: 'propagate' }]]);
    assert.deepEqual(at(m, ROOT, 'web').rows, []);
    m.views[0].edges = [];
    assert.deepEqual(at(m, ROOT, 'api').rows, []);
  });

  it('내부 구성의 컴포넌트는 주인과 이어진다', () => {
    const m = logical([['web', 'api', { onFailure: 'propagate' }]]);
    m.components.part = { ...m.components.api, id: 'part', name: '접수' };
    m.views.push({ id: 'view_in', name: '내부', kind: 'logical', ownerComponentId: 'api', nodes: [{ id: 'nd_part', kind: 'component', componentId: 'part', position: { x: 0, y: 0 } }], edges: [] });
    assert.deepEqual(levels(at(m, ROOT, 'api')), { api: 'down', part: 'down', web: 'blocked' });
    assert.deepEqual(levels(at(m, 'view_in', 'part')), { part: 'down', api: 'maybe', web: 'maybe' });
    assert.equal(at(m, 'view_in', 'part').origin.name, 'api › 접수');
  });

  it('멈춘 컴포넌트가 나오는 흐름을 준다', () => {
    const m = logical([['web', 'api', {}]]);
    m.flows = { f: { id: 'f', name: '조회', participantIds: ['web', 'api'] }, g: { id: 'g', name: '다른 흐름', participantIds: ['web'] } };
    assert.deepEqual(at(m, ROOT, 'api').flows, [{ id: 'f', name: '조회' }]);
  });
});

describe('배치안에서 Logical까지 잇는다', () => {
  it('VM 두 대 중 하나가 멈추면 일부 영향이고, 부르는 쪽으로 번지지 않는다', () => {
    const impact = at(sample.baseModel(), DEP, 'cmp_vm_1');
    assert.deepEqual(levels(impact), { cmp_vm_1: 'down', cmp_vm_query_1: 'down', cmp_query: 'partial', cmp_vm_lb: 'partial' });
    assert.match(impact.rows.find((r) => r.componentId === 'cmp_query').reason, /1곳이 남아/);
  });

  it('한 대뿐인 VM이 멈추면 Logical도 멈춘다', () => {
    const l = levels(at(sample.baseModel(), DEP, 'cmp_vm_batch'));
    assert.equal(l.cmp_settle, 'down');
    assert.equal(l.cmp_query, undefined);
  });

  it('LB가 멈추면 뒤쪽에 요청이 닿지 않는다', () => {
    const l = levels(at(sample.baseModel(), DEP, 'cmp_vm_lb'));
    assert.equal(l.cmp_vm_query_1, 'maybe');
    assert.equal(l.cmp_query, 'maybe');
    assert.equal(l.cmp_client, 'maybe');
  });

  it('AZ가 멈추면 그 안의 RDS와 그것을 쓰는 곳까지, EKS가 멈추면 K8s 워크로드까지 이어진다', () => {
    const m = sample.baseModel();
    // Multi-AZ면 다른 AZ로 넘어가므로 일부 영향이고 부르는 쪽으로 번지지 않는다
    assert.deepEqual(levels(at(m, AWS, 'cmp_az_c')), { cmp_az_c: 'down', cmp_subnet_c_0: 'down', cmp_subnet_c_1: 'down', cmp_subnet_c_2: 'down', cmp_rds: 'partial', cmp_db: 'partial' });
    assert.equal(levels(at(m, AWS, 'cmp_vpc')).cmp_db, 'down');
    m.components.cmp_rds.properties.multiAz = false;
    const az = levels(at(m, AWS, 'cmp_az_c'));
    assert.equal(az.cmp_rds, 'down');
    assert.equal(az.cmp_db, 'down');
    assert.equal(az.cmp_query, 'maybe');
    assert.equal(levels(at(m, AWS, 'cmp_az_a')).cmp_db, undefined);
    const eks = levels(at(m, AWS, 'cmp_eks'));
    assert.equal(eks.cmp_workload, 'down');
    assert.equal(eks.cmp_query, 'down');
    assert.equal(eks.cmp_alb, 'blocked');
  });

  it('다른 배치안의 구현체는 남은 곳으로 세지 않고, 표시하지도 않는다', () => {
    const l = levels(at(sample.baseModel(), K8S, 'cmp_workload'));
    assert.equal(l.cmp_query, 'down');
    assert.equal(l.cmp_vm_query_1, undefined);
    assert.equal(l.cmp_hpa, undefined);
  });

  it('메모·그룹·운영 설계 노드는 계산하지 않는다', () => {
    const m = sample.model();
    assert.equal(at(m, 'view_dep_ops', 'cmp_prom'), null);
    assert.equal(failureImpact(m, { viewId: 'view_none', nodeId: 'x' }), null);
  });
});
