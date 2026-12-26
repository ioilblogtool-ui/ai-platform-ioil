// 내부 구성(Drill-down): 만들기·지우기·놓을 수 있는 것·집계. 이름·주인 규칙은 서버(detail-views.js)와 같아야 한다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as dv from '../../lib/aa/detail-views.ts';
import * as ops from '../../lib/aa/model-ops.ts';
import { counterpartNodes, flowsWith, layerCoverage, linkedLogicalIds } from '../../lib/aa/layer-links.ts';
import { toFlow } from '../../lib/aa/graph-mapper.ts';
import { flowHighlight } from '../../lib/aa/flow-ops.ts';
import { computeTrace } from '../../lib/aa/trace.ts';
import { logicalTrustSets } from '../../lib/aa/boundary.ts';

const require = createRequire(import.meta.url);
const server = require('../../../backend/lib/aa/detail-views.js');
const { validateModel } = require('../../../backend/lib/aa/architecture-validator.js');
const registry = require('../../../backend/lib/aa/type-registry.json');

let seq = 0;
const newId = (p) => `${p}_t${++seq}`;
const at = { x: 0, y: 0 };
const REQ = '11111111-1111-4111-8111-111111111111';

/** 주문 API(안: 접수·규칙, 밖: 주문 DB)와 주문 DB, 외부 결제. 배치안의 프로세스가 주문 API를 구현한다 */
function sample() {
  let model = { schemaVersion: 1, components: {}, relations: {}, flows: {}, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] };
  const add = (viewId, type, name) => {
    const r = ops.addComponent(model, viewId, type, registry, at, newId);
    model = ops.updateComponentText(r.model, r.componentId, 'name', name);
    return r;
  };
  const link = (viewId, a, b) => { model = ops.connect(model, viewId, a, b, {}, newId).model; };
  const api = add('view_logical', 'service', '주문 API');
  const db = add('view_logical', 'database', '주문 DB');
  const pay = add('view_logical', 'external', '결제사');
  link('view_logical', api.nodeId, db.nodeId);
  const made = ops.addDetailView(model, api.componentId, newId);
  model = made.model;
  const detail = made.viewId;
  const intake = add(detail, 'service', '접수');
  const rule = add(detail, 'service', '규칙');
  link(detail, intake.nodeId, rule.nodeId);
  const ref = ops.addReferenceNode(model, detail, db.componentId, registry, at, newId);
  model = ref.model;
  link(detail, rule.nodeId, ref.nodeId);
  const dep = ops.addDeploymentView(model, '운영', newId);
  model = dep.model;
  const proc = add(dep.viewId, 'dep.process', '주문 프로세스');
  model = ops.setRealizes(model, registry, proc.componentId, api.componentId, true, newId);
  model.components[intake.componentId].requirementIds = [REQ];
  model.flows = { fl_1: { id: 'fl_1', name: '접수 흐름', participantIds: [intake.componentId, rule.componentId], outcomes: [], sourceText: '', requirementIds: [] } };
  return { model, detail, dep: dep.viewId, api, db, pay, intake, rule, refNode: ref.nodeId, proc };
}
const errors = (m) => validateModel({ ...m, flows: {} }).errors;

describe('내부 구성 만들기', () => {
  it('저장 규칙을 지키고, 서버와 같은 이름·주인을 낸다', () => {
    const { model, detail, api, intake, rule } = sample();
    assert.deepEqual(errors(model), []);
    const view = ops.getView(model, detail);
    assert.equal(dv.viewTitle(model, view), '주문 API 내부 구성');
    for (const v of model.views) assert.equal(dv.viewTitle(model, v), server.viewTitle(model, v));
    assert.deepEqual([...dv.innerOwners(model)], [...server.innerOwners(model)]);
    assert.deepEqual(dv.innerOwners(model), new Map([[intake.componentId, api.componentId], [rule.componentId, api.componentId]]));
    assert.equal(dv.componentPath(model, intake.componentId), '주문 API › 접수');
    assert.equal(dv.componentPath(model, api.componentId), '주문 API');
  });

  it('하나만 만들고, 내부 컴포넌트와 배포 컴포넌트에는 만들지 않는다', () => {
    const { model, detail, api, intake, proc } = sample();
    assert.deepEqual(ops.addDetailView(model, api.componentId, newId), { model, viewId: detail });
    assert.deepEqual(ops.addDetailView(model, intake.componentId, newId), { model, viewId: null });
    assert.deepEqual(ops.addDetailView(model, proc.componentId, newId), { model, viewId: null });
  });

  it('자기 자신과 내부 컴포넌트는 다른 곳에 놓을 수 없다', () => {
    const { model, detail, api, pay, intake, db } = sample();
    const names = (viewId) => ops.referenceCandidates(model, viewId, registry).map((c) => c.componentId);
    assert.deepEqual(names(detail), [pay.componentId]);
    assert.ok(!names('view_logical').includes(intake.componentId));
    assert.equal(ops.addReferenceNode(model, detail, api.componentId, registry, at, newId).nodeId, null);
    assert.equal(ops.addReferenceNode(model, 'view_logical', intake.componentId, registry, at, newId).nodeId, null);
    const other = ops.addDetailView(model, pay.componentId, newId);
    assert.deepEqual(ops.referenceCandidates(other.model, other.viewId, registry).map((c) => c.componentId).sort(), [api.componentId, db.componentId].sort());
  });

  it('가져오기의 같은 이름 후보도 같은 규칙이다', () => {
    const { model, detail, api, intake } = sample();
    const preview = { nodes: [{ mermaidId: 'a', label: '주문 API' }, { mermaidId: 'b', label: '접수' }] };
    assert.deepEqual(ops.importCandidates(model, preview), { a: [api.componentId], b: [] });
    assert.deepEqual(ops.importCandidates(model, preview, detail), { a: [], b: [intake.componentId] });
  });
});

describe('내부 구성 지우기', () => {
  it('주인을 지우면 내부 구성과 안의 컴포넌트·흐름까지 지우고 바깥은 남긴다', () => {
    const { model, api, db, pay, proc } = sample();
    const sum = ops.deleteSummary(model, 'view_logical', [api.nodeId]);
    assert.deepEqual([sum.componentCount, sum.detailCount, sum.innerCount, sum.keepsDetail, sum.flowsUnderTwo], [1, 1, 2, true, ['접수 흐름']]);
    assert.equal(sum.relationCount, Object.keys(model.relations).length);
    const next = ops.removeNodes(model, 'view_logical', [api.nodeId], { deleteComponents: true });
    assert.deepEqual(Object.keys(next.components).sort(), [db.componentId, pay.componentId, proc.componentId].sort());
    assert.deepEqual([Object.keys(next.relations), next.flows, next.views.filter(dv.isDetailView)], [[], {}, []]);
    assert.deepEqual(errors(next), []);
  });

  it('주인은 Logical에서 노드만 뺄 수 없다', () => {
    const { model, api, db } = sample();
    assert.equal(ops.removeNodes(model, 'view_logical', [api.nodeId], { deleteComponents: false }), model);
    const next = ops.removeNodes(model, 'view_logical', [db.nodeId], { deleteComponents: false });
    assert.deepEqual(errors(next), []);
  });

  it('내부 구성만 지우면 주인과 바깥 컴포넌트는 남는다', () => {
    const { model, detail, api, db, pay, proc } = sample();
    assert.deepEqual(ops.detailSummary(model, detail), { components: 2, relations: 2, requirementIds: [REQ], flowCount: 1, flowsUnderTwo: ['접수 흐름'] });
    const next = ops.removeDetailView(model, detail);
    assert.deepEqual(Object.keys(next.components).sort(), [api.componentId, db.componentId, pay.componentId, proc.componentId].sort());
    assert.equal(ops.removeDetailView(model, 'view_logical'), model);
  });

  it('주인을 복제해도 내부 구성은 하나다', () => {
    const { model, api } = sample();
    const next = ops.duplicateNodes(model, 'view_logical', [api.nodeId], newId).model;
    assert.equal(next.views.filter(dv.isDetailView).length, 1);
    assert.deepEqual(errors(next), []);
  });
});

it('눌러서 넣는 노드는 서로 가리지 않는다', () => {
  const { model, detail } = sample();
  assert.deepEqual(ops.clearSpot(model, detail, { x: 10, y: 0 }), { x: 10, y: 96 });
  assert.deepEqual(ops.clearSpot(model, detail, { x: 400, y: 0 }), { x: 400, y: 0 });
});

describe('내부 구성: 집계와 표시', () => {
  it('배포는 주인만 센다', () => {
    const { model, dep, api, db, pay } = sample();
    const cov = layerCoverage(model, ['deployment']);
    assert.deepEqual([cov.placed, cov.total], [1, 2]);
    assert.deepEqual(cov.rows.map((r) => r.id).sort(), [api.componentId, db.componentId, pay.componentId].sort());
    const sum = ops.deploymentViewSummary(model, dep);
    assert.deepEqual([sum.realizedLogical, sum.unrealizedLogical], [1, ['주문 DB']]);
  });

  it('내부 컴포넌트를 고르고 나오면 주인이 골라진다', () => {
    const { model, detail, api, intake, refNode, db } = sample();
    assert.deepEqual(linkedLogicalIds(model, detail, [intake.nodeId]), [api.componentId]);
    assert.deepEqual(linkedLogicalIds(model, detail, [refNode]), [db.componentId]);
    assert.deepEqual(counterpartNodes(model, 'view_logical', [api.componentId]), [api.nodeId]);
    assert.deepEqual(flowsWith(model, api.componentId).map((f) => f.id), ['fl_1']);
  });

  it('노드에 안의 개수와 바깥 표시가 붙고, 흐름 강조는 주인까지 간다', () => {
    const { model, detail, api, db, intake } = sample();
    const root = new Map(toFlow(model, 'view_logical').nodes.map((n) => [n.id, n.data]));
    assert.equal(root.get(api.nodeId).innerCount, 2);
    assert.ok(!('innerCount' in root.get(db.nodeId)) && !('outside' in root.get(db.nodeId)));
    const inside = toFlow(model, detail).nodes.filter((n) => n.data.outside).map((n) => n.data.componentId);
    assert.deepEqual(inside, [db.componentId]);
    const lit = flowHighlight(model, 'fl_1').componentIds;
    assert.ok(lit.has(api.componentId) && lit.has(intake.componentId) && !lit.has(db.componentId));
  });

  it('요구사항 연결은 이은 컴포넌트에 남고 어디 안인지 보인다', () => {
    const { model, api, intake } = sample();
    const t = computeTrace({ id: REQ, kind: 'fr' }, model);
    assert.deepEqual(t.components.map((c) => [c.name, c.nodeId]), [['주문 API › 접수', intake.nodeId]]);
    assert.deepEqual(model.components[api.componentId].requirementIds, []);
  });

  it('내부 컴포넌트의 경계는 주인을 따른다', () => {
    const { model, dep, api, intake, proc } = sample();
    const placed = ops.addComponent(model, dep, 'dep.zone', registry, at, newId);
    const zoned = placed.model;
    zoned.components[placed.componentId].properties.trust = 'private';
    zoned.views.find((v) => v.id === dep).nodes.find((n) => n.id === proc.nodeId).parentId = placed.nodeId;
    const trust = logicalTrustSets(zoned, dep);
    assert.deepEqual([...trust.get(api.componentId)], ['private']);
    assert.deepEqual(trust.get(intake.componentId), trust.get(api.componentId));
  });
});
