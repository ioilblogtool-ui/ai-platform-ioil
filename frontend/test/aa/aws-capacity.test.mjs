import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { boxTotals, instanceSpec, specLines } from '../../lib/aa/aws-capacity.ts';
import { toFlow } from '../../lib/aa/graph-mapper.ts';
import { layerSpots } from '../../lib/aa/layer-links.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const { baseModel } = require('../../../backend/lib/aa/templates/sample-migration.js');
const VIEW = 'view_aws_migration';

function withMachines() {
  const m = baseModel();
  const view = m.views.find((v) => v.id === VIEW);
  const add = (key, type, parent, properties) => {
    m.components[`cmp_${key}`] = { id: `cmp_${key}`, type, layer: 'aws', name: key, properties, requirementIds: [], decisionIds: [] };
    view.nodes.push({ id: `nd_${key}`, kind: 'component', componentId: `cmp_${key}`, position: { x: 20, y: 40 }, parentId: parent });
  };
  add('workers_a', 'aws.nodegroup', 'nd_subnet_a_1', { instanceType: 'm6i.2xlarge', count: 2 });
  add('workers_c', 'aws.nodegroup', 'nd_subnet_c_1', { instanceType: 'm6i.2xlarge', count: 2 });
  add('batch', 'aws.ec2', 'nd_subnet_c_1', { instanceType: 'r6i.large', count: 1 });
  return { m, view };
}

test('규격 이름에서 vCPU·메모리를 계산하고, 모르는 규격은 비워 둔다', () => {
  assert.deepEqual(instanceSpec('m6i.xlarge'), { cpu: 4, memoryGb: 16 });
  assert.deepEqual(instanceSpec(' R7g.2XLARGE '), { cpu: 8, memoryGb: 64 });
  assert.deepEqual(instanceSpec('c7i-flex.large'), { cpu: 2, memoryGb: 4 });
  for (const unknown of ['t3.large', 'c5n.large', 'm4.large', 'm5.metal', 'p5.48xlarge', 'db.r6i.large', '', undefined, 3]) assert.equal(instanceSpec(unknown), null, String(unknown));
});

test('노드 사양은 직접 적은 값이 먼저고, 규격만 있으면 1대로 보고, 아무것도 없으면 비운다', () => {
  assert.deepEqual(specLines({ type: 'aws.nodegroup', properties: { instanceType: 'm6i.2xlarge', count: 3 } }), ['m6i.2xlarge × 3', '24 vCPU · 96 GiB']);
  assert.deepEqual(specLines({ type: 'aws.ec2', properties: { instanceType: 't3.large', cpu: 2, memoryGb: 8, os: 'Windows' } }), ['t3.large × 1', '2 vCPU · 8 GiB', 'Windows']);
  assert.deepEqual(specLines({ type: 'aws.ec2', properties: {} }), []);
  assert.deepEqual(specLines({ type: 'aws.nodegroup', properties: { count: 1 } }), ['1대']);
  assert.deepEqual(specLines({ type: 'aws.rds', properties: { engine: 'PostgreSQL', role: 'standby', multiAz: true } }), ['PostgreSQL', '대기 DB · Multi-AZ']);
  assert.deepEqual(specLines({ type: 'service', properties: {} }), []);
});

test('AZ·VPC 상자에 안쪽 자원의 합계가 나온다', () => {
  const { m, view } = withMachines();
  const totals = boxTotals(m, view);
  assert.equal(totals.get('nd_az_a'), '노드 2 · 16 vCPU · 64 GiB');
  assert.equal(totals.get('nd_az_c'), '노드 2 · EC2 1 · 18 vCPU · 80 GiB');
  assert.equal(totals.get('nd_vpc'), '노드 4 · EC2 1 · 34 vCPU · 144 GiB');
  assert.equal(totals.has('nd_subnet_a_1'), false);
  assert.equal(boxTotals(baseModel(), view).size, 0);
});

test('사양을 모르는 자원이 있으면 모자란 합계를 보이지 않는다', () => {
  const { m, view } = withMachines();
  m.components.cmp_batch.properties = { instanceType: 't3.large', count: 1 };
  assert.equal(boxTotals(m, view).get('nd_az_c'), '노드 2 · EC2 1 · 일부 사양 미입력');
  assert.equal(boxTotals(m, view).get('nd_az_a'), '노드 2 · 16 vCPU · 64 GiB');
});

test('캔버스 노드에 사양과 합계가 실린다', () => {
  const { m } = withMachines();
  const { nodes } = toFlow(m, VIEW);
  assert.deepEqual(nodes.find((n) => n.id === 'nd_workers_a').data.specs, ['m6i.2xlarge × 2', '16 vCPU · 64 GiB']);
  assert.equal(nodes.find((n) => n.id === 'nd_vpc').data.summary, '노드 4 · EC2 1 · 34 vCPU · 144 GiB');
});

test('EC2가 구현하는 Logical 컴포넌트의 위치에 대수가 나온다', () => {
  const { m } = withMachines();
  m.relations.rel_batch = { id: 'rel_batch', type: 'realizes', from: 'cmp_batch', to: 'cmp_settle', requirementIds: [] };
  assert.match(layerSpots(m, 'cmp_settle').find((s) => s.layer === 'aws').label, /private-app \/ batch ×1/);
});

test('AWS 타입은 모두 화면 아이콘이 있다', async () => {
  const { TYPE_FALLBACK } = await import('../../components/aa/studio/palette-meta.ts');
  for (const type of Object.keys(registry.types).filter((t) => t.startsWith('aws.'))) assert.equal(TYPE_FALLBACK[type]?.category, 'aws', type);
});

test('VM·프로세스·K8s 노드에 수량과 사양이 나오고, 적지 않은 값은 만들지 않는다', () => {
  assert.deepEqual(specLines({ type: 'dep.vm', properties: { cpu: 4, memoryGb: 16, count: 3, os: 'RHEL 9' } }), ['4 vCPU · 16 GiB × 3대', 'RHEL 9']);
  assert.deepEqual(specLines({ type: 'dep.vm', properties: { cpu: 4 } }), ['4 vCPU']);
  assert.deepEqual(specLines({ type: 'dep.vm', properties: { count: 2 } }), ['2대']);
  assert.deepEqual(specLines({ type: 'dep.vm', properties: {} }), []);
  assert.deepEqual(specLines({ type: 'dep.process', properties: { instances: 2 } }), ['2개 실행']);
  assert.deepEqual(specLines({ type: 'k8s.deployment', properties: { replicas: 3, cpuRequest: '500m', memoryRequest: '512Mi' } }), ['복제 3 · 500m · 512Mi']);
  assert.deepEqual(specLines({ type: 'k8s.deployment', properties: {} }), []);
  assert.deepEqual(specLines({ type: 'k8s.hpa', properties: { min: 3, max: 10, targetCPU: 70 } }), ['복제 3~10 · CPU 70%']);
});

test('VM 상자에는 자기 사양, 환경·구역 상자에는 VM 합계가 나온다', () => {
  const m = baseModel();
  const view = m.views.find((v) => v.id === 'view_dep_migration');
  m.components.cmp_zone = { id: 'cmp_zone', type: 'dep.zone', layer: 'deployment', name: '내부망', properties: { trust: 'internal' }, requirementIds: [], decisionIds: [] };
  view.nodes.push({ id: 'nd_zone', kind: 'component', componentId: 'cmp_zone', position: { x: 200, y: -60 }, width: 800, height: 500 });
  for (const key of ['nd_vm_1', 'nd_vm_2']) view.nodes.find((n) => n.id === key).parentId = 'nd_zone';
  assert.equal(boxTotals(m, view).get('nd_zone'), 'VM 대수 미입력');   // 적지 않은 대수를 1대로 세지 않는다
  assert.equal(boxTotals(m, view).has('nd_vm_1'), false);
  m.components.cmp_vm_1.properties = { cpu: 4, memoryGb: 16, count: 3 };
  assert.equal(boxTotals(m, view).get('nd_vm_1'), '4 vCPU · 16 GiB × 3대');
  assert.equal(boxTotals(m, view).get('nd_zone'), 'VM 3 · 일부 대수 미입력');
  m.components.cmp_vm_2.properties = { count: 1 };
  assert.equal(boxTotals(m, view).get('nd_zone'), 'VM 4 · 일부 사양 미입력');
  m.components.cmp_vm_2.properties = { cpu: 2, memoryGb: 8, count: 1 };
  assert.equal(boxTotals(m, view).get('nd_zone'), 'VM 4 · 14 vCPU · 56 GiB');
});
