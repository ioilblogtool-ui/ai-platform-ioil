// 배치안 비교와 결정 기록: 설계에 적힌 값만 계산하고, 저장한 값이 낡았는지 알고, 연결을 안전하게 바꾼다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { blankOption, comparablePlans, DECISION_LIMITS, defaultPair, factRows, factsOutdated, planFacts, planOption, refreshFacts } from '../../lib/aa/compare-plans.ts';
import { decisionsFor, linkedComponents, replacedBy } from '../../lib/aa/decision-format.ts';
import { groupChanges } from '../../lib/aa/compare-format.ts';
import { removeRequirementRefs, setDecisionLink } from '../../lib/aa/model-ops.ts';
import { inventorySheets } from '../../lib/aa/inventory.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const { LIMITS } = require('../../../backend/lib/aa/decision-rules.js');
const sample = require('../../../backend/lib/aa/templates/sample-migration.js');
const VM = 'view_dep_migration', AWS = 'view_aws_migration';
const D1 = '11111111-1111-4111-8111-111111111111', D2 = '22222222-2222-4222-8222-222222222222';
const facts = (m, id) => Object.fromEntries(planFacts(m, id, { registry }).map((f) => [f.label, f.value]));
const decision = (id, code, over = {}) => ({ id, code, title: `${code} 제목`, status: 'accepted', context: '', options: [], decision: '이유', consequences: '', basisRevision: 1, supersedesId: null, decidedAt: '2026-12-27T00:00:00Z', createdAt: '', updatedAt: '', ...over });

describe('배치안 비교', () => {
  it('운영 설계만 그린 배치안은 빼고, 지금 보던 안을 앞에 둔다', () => {
    const m = sample.baseModel();
    assert.deepEqual(comparablePlans(m).map((p) => [p.viewId, p.kind]), [[VM, 'Deployment'], [AWS, 'AWS']]);
    assert.deepEqual(defaultPair(m, AWS), [AWS, VM]);
    assert.deepEqual(defaultPair(m, 'view_logical'), [VM, AWS]);
    assert.deepEqual(comparablePlans(m, ['deployment']).map((p) => p.viewId), [VM]);
  });

  it('서버는 적은 사양만 더하고, 적지 않은 대수는 따로 알린다', () => {
    const m = sample.baseModel();
    assert.equal(facts(m, VM)['CPU·메모리 합계'], '사양을 적지 않음');
    Object.assign(m.components.cmp_vm_1.properties ??= {}, { cpu: 4, memoryGb: 16, count: 3 });
    const f = facts(m, VM);
    assert.match(f['CPU·메모리 합계'], /^12 vCPU · 48 GiB · 대수를 적지 않은 \d+개 제외$/);
    assert.match(f['서버'], /^VM 3대 \(대수를 적지 않은 \d+개 제외\)$/);
    m.components.cmp_vm_2.properties = { count: 2 };
    assert.match(facts(m, VM)['CPU·메모리 합계'], /사양을 적지 않은 2대 제외/);
    const aws = facts(m, AWS);
    assert.match(aws['관리형 서비스'], /공유 조회 RDS/);
    assert.equal(aws['서버'], 'Pod 3개 · 그린 서버 없음');
  });

  it('실행 위치가 없는 컴포넌트를 이름으로 알리고, 항목과 순서가 모든 안에서 같다', () => {
    const m = sample.baseModel();
    const labels = (id) => planFacts(m, id).map((f) => f.label);
    assert.deepEqual(labels(VM), labels(AWS));
    m.components.cmp_new = { id: 'cmp_new', type: 'service', layer: 'logical', name: '새 서비스', properties: {}, requirementIds: [], decisionIds: [] };
    m.views.find((v) => v.id === 'view_logical').nodes.push({ id: 'nd_new', kind: 'component', componentId: 'cmp_new', position: { x: 0, y: 0 } });
    assert.match(facts(m, VM)['실행 위치'], /없음: .*새 서비스/);
    assert.deepEqual(planFacts(m, 'view_gone'), []);
  });

  it('한 대뿐인 구성은 그 배치안의 것만 센다', () => {
    const m = sample.baseModel();
    const process = Object.values(m.components).find((c) => c.type === 'dep.process');
    process.properties = { ...process.properties, instances: 1 };
    const before = facts(m, AWS)['한 대뿐인 구성'];
    assert.match(facts(m, VM)['한 대뿐인 구성'], /위험|미기재/);
    process.properties.instances = 5;
    assert.equal(facts(m, AWS)['한 대뿐인 구성'], before);
  });

  it('이름이 아무리 많고 길어도 서버 한도를 넘지 않는다. 화면과 서버의 한도가 같다', () => {
    const m = sample.baseModel();
    for (const c of Object.values(m.components)) { c.technology = `${c.id}-${'가'.repeat(110)}`; c.name = `${c.id}-${'나'.repeat(110)}`; }
    for (const id of [VM, AWS]) for (const f of planFacts(m, id, { registry })) assert.ok(f.value.length <= LIMITS.factValue && f.label.length <= LIMITS.factLabel, `${f.label} ${f.value.length}`);
    assert.ok(planFacts(m, VM).length <= LIMITS.facts);
    for (const [key, value] of Object.entries(DECISION_LIMITS)) assert.equal(value, LIMITS[key], key);
  });

  it('설계가 바뀌면 낡은 것을 알고, 직접 적은 값은 두고 다시 계산한다', () => {
    const m = sample.baseModel();
    const options = [{ ...planOption(m, VM, { registry }), pros: '익숙함' }, blankOption('현행 유지')];
    assert.equal(options[0].name, '현재 · VM');
    assert.equal(factsOutdated(options, m, { registry }), false);
    assert.equal(factRows(options).every((r) => r.values[1] === '' && !r.same), true);
    const next = structuredClone(m);
    next.components.cmp_vm_1.properties = { cpu: 8, memoryGb: 32, count: 9 };
    assert.equal(factsOutdated(options, next, { registry }), true);
    const fresh = refreshFacts(options, next, { registry });
    assert.equal(fresh[0].pros, '익숙함');
    assert.equal(factsOutdated(fresh, next, { registry }), false);
    // 지운 배치안의 값은 남긴다
    next.views = next.views.filter((v) => v.id !== VM);
    assert.equal(factsOutdated(options, next, { registry }), false);
    assert.deepEqual(refreshFacts(options, next, { registry }), options);
  });
});

describe('결정 연결', () => {
  const id = Object.keys(sample.baseModel().components).find((k) => sample.baseModel().components[k].layer === 'logical');
  it('연결하고 떼며, 같은 상태면 모델을 그대로 돌려준다', () => {
    const m = sample.baseModel();
    const on = setDecisionLink(m, id, D1, true);
    assert.deepEqual(on.components[id].decisionIds, [D1]);
    assert.deepEqual(linkedComponents(on, D1).map((c) => c.id), [id]);
    assert.equal(setDecisionLink(on, id, D1, true), on);
    assert.deepEqual(setDecisionLink(on, id, D1, false).components[id].decisionIds, []);
    assert.equal(setDecisionLink(m, 'cmp_none', D1, true), m);
  });
  it('서버가 뺀 결정만 정리하고 요구사항 연결은 두며, 요구사항에서 결정을 찾는다', () => {
    let m = setDecisionLink(setDecisionLink(sample.baseModel(), id, D1, true), id, D2, true);
    m.components[id].requirementIds = [D1];
    m = removeRequirementRefs(m, [{ path: `components.${id}.decisionIds`, removedIds: [D1.toUpperCase()] }]);
    assert.deepEqual([m.components[id].decisionIds, m.components[id].requirementIds], [[D2], [D1]]);
    assert.deepEqual(decisionsFor([id], m, [decision(D1, 'ADR-001'), decision(D2, 'ADR-002')]).map((d) => d.code), ['ADR-002']);
  });
  it('제안만으로는 대체되지 않는다', () => {
    assert.equal(replacedBy([decision(D2, 'ADR-002', { supersedesId: D1, status: 'proposed' })], D1), undefined);
    assert.equal(replacedBy([decision(D2, 'ADR-002', { supersedesId: D1 })], D1).code, 'ADR-002');
  });
  it('Excel과 버전 비교에 나온다', () => {
    const m = setDecisionLink(sample.baseModel(), id, D1, true);
    m.components[id].requirementIds = [D2];
    const req = { id: D2, code: 'NFR-001', kind: 'nfr', title: 'x', priority: 'must', status: 'active' };
    const d = decision(D1, 'ADR-001', { options: [{ ...blankOption('EKS'), chosen: true, effort: 'high', cons: '교육' }, blankOption('VM')] });
    const sheets = Object.fromEntries(inventorySheets(m, [req], registry, [d]).map((s) => [s.name, s]));
    const at = (name, title) => sheets[name].rows[0][sheets[name].columns.findIndex((c) => c.title === title)];
    assert.equal(at('요구사항 추적', '설계 결정'), 'ADR-001 ADR-001 제목');
    assert.deepEqual([at('결정 기록', '고른 안'), at('결정 기록', '상태'), at('결정 기록', '채택일'), at('결정 기록', '컴포넌트')], ['EKS', '채택', '2026-12-27', m.components[id].name]);
    assert.equal(at('결정 기록', '비교한 대안'), '[EKS] 선택\n전환 난이도: 높음\n단점: 교육\n\n[VM]');
    const [group] = groupChanges([{ kind: 'component.decisions', componentId: id, name: 'API', added: ['ADR-001'], removed: [], viewIds: [] }]);
    assert.deepEqual([group.key, group.items[0].text, group.items[0].detail], ['links', 'API · 결정 기록', '+ ADR-001']);
  });
});
