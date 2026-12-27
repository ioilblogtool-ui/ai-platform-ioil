// 설계 점검 규칙: 위험과 미기재를 나누고, 근거가 없으면 말하지 않는다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { designChecks, relationEdge } from '../../lib/aa/design-check.ts';

const require = createRequire(import.meta.url);
const migration = require('../../../backend/lib/aa/templates/sample-migration.js');

const comp = (id, type, properties = {}, layer = 'logical') => ({ id, type, layer, name: id, properties, requirementIds: [], decisionIds: [] });
const rel = (id, from, to, extra = {}) => ({ id, type: 'calls', from, to, protocol: 'HTTPS', mode: 'sync', requirementIds: [], ...extra });
const node = (componentId, parent) => ({ id: `n_${componentId}`, kind: 'component', componentId, position: { x: 0, y: 0 }, ...(parent ? { parentId: `n_${parent}` } : {}) });
/** logical: 컴포넌트와 호출, dep: [컴포넌트, 부모 id][] */
function model(components, relations = [], dep = null) {
  const drawn = relations.filter((r) => r.type === 'calls');
  return {
    schemaVersion: 1, components: Object.fromEntries(components.map((c) => [c.id, c])), relations: Object.fromEntries(relations.map((r) => [r.id, r])),
    views: [
      { id: 'view_logical', kind: 'logical', name: 'Logical', nodes: components.filter((c) => c.layer === 'logical').map((c) => node(c.id)), edges: drawn.map((r) => ({ id: `e_${r.id}`, relationId: r.id })) },
      ...(dep ? [{ id: 'view_dep', kind: 'deployment', name: '운영', variant: '운영', nodes: dep.map(([id, parent]) => node(id, parent)), edges: [] }] : []),
    ],
  };
}
const found = (m, rule, options) => designChecks(m, options).filter((i) => i.rule === rule).map((i) => [i.level, i.title]);
const runs = (id, target) => rel(`r_${id}`, id, target, { type: 'realizes' });

describe('한 대뿐인 구성', () => {
  const on = (process, dep = [['p']], extra = []) => model([comp('api', 'service'), comp('p', 'dep.process', process, 'deployment'), ...extra], [runs('p', 'api')], dep);
  it('1대로 적은 것은 위험, 적지 않은 것은 미기재, 두 대면 없음', () => {
    assert.deepEqual(found(on({ instances: 1 }), 'spof'), [['risk', 'api']]);
    assert.deepEqual(found(on({}), 'spof'), [['blank', 'api']]);
    assert.deepEqual(found(on({ instances: 2 }), 'spof'), []);
  });
  it('VM 대수를 곱하고, 여러 개라도 VM 한 대에 몰려 있으면 알린다', () => {
    const vm = (count) => comp('vm', 'dep.vm', { count }, 'deployment');
    assert.deepEqual(found(on({ instances: 1 }, [['vm'], ['p', 'vm']], [vm(2)]), 'spof'), []);
    const crowded = designChecks(on({ instances: 3 }, [['vm'], ['p', 'vm']], [vm(1)])).filter((i) => i.rule === 'spof');
    assert.equal(crowded.length, 1);
    assert.match(crowded[0].message, /VM 한 대\(vm\)/);
  });
  it('개발·스테이징 환경, 화면, 외부 시스템, 정해진 시각에 도는 작업은 보지 않는다', () => {
    const env = (stage) => comp('env', 'dep.environment', { stage }, 'deployment');
    assert.deepEqual(found(on({ instances: 1 }, [['env'], ['p', 'env']], [env('dev')]), 'spof'), []);
    assert.deepEqual(found(on({ instances: 1 }, [['env'], ['p', 'env']], [env('prod')]), 'spof'), [['risk', 'api']]);
    for (const c of [comp('api', 'client'), comp('api', 'external'), comp('api', 'worker', { trigger: 'schedule' })]) {
      assert.deepEqual(found(model([c, comp('p', 'dep.process', { instances: 1 }, 'deployment')], [runs('p', 'api')], [['p']]), 'spof'), [], c.type);
    }
  });
  it('HPA가 붙은 워크로드는 최소 개수로 센다', () => {
    const m = migration.baseModel();
    const workload = Object.values(m.components).find((c) => c.type === 'k8s.deployment');
    workload.properties.replicas = 1;
    const hit = () => designChecks(m).some((i) => i.id.startsWith('spof:cmp_query:'));
    assert.equal(hit(), false);
    Object.values(m.components).find((c) => c.type === 'k8s.hpa').properties.min = 1;
    assert.equal(hit(), true);
  });
  it('기타 AWS 서비스에 연결하면 배치 누락이 사라지고, 대수는 따지지 않는다', () => {
    const rules = (linked) => {
      const m = model([comp('cache', 'cache'), comp('ec', 'aws.service', { service: 'ElastiCache' }, 'aws')], linked ? [runs('ec', 'cache')] : [], [['ec']]);
      Object.assign(m.views[1], { id: 'view_aws', kind: 'aws' });
      return designChecks(m).filter((i) => i.title === 'cache').map((i) => i.rule);
    };
    assert.deepEqual(rules(false), ['placement']);
    assert.deepEqual(rules(true), []);
  });
  it('DB 고가용성 none과 브로커 복제 수 1을 알린다', () => {
    assert.deepEqual(found(model([comp('db', 'database', { ha: 'none' }), comp('mq', 'data.broker', { replication: 1 }), comp('ok', 'database', { ha: 'replica' }), comp('빈칸', 'database')]), 'spof'), [['risk', 'db'], ['risk', 'mq']]);
  });
});

describe('인증·암호화', () => {
  const one = (extra) => found(model([comp('a', 'service'), comp('b', 'service')], [rel('r', 'a', 'b', extra)]), 'auth');
  it('개인·민감 데이터가 오갈 때만 본다', () => {
    assert.deepEqual(one({}), []);
    assert.deepEqual(one({ dataClass: 'internal', credential: 'none' }), []);
    assert.deepEqual(one({ dataClass: 'personal' }), [['blank', 'a → b']]);
    assert.deepEqual(one({ dataClass: 'sensitive', credential: 'none' }), [['risk', 'a → b']]);
    assert.deepEqual(one({ dataClass: 'personal', credential: 'mtls' }), []);
    assert.deepEqual(one({ dataClass: 'personal', credential: 'mtls', protocol: 'HTTP' }), [['risk', 'a → b']]);
  });
  it('신뢰 경계를 넘는 호출도 본다', () => {
    const zone = (id, trust) => comp(id, 'dep.zone', { trust }, 'deployment'), p = (id) => comp(id, 'dep.process', { instances: 2 }, 'deployment');
    const m = (trust) => model([comp('a', 'service'), comp('b', 'service'), zone('z1', 'dmz'), zone('z2', trust), p('pa'), p('pb')], [rel('r', 'a', 'b'), runs('pa', 'a'), runs('pb', 'b')], [['z1'], ['z2'], ['pa', 'z1'], ['pb', 'z2']]);
    assert.deepEqual(found(m('internal'), 'auth', { baseViewId: 'view_dep' }), [['blank', 'a → b']]);
    assert.deepEqual(found(m('dmz'), 'auth', { baseViewId: 'view_dep' }), []);
  });
});

describe('timeout', () => {
  const chain = (first, second) => designChecks(model([comp('화면', 'client'), comp('api', 'service'), comp('db', 'database')], [rel('r1', '화면', 'api', first), rel('r2', 'api', 'db', second)])).filter((i) => i.rule === 'timeout');
  it('동기 호출에 없으면 미기재. 화면에서 시작하거나 기다리지 않는 호출은 뺀다', () => {
    assert.deepEqual(chain({}, {}).map((i) => [i.level, i.title]), [['blank', 'api → db']]);
    assert.deepEqual(chain({}, { mode: 'async' }), []);
    assert.deepEqual(chain({}, { protocol: 'Kafka' }), []);
  });
  it('뒤의 호출이 재시도까지 더 오래 걸릴 수 있으면 위험', () => {
    const hit = chain({ timeoutMs: 3000 }, { timeoutMs: 2000, retry: { max: 1, backoff: 'fixed' } });
    assert.equal(hit.length, 1);
    assert.equal(hit[0].level, 'risk');
    assert.match(hit[0].message, /3초만 기다리는데.*재시도까지 4초/);
    assert.deepEqual(chain({ timeoutMs: 4000 }, { timeoutMs: 2000, retry: { max: 1, backoff: 'fixed' } }), []);
  });
});

describe('AI 모델 대체 경로', () => {
  const m = (extra, second = []) => model([comp('gw', 'ai.gateway'), comp('m1', 'ai.model'), comp('m2', 'ai.model')], [rel('r', 'gw', 'm1', { timeoutMs: 1, ...extra }), ...second]);
  it('모델이 하나뿐일 때 실패 시 동작을 본다', () => {
    assert.deepEqual(found(m({}), 'model'), [['blank', 'gw → m1']]);
    assert.deepEqual(found(m({ onFailure: 'propagate' }), 'model'), [['risk', 'gw → m1']]);
    assert.deepEqual(found(m({ onFailure: 'fallback' }), 'model'), []);
    assert.deepEqual(found(m({}, [rel('r2', 'gw', 'm2')]), 'model'), []);
  });
});

describe('배치 누락', () => {
  it('배치안이 없으면 한 줄, 있으면 어디에도 없는 컴포넌트가 위험', () => {
    assert.deepEqual(found(model([comp('a', 'service'), comp('b', 'service'), comp('밖', 'external')]), 'placement'), [['blank', '배치안 없음']]);
    const m = model([comp('a', 'service'), comp('b', 'service'), comp('화면', 'client'), comp('밖', 'external'), comp('p', 'dep.process', { instances: 2 }, 'deployment')], [runs('p', 'a')], [['p']]);
    assert.deepEqual(found(m, 'placement'), [['risk', 'b'], ['blank', '화면']]);
    assert.deepEqual(found(model([]), 'placement'), []);
  });
  it('서버가 준 배치 경고를 함께 보이고, 지운 노드의 경고는 버린다', () => {
    const m = model([comp('a', 'service'), comp('p', 'dep.process', { instances: 2 }, 'deployment')], [runs('p', 'a')], [['p']]);
    const w = (nodeId) => ({ rule: 'V11', path: '', message: 'Process는 VM 또는 Platform 안에 두세요.', viewId: 'view_dep', nodeId });
    assert.deepEqual(found(m, 'placement', { placementWarnings: [w('n_p'), w('n_gone')] }), [['risk', 'p']]);
  });
});

describe('요구사항 미대응', () => {
  const req = (id, priority = 'should', status = 'active') => ({ id, code: id, title: '제목', priority, status });
  it('컴포넌트·관계·흐름·배포 기준에 연결하지 않은 것만', () => {
    const m = model([{ ...comp('a', 'service'), requirementIds: ['R1'] }, comp('b', 'service')], [rel('r', 'a', 'b', { requirementIds: ['R2'] })], []);
    m.flows = { f: { id: 'f', name: 'f', participantIds: [], outcomes: [], mermaid: '', requirementIds: ['R3'] } };
    m.views[1].strategy = { gates: [{ requirementIds: ['R4'] }] };
    const all = ['r1', 'R2', 'R3', 'R4'].map((id) => req(id));
    assert.deepEqual(found(m, 'requirement', { requirements: [...all, req('R5'), req('R6', 'must'), req('R7', 'must', 'deprecated')] }), [['risk', 'R6 제목'], ['blank', 'R5 제목']]);
  });
  it('불러오지 못했으면 점검하지 않는다', () => {
    assert.deepEqual(found(model([comp('a', 'service')]), 'requirement', { requirements: null }), []);
  });
});

it('점검은 모델을 바꾸지 않고, 같은 문제의 id는 그대로다', () => {
  const m = migration.baseModel(), before = structuredClone(m);
  const ids = designChecks(m).map((i) => i.id);
  assert.deepEqual(m, before);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(designChecks(structuredClone(m)).map((i) => i.id), ids);
});

it('관계를 지금 View에서 먼저 찾는다', () => {
  const m = model([comp('a', 'service'), comp('b', 'service')], [rel('r', 'a', 'b')]);
  m.views.push({ ...structuredClone(m.views[0]), id: 'view_in', ownerComponentId: 'a' });
  assert.deepEqual(relationEdge(m, 'r', 'view_in'), { viewId: 'view_in', edgeId: 'e_r', nodeIds: ['n_a', 'n_b'] });
  assert.equal(relationEdge(m, 'r', 'view_dep').viewId, 'view_logical');
  assert.equal(relationEdge(m, 'none', 'view_logical'), null);
});
