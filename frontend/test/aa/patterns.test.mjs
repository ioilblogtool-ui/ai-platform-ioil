// 참조 패턴: 파일 자체의 규칙과, 설계에 넣는 함수(insertPattern)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { detailTargets, insertPattern, reusableComponents, viewLimitError } from '../../lib/aa/pattern-ops.ts';
import { layoutProblems } from '../../lib/aa/auto-layout.ts';
import { typeMeta } from '../../components/aa/studio/palette-meta.ts';
import { designChecks } from '../../lib/aa/design-check.ts';

const require = createRequire(import.meta.url);
const { PATTERNS } = require('../../../backend/lib/aa/patterns.js');
const { validateModel, REGISTRY } = require('../../../backend/lib/aa/architecture-validator.js');

const ids = () => { let n = 0; return (prefix) => `${prefix}_t${String(++n).padStart(8, '0')}`; };
const empty = () => ({ schemaVersion: 1, components: {}, relations: {}, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] });
const byId = (id) => PATTERNS.find((p) => p.patternId === id);
const all = (p, extra = {}) => ({ viewIds: p.modelFragment.views.map((v) => v.id), targetViewId: null, reuse: true, note: true, requirementIds: {}, ...extra });
const cmp = (id, type, name) => ({ id, type, layer: 'logical', name, properties: {}, requirementIds: [], decisionIds: [] });
/** 최상위 Logical에 컴포넌트를 하나씩 놓은 설계 */
const withRoot = (...list) => ({ ...empty(), components: Object.fromEntries(list.map((c) => [c.id, c])),
  views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: list.map((c, i) => ({ id: `nd_${c.id}`, kind: 'component', componentId: c.id, position: { x: i * 320, y: 0 } })), edges: [] }] });
const OWNER = 'cmp_owner';
const insert = (model, p, extra, newId = ids()) => {
  const r = insertPattern(model, p, all(p, extra), REGISTRY, newId);
  assert.ok(!r.error, r.error);
  return r;
};
const clean = (model) => {
  const { errors, warnings } = validateModel(model);
  assert.deepEqual([errors, warnings], [[], []]);
  for (const v of model.views) assert.deepEqual(layoutProblems(model, v.id, REGISTRY), { overlaps: [], outside: [] }, v.id);
};

describe('패턴 파일', () => {
  it('앞의 호출이 뒤의 호출보다 먼저 끊기지 않는다', () => {
    for (const p of PATTERNS) {
      const late = designChecks(p.modelFragment).filter((i) => i.rule === 'timeout' && i.level === 'risk');
      assert.deepEqual(late.map((i) => `${i.title}: ${i.message}`), [], p.patternId);
    }
    // 이어서 부르는 호출은 합계로 본다 (점검은 하나씩만 견준다)
    const total = (r) => r.timeoutMs * (1 + (r.retry?.max ?? 0));
    const gateway = byId('llm-gateway').modelFragment.relations, rag = byId('rag').modelFragment.relations;
    assert.ok(total(gateway.rel_gateway_primary) + total(gateway.rel_gateway_backup) < gateway.rel_app_gateway.timeoutMs);
    assert.ok(total(rag.rel_api_retriever) + total(rag.rel_api_model) < rag.rel_web_api.timeoutMs);
  });

  it('패턴 9종이 있고 patternId와 순서가 겹치지 않는다', () => {
    assert.deepEqual(PATTERNS.map((p) => p.patternId), ['three-tier', 'event-outbox', 'llm-gateway', 'rag', 'agent-mcp', 'eks-multi-az', 'llm-gateway-inner', 'rag-hybrid-inner', 'agent-approval-inner']);
    assert.equal(new Set(PATTERNS.map((p) => p.order)).size, PATTERNS.length);
  });
  for (const p of PATTERNS) {
    it(`${p.patternId}: 필수 항목이 있고, 조각이 저장 검증을 경고 없이 통과하고, 겹치지 않는다`, () => {
      assert.ok(Number.isInteger(p.version) && p.version > 0 && p.minRegistryVersion <= REGISTRY.version);
      for (const key of ['name', 'summary', 'purpose', 'category']) assert.ok(p[key].trim(), key);
      for (const key of ['prerequisites', 'pros', 'cons', 'alternatives', 'failures', 'requirements', 'checklist']) assert.ok(p[key].length, key);
      assert.equal(p.modelFragment.views[0].kind, p.viewType);
      // 내부용은 Logical만, 어울리는 주인의 타입이 레지스트리에 있다
      if (p.innerOf) assert.ok(p.viewType === 'logical' && p.innerOf.length && p.innerOf.every((t) => REGISTRY.types[t]?.layer === 'logical'));
      clean(p.modelFragment);
      const known = new Set([...Object.keys(p.modelFragment.components), ...Object.keys(p.modelFragment.relations)]);
      assert.equal(new Set(p.requirements.map((r) => r.key)).size, p.requirements.length);
      for (const r of p.requirements) {
        assert.ok(r.title.length <= 120 && r.target && r.metric && ['must', 'should', 'could'].includes(r.priority));
        assert.ok(['availability', 'performance', 'scalability', 'security', 'operability', 'cost', 'other'].includes(r.category));
        assert.ok(r.appliesTo.length && r.appliesTo.every((id) => known.has(id)), r.key);
      }
    });
    it(`${p.patternId}: 빈 설계에도, 이미 넣은 설계 옆에도 들어간다`, () => {
      const newId = ids();
      const ownerId = p.innerOf ? OWNER : null;
      const start = p.innerOf ? withRoot(cmp(OWNER, p.innerOf[0], '주인')) : empty();
      const first = insert(start, p, { ownerId }, newId);
      clean(first.model);
      const second = insert(first.model, p, { ownerId, reuse: false, viewIds: [] }, newId);
      clean(second.model);
      const kept = new Set(first.model.views.flatMap((v) => v.nodes.map((n) => JSON.stringify(n))));
      const now = new Set(second.model.views.flatMap((v) => v.nodes.map((n) => JSON.stringify(n))));
      for (const n of kept) assert.ok(now.has(n), '있던 노드가 바뀌었다');
    });
  }
});

describe('내부 구성에 넣기', () => {
  const gateway = byId('llm-gateway'), inner = byId('llm-gateway-inner');
  const start = () => withRoot(cmp(OWNER, 'ai.gateway', 'LLM Gateway'), cmp('cmp_model', 'ai.model', '기본 모델'), cmp('cmp_other', 'service', '다른 서비스'), cmp('cmp_ext', 'external', '바깥'));

  it('내부 구성을 만들어 그 안에만 그리고, 최상위 Logical은 그대로 둔다', () => {
    const model = start();
    const r = insert(model, inner, { ownerId: OWNER });
    const view = r.model.views.find((v) => v.id === r.viewId);
    assert.equal(view.ownerComponentId, OWNER);
    assert.deepEqual(r.model.views[0], model.views[0]);
    assert.ok(view.nodes.length >= Object.keys(inner.modelFragment.components).length);
    // 최상위의 같은 이름 컴포넌트에 잇는다
    assert.ok(view.nodes.some((n) => n.componentId === 'cmp_model'));
    clean(r.model);
    // 한 번 더 넣으면 있던 내부 구성을 쓴다
    const again = insert(r.model, inner, { ownerId: OWNER, reuse: false }, (() => { const next = ids(); return (x) => next(x).replace('_t', '_u'); })());
    assert.equal(again.viewId, r.viewId);
    assert.equal(again.model.views.length, r.model.views.length);
    clean(again.model);
  });
  it('주인 자신과 다른 내부 구성의 컴포넌트에는 잇지 않는다', () => {
    const model = start();
    assert.ok([...reusableComponents(model, gateway).values()].some((c) => c.id === OWNER));
    assert.ok(![...reusableComponents(model, gateway, OWNER).values()].some((c) => c.id === OWNER));
    const elsewhere = insert(model, inner, { ownerId: 'cmp_other', reuse: false }).model;
    const own = new Set(Object.keys(elsewhere.components).filter((id) => !model.components[id]));
    assert.ok(![...reusableComponents(elsewhere, inner, OWNER).values()].some((c) => own.has(c.id)));
    assert.ok([...reusableComponents(elsewhere, inner, 'cmp_other').values()].some((c) => own.has(c.id)));
  });
  it('내부용 패턴은 주인이 있어야 하고, 외부 시스템이나 안쪽 컴포넌트는 주인이 될 수 없다', () => {
    assert.match(insertPattern(start(), inner, all(inner), REGISTRY, ids()).error, /내부 구성에 넣습니다/);
    const r = insert(start(), inner, { ownerId: OWNER });
    const child = Object.keys(r.model.components).find((id) => !start().components[id]);
    assert.ok(insertPattern(r.model, inner, all(inner, { ownerId: child }), REGISTRY, ids()).error);
    assert.deepEqual(detailTargets(r.model, inner.innerOf).map((t) => [t.id, t.fits]), [[OWNER, true], ['cmp_model', false], ['cmp_other', false]]);
  });
});

describe('insertPattern', () => {
  const rag = byId('rag'), eks = byId('eks-multi-az');

  it('입력 모델과 패턴 원본을 바꾸지 않는다', () => {
    const model = empty(), before = JSON.stringify([model, rag]);
    insert(model, rag);
    assert.equal(JSON.stringify([model, rag]), before);
  });
  it('이름과 종류가 같은 컴포넌트에 이어 붙이고, 끄면 새로 만든다', () => {
    const model = empty();
    model.components.cmp_mine = { id: 'cmp_mine', type: 'client', layer: 'logical', name: '질문  화면', technology: 'React', properties: {}, requirementIds: [], decisionIds: [] };
    model.views[0].nodes.push({ id: 'nd_mine', kind: 'component', componentId: 'cmp_mine', position: { x: 40, y: 80 } });
    assert.deepEqual([...reusableComponents(model, rag).keys()], ['cmp_web']);
    const on = insert(model, rag);
    assert.equal(on.summary.reused, 1);
    assert.equal(on.model.components.cmp_mine.technology, 'React');
    assert.ok(Object.values(on.model.relations).some((r) => r.from === 'cmp_mine'));
    clean(on.model);
    assert.equal(insert(model, rag, { reuse: false }).summary.reused, 0);
    model.components.cmp_mine.type = 'service';
    assert.equal(reusableComponents(model, rag).size, 0);
  });
  it('모두 이어 붙이면 노드와 관계와 빈 묶음을 다시 만들지 않는다', () => {
    const newId = ids();
    const again = insert(insert(empty(), rag, {}, newId).model, rag, { note: false }, newId);
    assert.deepEqual([again.summary.newComponents, again.summary.newNodes, again.summary.newRelations, again.summary.newGroups], [0, 0, 0, 0]);
    clean(again.model);
  });
  it('고른 NFR만 해당 컴포넌트에 연결한다', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const { model } = insert(empty(), rag, { requirementIds: { acl: id } });
    assert.deepEqual(Object.values(model.components).filter((c) => c.requirementIds.includes(id)).map((c) => c.name).sort(), ['문서 검색', '문서 벡터']);
  });
  it('점검 항목 메모는 고를 수 있고 저장 한도 안이다', () => {
    const notes = (r) => r.model.views.flatMap((v) => v.nodes).filter((n) => n.kind === 'note');
    assert.equal(notes(insert(empty(), rag, { note: false })).length, 0);
    const [note] = notes(insert(empty(), rag));
    assert.ok(note.text.includes(`RAG 패턴 v${rag.version}`) && rag.checklist.every((item) => note.text.includes(item)));
  });
  it('EKS: 고른 View만 만들고 K8s View를 새 EKS에 잇는다', () => {
    const { model, viewId } = insert(empty(), eks, { viewIds: ['view_k8s_prod'] });
    assert.deepEqual(model.views.map((v) => v.kind), ['logical', 'aws', 'kubernetes']);
    assert.equal(viewId, model.views[1].id);
    assert.equal(model.components[model.views[2].clusterRef].name, '운영 EKS');
    assert.ok(!Object.values(model.components).some((c) => c.type.startsWith('ops.')));
    clean(model);
  });
  it('EKS: 기존 AWS 배치안 옆에 넣을 수 있고, 새 배치안은 이름이 겹치면 번호를 붙인다', () => {
    const newId = ids();
    const one = insert(empty(), eks, { viewIds: [] }, newId);
    const beside = insert(one.model, eks, { viewIds: [], targetViewId: one.viewId }, newId);
    assert.equal(beside.model.views.filter((v) => v.kind === 'aws').length, 1);
    clean(beside.model);
    const two = insert(one.model, eks, { viewIds: [] }, newId);
    assert.deepEqual(two.model.views.filter((v) => v.kind === 'aws').map((v) => v.variant), ['EKS Multi-AZ', 'EKS Multi-AZ 2']);
  });
  it('View 한도를 넘거나 타입 정보가 오래되면 아무것도 넣지 않는다', () => {
    const model = empty();
    for (let i = 0; i < 3; i++) model.views.push({ id: `view_aws_${i}`, kind: 'aws', name: 'AWS', variant: `안 ${i}`, nodes: [], edges: [] });
    assert.match(viewLimitError(model, 'aws'), /최대 3개/);
    assert.match(insertPattern(model, eks, all(eks), REGISTRY, ids()).error, /최대 3개/);
    assert.match(insertPattern(empty(), rag, all(rag), { ...REGISTRY, version: 6 }, ids()).error, /새로고침/);
    assert.ok(insertPattern(empty(), eks, all(eks, { targetViewId: 'view_gone' }), REGISTRY, ids()).error);
  });
});

describe('타입 레지스트리만 고쳐 추가하기', () => {
  it('화면 아이콘과 분류를 레지스트리에서 읽고, 추천 기술은 비어 있지 않다', () => {
    const registry = { ...REGISTRY, types: { 'ai.new': { iconName: 'search', category: 'ai' } } };
    assert.deepEqual(typeMeta('ai.new', registry), { icon: 'search', category: 'ai' });
    assert.deepEqual(typeMeta('unknown', null), { icon: 'component', category: 'application' });
    for (const [type, d] of Object.entries(REGISTRY.types)) if (d.technologies) assert.ok(d.technologies.length && new Set(d.technologies).size === d.technologies.length, type);
  });
  it('레지스트리의 아이콘 이름은 Icon에 있다', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../components/Icon.tsx', import.meta.url), 'utf8');
    for (const [type, d] of Object.entries(REGISTRY.types)) if (d.iconName) assert.match(source, new RegExp(`^\\s*(['"]?)${d.iconName}\\1\\s*:|[{,]\\s*(['"]?)${d.iconName}\\2\\s*:`, 'm'), `${type}: ${d.iconName}`);
  });
});
