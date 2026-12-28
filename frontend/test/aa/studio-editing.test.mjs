// 편집 편의: Ctrl+K 찾기, 여러 개 한꺼번에 고치기, 발표 모드의 장 순서
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { applyBulk, bulkErrors, bulkTarget, changedCount, linkRequirements, sharedProperties, sharedValue } from '../../lib/aa/bulk-edit.ts';
import { neighbours, presentPages } from '../../lib/aa/present.ts';
import { findQuick, quickItems } from '../../lib/aa/quick-find.ts';

const registry = createRequire(import.meta.url)('../../../backend/lib/aa/type-registry.json');

function design() {
  const c = (id, type, name, more = {}) => [id, { id, type, layer: registry.types[type].layer, name, properties: {}, requirementIds: [], decisionIds: [], ...more }];
  const n = (cid, more = {}) => ({ id: `nd_${cid}`, kind: 'component', componentId: cid, position: { x: 0, y: 0 }, ...more });
  const calls = (id, from, to, more = {}) => [id, { id, type: 'calls', from, to, requirementIds: [], ...more }];
  return {
    schemaVersion: 1,
    components: Object.fromEntries([
      c('web', 'client', '주문 화면'), c('api', 'service', '주문 API', { technology: 'Spring Boot' }), c('pay', 'service', '결제 API', { technology: 'Node.js' }),
      c('db', 'database', '주문 DB', { technology: 'PostgreSQL' }), c('vm', 'dep.vm', '업무 VM'), c('proc', 'dep.process', '주문 프로세스'), c('proc2', 'dep.process', '결제 프로세스'),
      c('inner', 'service', '접수'), c('eks', 'aws.eks', '클러스터'),
    ]),
    relations: Object.fromEntries([
      calls('r1', 'web', 'api', { protocol: 'HTTPS', label: '주문 등록' }), calls('r2', 'api', 'db', { protocol: 'JDBC', retry: { max: 2, backoff: 'fixed' } }), calls('r3', 'api', 'pay'),
      calls('r4', 'proc', 'proc2'), ['r5', { id: 'r5', type: 'realizes', from: 'proc', to: 'api', requirementIds: [] }],
    ]),
    flows: { flw_1: { id: 'flw_1', name: '주문 접수', endpoint: { method: 'POST', path: '/orders' }, participantIds: ['web', 'api'], outcomes: [], requirementIds: [], mermaid: '' } },
    views: [
      { id: 'view_aws', kind: 'aws', name: 'AWS', variant: '목표', nodes: [n('eks')], edges: [] },
      { id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [n('web'), n('api'), n('pay'), n('db'), { id: 'nd_note', kind: 'note', text: '결제는\n다음 달부터', position: { x: 0, y: 0 } }], edges: [{ id: 'e1', relationId: 'r1' }, { id: 'e2', relationId: 'r2' }, { id: 'e3', relationId: 'r3' }] },
      { id: 'view_dep', kind: 'deployment', name: '현재', variant: '현재', nodes: [n('vm', { width: 300, height: 200 }), n('proc', { parentId: 'nd_vm' }), n('proc2')], edges: [{ id: 'e4', relationId: 'r4' }] },
      { id: 'view_empty', kind: 'deployment', name: '빈 안', variant: '빈 안', nodes: [], edges: [] },
      { id: 'view_in', kind: 'logical', name: '내부', ownerComponentId: 'api', nodes: [n('inner'), { ...n('api'), id: 'nd_api_in' }], edges: [] },
    ],
  };
}
const freeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') freeze(v); }); return Object.freeze(o); };

describe('찾기', () => {
  const items = quickItems(design(), 'view_logical', { registry, actions: [{ id: 'present', label: '발표 모드', words: '프레젠테이션' }] });
  const labels = (q) => findQuick(items, q).items.map((i) => i.label);

  it('이름이 맞는 것을 먼저, 지금 화면에 있는 것을 먼저 보인다', () => {
    const found = findQuick(items, '주문 API').items;
    assert.deepEqual(found.slice(0, 2).map((i) => i.target), [{ type: 'node', viewId: 'view_logical', nodeId: 'nd_api' }, { type: 'node', viewId: 'view_in', nodeId: 'nd_api_in' }]);
    assert.ok(found.some((i) => i.label === '주문 API → 주문 DB'));
  });
  it('띄어쓰기와 대소문자를 가리지 않고 기술·메모·경로·기능도 찾는다', () => {
    assert.equal(labels('주문api')[0], '주문 API');
    assert.deepEqual(labels('postgresql'), ['주문 DB']);
    assert.ok(labels('postgresql 결제').length === 0);
    assert.deepEqual(labels('다음 달'), ['결제는 다음 달부터']);
    assert.deepEqual(labels('/orders'), ['주문 접수']);
    assert.deepEqual(labels('프레젠'), ['발표 모드']);
    assert.deepEqual(labels('없는 이름'), []);
  });
  it('한 관계는 한 번만, 구현(realizes)처럼 그리지 않는 관계는 넣지 않는다', () => {
    const relations = items.filter((i) => i.kind === 'relation').map((i) => i.target.relationId);
    assert.deepEqual([...relations].sort(), ['r1', 'r2', 'r3', 'r4']);
  });
  it('담고 있는 상자의 이름을 함께 보여 같은 이름을 구별한다', () => {
    assert.match(findQuick(items, '주문 프로세스').items[0].hint, / · Deployment · 현재 · 업무 VM$/);
    assert.ok(!findQuick(items, '결제 프로세스').items[0].hint.includes('업무 VM'));
  });
  it('검색어가 없으면 옮겨 갈 화면과 기능만, 지금 화면은 뺀다', () => {
    const start = findQuick(items, '  ').items;
    assert.ok(start.every((i) => ['view', 'flow', 'action'].includes(i.kind) && !i.here));
    assert.ok(start.some((i) => i.label === '주문 API 내부 구성') && start.some((i) => i.label === 'Deployment · 현재'));
  });
  it('개수를 넘으면 잘라 보이고 전체 수를 알린다. AWS·K8s를 끄면 그 화면의 것은 찾지 않는다', () => {
    const r = findQuick(items, 'a', 2);
    assert.equal(r.items.length, 2);
    assert.ok(r.total > 2);
    assert.equal(findQuick(quickItems(design(), 'view_logical', { registry, infra: false }), '클러스터').total, 0);
  });
});

describe('한꺼번에 고치기', () => {
  it('고른 노드와 선에서 컴포넌트와 호출 관계만 고른다', () => {
    const m = design();
    m.relations.r3.type = 'protects';
    assert.deepEqual(bulkTarget(m, 'view_logical', ['nd_api', 'nd_note', 'nd_db'], ['e1', 'e3']), { componentIds: ['api', 'db'], relationIds: ['r1'] });
  });
  it('모든 유형이 가진 같은 규칙의 속성만 보인다', () => {
    const m = design(), keys = (ids) => sharedProperties(m, registry, ids).map((d) => d.key);
    assert.deepEqual(keys(['api', 'pay']), registry.types.service.properties.map((d) => d.key));
    const mixed = keys(['api', 'db']);
    for (const key of mixed) assert.ok(registry.types.service.properties.some((d) => d.key === key) && registry.types.database.properties.some((d) => d.key === key));
    const fake = { ...registry, types: { service: { properties: [{ key: 'a', type: 'number', max: 3 }, { key: 'b', type: 'string' }] }, database: { properties: [{ key: 'a', type: 'number', max: 5 }, { key: 'b', type: 'string' }] } } };
    assert.deepEqual(sharedProperties(m, fake, ['api', 'db']).map((d) => d.key), ['b']);
    assert.deepEqual(sharedProperties(m, registry, []), []);
  });
  it('적은 칸만 바꾸고 원본은 그대로 둔다. 빈 글자는 값을 비운다', () => {
    const m = freeze(design()), target = { componentIds: ['api', 'pay'], relationIds: ['r1', 'r2', 'r3'] };
    const next = applyBulk(m, registry, target, { technology: 'Spring Boot', relation: { credential: 'jwt-bearer', timeoutMs: '3000' } });
    assert.deepEqual([next.components.api.technology, next.components.pay.technology, next.components.db.technology], ['Spring Boot', 'Spring Boot', 'PostgreSQL']);
    assert.deepEqual([next.relations.r1.timeoutMs, next.relations.r1.protocol, next.relations.r3.credential], [3000, 'HTTPS', 'jwt-bearer']);
    assert.equal(changedCount(m, next), 4);   // 주문 API의 기술은 이미 같다
    const cleared = applyBulk(next, registry, target, { technology: '' });
    assert.ok(!('technology' in cleared.components.api) && !('technology' in cleared.components.pay));
    assert.equal(applyBulk(m, registry, target, {}), m);
  });
  it('재시도 방식은 횟수가 있는 연결만 바꾸고, 횟수와 함께 적으면 모두 바꾼다', () => {
    const m = design(), target = { componentIds: [], relationIds: ['r1', 'r2'] };
    const only = applyBulk(m, registry, target, { relation: { retryBackoff: 'exponential' } });
    assert.deepEqual([only.relations.r1.retry, only.relations.r2.retry], [undefined, { max: 2, backoff: 'exponential' }]);
    const both = applyBulk(m, registry, target, { relation: { retryBackoff: 'exponential', retryMax: '3' } });
    assert.deepEqual([both.relations.r1.retry, both.relations.r2.retry], [{ max: 3, backoff: 'exponential' }, { max: 3, backoff: 'exponential' }]);
  });
  it('틀린 칸이 하나라도 있으면 아무것도 바꾸지 않는다', () => {
    const m = design(), changes = { technology: 'Go', relation: { timeoutMs: '-1' } };
    assert.deepEqual(Object.keys(bulkErrors([], changes)), ['relation:timeoutMs']);
    assert.equal(applyBulk(m, registry, { componentIds: ['api'], relationIds: ['r1'] }, changes), m);
  });
  it('요구사항을 모두에 잇고 모두에서 뗀다', () => {
    const m = design();
    m.components.api.requirementIds = ['q1'];
    const on = linkRequirements(m, 'components', ['api', 'pay'], 'q1', true);
    assert.deepEqual([on.components.api.requirementIds, on.components.pay.requirementIds], [['q1'], ['q1']]);
    assert.deepEqual(linkRequirements(on, 'components', ['api', 'pay'], 'q1', false).components.api.requirementIds, []);
  });
  it('값이 모두 같은지 여러 값인지 알린다', () => {
    assert.deepEqual([sharedValue(['a', 'a']), sharedValue(['a', '']), sharedValue([])], [{ value: 'a' }, { mixed: 2 }, { value: '' }]);
  });
});

describe('발표 모드', () => {
  it('Logical, 내부 구성, 배치안, AWS, API Flow 순서이고 빈 화면은 뺀다', () => {
    assert.deepEqual(presentPages(design()).map((p) => p.label), ['Logical', '주문 API 내부 구성', 'Deployment · 현재', 'AWS · 목표', 'API Flow · 주문 접수']);
    assert.ok(!presentPages(design(), { infra: false }).some((p) => p.id === 'view_aws'));
  });
  it('누른 상자와 한 번에 이어진 이웃만 남긴다', () => {
    const m = design(), logical = m.views[1], dep = m.views[2];
    const web = neighbours(m, logical, 'nd_web');
    assert.deepEqual([[...web.componentIds].sort(), [...web.relationIds]], [['api', 'web'], ['r1']]);
    // 상자를 누르면 안에 든 것의 이웃까지, 이웃을 담은 상자도 함께
    assert.deepEqual([...neighbours(m, dep, 'nd_vm').componentIds].sort(), ['proc', 'proc2', 'vm']);
    assert.deepEqual([...neighbours(m, dep, 'nd_proc2').componentIds].sort(), ['proc', 'proc2', 'vm']);
    assert.equal(neighbours(m, logical, 'nd_note'), null);
  });
});
