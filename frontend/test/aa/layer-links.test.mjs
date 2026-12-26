// 레이어 연결 계산: 고른 컴포넌트의 짝, 실행 위치, 연결 현황표
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { counterpartNodes, flowsWith, layerCoverage, layerSpots, linkedLogicalIds } from '../../lib/aa/layer-links.ts';
import { deploymentViewSummary, setClusterRef } from '../../lib/aa/model-ops.ts';

const require = createRequire(import.meta.url);
const sample = require('../../../backend/lib/aa/templates/sample-migration.js');

const DEP = 'view_dep_migration', AWS = 'view_aws_migration', K8S = 'view_k8s_migration';
const component = (id, type, layer = 'logical') => ({ id, type, layer, name: id, properties: {}, requirementIds: [], decisionIds: [] });
const nodeOf = (m, viewId, componentId) => m.views.find((v) => v.id === viewId).nodes.find((n) => n.componentId === componentId).id;
function model() {
  const m = structuredClone(sample.baseModel());
  m.components.cmp_mail = component('cmp_mail', 'external');
  m.flows = { flw_1: { id: 'flw_1', name: '조회', participantIds: ['cmp_client', 'cmp_query'], outcomes: [], requirementIds: [], mermaid: '' } };
  return m;
}

describe('고른 노드와 짝', () => {
  it('Logical은 자신, 구현체는 구현 대상, 컨테이너는 아무것도 가리키지 않는다', () => {
    const m = model();
    assert.deepEqual(linkedLogicalIds(m, 'view_logical', [nodeOf(m, 'view_logical', 'cmp_query')]), ['cmp_query']);
    assert.deepEqual(linkedLogicalIds(m, DEP, [nodeOf(m, DEP, 'cmp_vm_query_1'), nodeOf(m, DEP, 'cmp_vm_query_2')]), ['cmp_query']);
    assert.deepEqual(linkedLogicalIds(m, DEP, [nodeOf(m, DEP, 'cmp_vm_1')]), []);
    assert.deepEqual(linkedLogicalIds(m, 'view_none', ['x']), []);
  });

  it('View마다 짝 노드를 모두 찾고, AWS에서는 EKS가 K8s 워크로드의 짝이다', () => {
    const m = model();
    assert.deepEqual(counterpartNodes(m, DEP, ['cmp_query']).sort(), [nodeOf(m, DEP, 'cmp_vm_query_1'), nodeOf(m, DEP, 'cmp_vm_query_2')].sort());
    assert.deepEqual(counterpartNodes(m, K8S, ['cmp_query']), [nodeOf(m, K8S, 'cmp_workload')]);
    assert.deepEqual(counterpartNodes(m, AWS, ['cmp_query']), [nodeOf(m, AWS, 'cmp_eks')]);
    assert.deepEqual(counterpartNodes(m, 'view_logical', ['cmp_query']), [nodeOf(m, 'view_logical', 'cmp_query')]);
    assert.deepEqual(counterpartNodes(m, K8S, ['cmp_settle']), []);
    assert.deepEqual(counterpartNodes(m, DEP, []), []);
  });

  it('구현체가 없으면 참조 노드가 짝이다', () => {
    const m = model();
    m.views.find((v) => v.id === K8S).nodes.push({ id: 'nd_ref', kind: 'component', componentId: 'cmp_mail', position: { x: 0, y: 0 } });
    assert.deepEqual(counterpartNodes(m, K8S, ['cmp_mail']), ['nd_ref']);
  });
});

it('레이어별 위치는 K8s에서 도는 컴포넌트의 EKS를 AWS로 알려 준다. 연결을 풀면 빠진다', () => {
  const m = model();
  const layers = (x) => layerSpots(x, 'cmp_query').map((s) => s.layer).sort();
  assert.deepEqual(layers(m), ['aws', 'deployment', 'deployment', 'kubernetes']);
  assert.match(layerSpots(m, 'cmp_query').find((s) => s.layer === 'aws').label, /목표 EKS/);
  assert.deepEqual(layers(setClusterRef(m, K8S, undefined)), ['deployment', 'deployment', 'kubernetes']);
  assert.deepEqual(flowsWith(m, 'cmp_query'), [{ id: 'flw_1', name: '조회' }]);
  assert.deepEqual(flowsWith(m, 'cmp_db'), []);
});

describe('연결 현황', () => {
  it('외부 시스템을 빼고 세며, EKS에 연결된 K8s는 AWS와 한 벌이다', () => {
    const { plans, rows, total, placed } = layerCoverage(model());
    assert.deepEqual(plans.map((p) => [p.label, p.done]), [['Deployment · 현재 · VM', 2], ['AWS + K8s · 목표 · EKS', 2]]);
    assert.equal(total, 4);
    assert.equal(placed, 3);
    assert.equal(rows.length, 5);
    assert.equal(rows.find((r) => r.id === 'cmp_mail').external, true);
    assert.deepEqual(rows.find((r) => r.id === 'cmp_query').spots.map((s) => s.length), [2, 1]);
  });

  it('연결되지 않은 K8s View는 따로, 보이지 않는 레이어는 제외, 운영 설계만 있는 배치안은 제외', () => {
    const m = setClusterRef(model(), K8S, undefined);
    assert.equal(layerCoverage(m).plans.length, 3);
    assert.deepEqual(layerCoverage(m, ['deployment']).plans.map((p) => p.key), [DEP]);
    assert.equal(layerCoverage(m, ['deployment']).placed, 2);
    m.components.cmp_ci = component('cmp_ci', 'ops.ci', 'ops');
    m.views.push({ id: 'view_dep_ops', kind: 'deployment', name: 'Deployment', variant: '운영', edges: [], nodes: [{ id: 'nd_ci', kind: 'component', componentId: 'cmp_ci', position: { x: 0, y: 0 } }] });
    assert.equal(layerCoverage(m).plans.length, 3);
  });

  it('배치안 요약의 "구현 안 된 Logical"에도 외부 시스템이 없다', () => {
    assert.deepEqual(deploymentViewSummary(model(), DEP).unrealizedLogical.sort(), ['Web Client', '조회 DB'].sort());
  });
});
