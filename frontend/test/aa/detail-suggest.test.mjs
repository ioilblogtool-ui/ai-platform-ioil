// AI 내부 구성 제안: 고른 것만 조각으로 만들고, 내부 구성에 넣고, 새로 걸리는 점검을 찾는다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { insertSuggestion, layoutPart, newChecks, suggestionPart } from '../../lib/aa/detail-suggest.ts';
import { layoutProblems } from '../../lib/aa/auto-layout.ts';
import { isAiSuggested } from '../../lib/aa/ai-suggestion.ts';

const require = createRequire(import.meta.url);
const { validateModel, REGISTRY } = require('../../../backend/lib/aa/architecture-validator.js');
const ELK = require('elkjs/lib/elk.bundled.js');
const elk = new ELK();
const run = (graph) => elk.layout(graph);

const REQ = 'aaaaaaaa-1111-4111-8111-111111111111';
const ids = (tag = 't') => { let n = 0; return (prefix) => `${prefix}_${tag}${String(++n).padStart(8, '0')}`; };
const cmp = (id, type, name) => ({ id, type, layer: 'logical', name, properties: {}, requirementIds: [], decisionIds: [] });
const start = () => {
  const list = [cmp('cmp_web', 'client', '화면'), cmp('cmp_api', 'service', '주문 API'), cmp('cmp_db', 'database', '주문 DB')];
  return { schemaVersion: 1, components: Object.fromEntries(list.map((c) => [c.id, c])),
    relations: { rel_a: { id: 'rel_a', type: 'calls', from: 'cmp_web', to: 'cmp_api', requirementIds: [] } },
    views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: list.map((c, i) => ({ id: `nd_${c.id}`, kind: 'component', componentId: c.id, position: { x: i * 320, y: 0 } })), edges: [{ id: 'ed_a', relationId: 'rel_a' }] }] };
};
const made = (key, type, name, over) => ({ key, type, name, technology: '', description: '', reason: '', requirementIds: [], ...over });
const link = (from, to, over) => ({ from, to, label: '', protocol: '', mode: 'sync', ...over });
const SUGGESTION = {
  revision: 1, summary: '', assumptions: [], cautions: [], dropped: [], usage: { model: 'x', input: 1, output: 1, costUsd: 0 },
  components: [made('C1', 'service', '접수', { requirementIds: [REQ] }), made('C2', 'worker', '후처리'), made('C3', 'ai.model', '분류 모델')],
  relations: [link('cmp_web', 'C1', { label: '주문', protocol: 'HTTPS' }), link('C1', 'C2', { mode: 'async' }), link('C2', 'cmp_db'), link('C1', 'C3')],
};
const part = (model, keys = ['C1', 'C2', 'C3'], rels = [0, 1, 2, 3], suggestion = SUGGESTION) => suggestionPart(model, 'cmp_api', suggestion, new Set(keys), new Set(rels));
const insert = (model, p, newId = ids()) => { const r = insertSuggestion(model, 'cmp_api', p, REGISTRY, newId); assert.ok(!r.error, r.error); return r; };
const clean = (model) => {
  const { errors, warnings } = validateModel(model);
  assert.deepEqual([errors, warnings], [[], []]);
  for (const v of model.views) assert.deepEqual(layoutProblems(model, v.id, REGISTRY), { overlaps: [], outside: [] }, v.id);
};

describe('AI 내부 구성 제안 넣기', () => {
  it('이웃은 있던 컴포넌트를 그대로 쓰고, 새 컴포넌트에만 AI 제안 표시를 붙인다', async () => {
    const model = start(), chosen = part(model);
    const laid = { ...chosen, part: await layoutPart(chosen.part, REGISTRY, run) };
    const r = insert(model, laid);
    clean(r.model);
    const view = r.model.views.find((v) => v.id === r.viewId);
    assert.equal(view.ownerComponentId, 'cmp_api');
    const drawn = view.nodes.map((n) => r.model.components[n.componentId]);
    assert.deepEqual(drawn.filter((c) => !isAiSuggested(c)).map((c) => c.id).sort(), ['cmp_db', 'cmp_web']);
    assert.deepEqual(drawn.filter(isAiSuggested).map((c) => c.name).sort(), ['분류 모델', '접수', '후처리']);
    assert.deepEqual(drawn.find((c) => c.name === '접수').requirementIds, [REQ]);
    // 있던 컴포넌트·관계·최상위 화면은 바뀌지 않는다
    for (const [id, c] of Object.entries(model.components)) assert.deepEqual(r.model.components[id], c);
    assert.deepEqual(r.model.relations.rel_a, model.relations.rel_a);
    assert.deepEqual(r.model.views[0], model.views[0]);
    assert.equal(r.summary.suggestedFor, '주문 API');
    assert.equal(r.summary.newRelations, 4);
  });
  it('뺀 컴포넌트와 거기에 붙은 관계, 뺀 관계는 들어가지 않는다', () => {
    const model = start();
    const r = insert(model, part(model, ['C1'], [0, 1, 2]));
    assert.equal(r.summary.newComponents, 1);
    assert.deepEqual(Object.values(r.model.relations).filter((x) => !model.relations[x.id]).map((x) => x.from), ['cmp_web']);
    // 쓰이지 않는 이웃은 그리지 않는다
    assert.ok(!r.model.views.at(-1).nodes.some((n) => n.componentId === 'cmp_db'));
    clean(r.model);
    assert.ok(insertSuggestion(model, 'cmp_api', part(model, [], [0]), REGISTRY, ids()).error);
  });
  it('이미 그린 내부 구성에 더하면 있던 것을 옮기거나 두 번 그리지 않는다', () => {
    const first = insert(start(), part(start(), ['C1'], [0]));
    const view = (m) => m.views.find((v) => v.id === first.viewId);
    const oldId = Object.values(first.model.components).find((c) => c.name === '접수').id;
    const more = { ...SUGGESTION, components: [made('C1', 'cache', '중복 확인')], relations: [link(oldId, 'C1'), link('cmp_web', 'C1')] };
    const second = insert(first.model, part(first.model, ['C1'], [0, 1], more), ids('u'));
    for (const n of view(first.model).nodes) assert.deepEqual(view(second.model).nodes.find((x) => x.id === n.id), n);
    assert.equal(view(second.model).nodes.length, view(first.model).nodes.length + 1);
    assert.equal(second.summary.newRelations, 2);
    clean(second.model);
  });
  it('그사이 이웃이 지워졌으면 넣지 않고 알린다', () => {
    const model = start(), chosen = part(model);
    delete model.components.cmp_db;
    model.views[0].nodes.pop();
    assert.match(insertSuggestion(model, 'cmp_api', chosen, REGISTRY, ids()).error, /이어 붙일 컴포넌트가 없습니다/);
  });
  it('넣어서 새로 생기는 점검만 보여 준다', () => {
    const model = start();
    const found = newChecks(model, insert(model, part(model)).model);
    assert.ok(found.some((i) => i.title.includes('분류 모델')));
    assert.deepEqual(newChecks(model, model), []);
  });
  it('정렬이 실패해도 겹치지 않는 자리로 넣는다', async () => {
    const model = start(), chosen = part(model);
    const laid = await layoutPart(chosen.part, REGISTRY, async () => { throw new Error('실패'); });
    assert.deepEqual(laid, chosen.part);
    clean(insert(model, { ...chosen, part: laid }).model);
  });
});
