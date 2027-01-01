// AWS 관리형 타입(NLB·NAT·ElastiCache·MSK, Aurora)과 파일·전문 연계: 사양 글자, 점검, 장애 영향, 비교·전환·Excel, 관계의 주기
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { specLines } from '../../lib/aa/aws-capacity.ts';
import { applyBulk, bulkErrors } from '../../lib/aa/bulk-edit.ts';
import { planFacts } from '../../lib/aa/compare-plans.ts';
import { designChecks } from '../../lib/aa/design-check.ts';
import { buildDraft, draftRows } from '../../lib/aa/draft-views.ts';
import { failureImpact } from '../../lib/aa/failure-impact.ts';
import { relationText } from '../../lib/aa/graph-mapper.ts';
import { inventorySheets } from '../../lib/aa/inventory.ts';
import { PROTOCOLS, relationAttrError, relationSummary, updateRelationAttr } from '../../lib/aa/model-ops.ts';
import { transition } from '../../lib/aa/transition.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const { validateModel } = require('../../../backend/lib/aa/architecture-validator.js');
const { PROTOCOLS: SERVER_PROTOCOLS } = require('../../../backend/lib/aa/detail-assist.js');

const A = 'view_aws_a', B = 'view_aws_b';
/** plans: { viewId: [[id, 타입, 속성, 부모, 구현 대상]] }, links: [[from, to, 속성]] */
function design(logical, plans = {}, links = []) {
  const m = { schemaVersion: 1, components: {}, relations: {}, flows: {}, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] };
  let n = 0;
  const add = (view, id, type, properties = {}, parent) => {
    m.components[`cmp_${id}`] = { id: `cmp_${id}`, type, layer: registry.types[type].layer, name: id, properties, requirementIds: [], decisionIds: [] };
    view.nodes.push({ id: `nd_${id}`, kind: 'component', componentId: `cmp_${id}`, position: { x: 0, y: 0 }, ...(parent ? { parentId: `nd_${parent}` } : {}), ...(registry.types[type].container ? { width: 400, height: 300 } : {}) });
  };
  for (const [id, [type, properties]] of Object.entries(logical)) add(m.views[0], id, type, properties);
  for (const [viewId, items] of Object.entries(plans)) {
    const view = { id: viewId, kind: 'aws', name: 'AWS', variant: viewId, nodes: [], edges: [] };
    m.views.push(view);
    for (const [id, type, properties, parent, target] of items) {
      add(view, id, type, properties, parent);
      if (target) m.relations[`rel_r${++n}`] = { id: `rel_r${n}`, type: 'realizes', from: `cmp_${id}`, to: `cmp_${target}`, requirementIds: [] };
    }
  }
  for (const [from, to, extra] of links) {
    const id = `rel_c${++n}`;
    m.relations[id] = { id, type: 'calls', from: `cmp_${from}`, to: `cmp_${to}`, requirementIds: [], ...extra };
    for (const v of m.views) if ([from, to].every((x) => v.nodes.some((node) => node.componentId === `cmp_${x}`))) v.edges.push({ id: `ed_${n}`, relationId: id });
  }
  return m;
}
const spof = (m) => designChecks(m).filter((i) => i.rule === 'spof').map((i) => [i.level, i.title, i.message.replace(/^.*?: /, '')]);
const fact = (m, label, view = A) => planFacts(m, view, { registry }).find((f) => f.label === label).value;
const hit = (m, node, name, view = A) => { const r = failureImpact(m, { viewId: view, nodeId: `nd_${node}` }); return r.rows.find((x) => x.name === name); };
/** 가용 영역 두 곳. 안에 넣을 것은 [id, 타입, 속성, 부모, 구현 대상] */
const zones = (...items) => [['acc', 'aws.account', { purpose: 'prod' }], ['vpc', 'aws.vpc', {}, 'acc'], ['aza', 'aws.az', {}, 'vpc'], ['azc', 'aws.az', {}, 'vpc'], ...items];

describe('사양 글자', () => {
  const lines = (type, properties = {}) => specLines({ type, properties });
  it('적은 것만 보이고, 비우면 지어내지 않는다', () => {
    assert.deepEqual(lines('aws.nlb', { scheme: 'internal', crossZone: true }), ['내부 · 영역을 넘어 분산']);
    assert.deepEqual(lines('aws.nat', { availability: 'regional' }), ['여러 영역 (Regional)']);
    assert.deepEqual(lines('aws.elasticache', { engine: 'Valkey', version: '8.0', nodeType: 'cache.r7g.large', nodes: 3, multiAz: true }), ['Valkey 8.0 · cache.r7g.large', '노드 3개 · Multi-AZ']);
    assert.deepEqual(lines('aws.msk', { version: '3.8', instanceType: 'kafka.m7g.large', brokers: 6, zones: 3 }), ['Kafka 3.8 · kafka.m7g.large', '브로커 6개 · 영역 3곳']);
    assert.deepEqual(lines('aws.rds', { engine: 'MySQL', version: '8.0', aurora: true, role: 'read', instances: 2 }), ['Aurora MySQL 8.0', '읽기 DB · 인스턴스 2개']);
    assert.deepEqual(lines('aws.rds', { engine: 'Aurora MySQL', aurora: true }), ['Aurora MySQL']);
    for (const type of ['aws.nlb', 'aws.nat', 'aws.elasticache', 'aws.msk', 'aws.rds']) assert.deepEqual(lines(type), [], type);
  });
});

describe('설계 점검', () => {
  it('NAT Gateway가 영역 하나에만 있으면 알린다', () => {
    const nat = (...items) => spof(design({}, { [A]: zones(...items) }));
    assert.match(nat(['nat', 'aws.nat', {}, 'aza'])[0][2], /영역 하나에만/);
    assert.deepEqual(nat(['nat1', 'aws.nat', {}, 'aza'], ['nat2', 'aws.nat', {}, 'azc']), []);
    assert.deepEqual(nat(['nat', 'aws.nat', { availability: 'regional' }, 'aza']), []);
    assert.deepEqual(nat(['nat', 'aws.nat', {}, 'vpc']), [], '어느 영역인지 모르면 단정하지 않는다');
    assert.deepEqual(nat(), []);
  });
  it('하나라고 적은 관리형 서비스만 알리고, 비운 것은 말하지 않는다', () => {
    const one = (type, properties, ...more) => spof(design({ db: ['database'] }, { [A]: zones(['x', type, properties, 'vpc', 'db'], ...more) })).map((x) => [x[0], x[1]]);
    assert.deepEqual(one('aws.elasticache', { nodes: 1 }), [['risk', 'x']]);
    assert.deepEqual(one('aws.elasticache', { nodes: 2, multiAz: false }), [['risk', 'x']]);
    assert.deepEqual(one('aws.msk', { brokers: 3, zones: 1 }), [['risk', 'x']]);
    assert.deepEqual(one('aws.rds', { aurora: true, instances: 1 }), [['risk', 'x']]);
    assert.deepEqual(one('aws.rds', { aurora: true, instances: 1 }, ['y', 'aws.rds', { aurora: true, role: 'read', instances: 1 }, 'vpc', 'db']), []);
    for (const type of ['aws.elasticache', 'aws.msk', 'aws.rds']) assert.deepEqual(one(type, {}), [], type);
  });
  it('개발 계정은 보지 않는다', () => {
    assert.deepEqual(spof(design({}, { [A]: [['dev', 'aws.account', { purpose: 'dev' }], ['c', 'aws.elasticache', { nodes: 1 }, 'dev']] })), []);
  });
  it('파일 연계에는 timeout을 묻지 않고, 전문에는 묻는다', () => {
    const asks = (protocol) => designChecks(design({ a: ['service'], b: ['service'] }, {}, [['a', 'b', { protocol, mode: 'sync' }]])).filter((i) => i.rule === 'timeout').length;
    assert.deepEqual(['SFTP', '파일', '전문', 'HTTPS'].map(asks), [0, 0, 1, 1]);
  });
});

describe('장애 영향', () => {
  it('영역 하나가 멈춰도 Multi-AZ 캐시와 여러 영역의 브로커는 이어진다', () => {
    const m = design({ cache: ['cache'], bus: ['data.broker'], one: ['cache'] }, { [A]: zones(['ec', 'aws.elasticache', { multiAz: true }, 'aza', 'cache'], ['mq', 'aws.msk', { zones: 3 }, 'aza', 'bus'], ['solo', 'aws.elasticache', {}, 'aza', 'one']) });
    assert.deepEqual(['cache', 'bus', 'one'].map((n) => hit(m, 'aza', n).level), ['partial', 'partial', 'down']);
    assert.match(hit(m, 'aza', 'bus').reason, /복제 설정은 확인/);
  });
  it('Aurora의 읽기 DB만 주 DB를 대신한다', () => {
    const of = (aurora) => hit(design({ db: ['database'] }, { [A]: [['w', 'aws.rds', { engine: 'MySQL', aurora, role: 'primary' }, undefined, 'db'], ['r', 'aws.rds', { engine: 'MySQL', aurora, role: 'read' }, undefined, 'db']] }), 'w', 'db');
    assert.equal(of(true).level, 'partial');
    assert.match(of(true).reason, /Aurora의 읽기 DB/);
    assert.equal(of(false).level, 'down');
  });
  it('NLB는 나머지로 돌려보내고, NAT는 지나가는 길이다', () => {
    const m = design({}, { [A]: [['nlb', 'aws.nlb'], ['e1', 'aws.ec2'], ['e2', 'aws.ec2'], ['nat', 'aws.nat'], ['out', 'aws.system']] }, [['nlb', 'e1'], ['nlb', 'e2'], ['e1', 'nat'], ['nat', 'out']]);
    assert.match(hit(m, 'e2', 'nlb').reason, /나머지 1곳/);
    assert.equal(hit(m, 'nat', 'out').level, 'maybe');
    assert.match(hit(m, 'out', 'nat').reason, /말고는 이어진 곳이 없습니다/);
  });
  it('파일을 주고받는 상대가 멈춰도 바로 멈추지 않는다', () => {
    const m = design({ a: ['worker'], b: ['external'] }, {}, [['a', 'b', { protocol: 'SFTP', mode: 'sync' }]]);
    assert.deepEqual([hit(m, 'b', 'a', 'view_logical').level, /다음 파일/.test(hit(m, 'b', 'a', 'view_logical').reason)], ['partial', true]);
  });
});

describe('비교·전환·Excel', () => {
  const m = design({ cache: ['cache'], bus: ['data.broker'], db: ['database'] }, {
    [A]: [['ec', 'aws.elasticache', { engine: 'Redis', nodes: 1 }, undefined, 'cache'], ['mq', 'aws.msk', { version: '3.8', brokers: 3 }, undefined, 'bus'], ['r1', 'aws.rds', { engine: 'MySQL' }, undefined, 'db'], ['nat', 'aws.nat'], ['nlb', 'aws.nlb']],
    [B]: [['ec2', 'aws.elasticache', { engine: 'Redis', nodes: 3 }, undefined, 'cache'], ['mq2', 'aws.msk', { version: '3.8', brokers: 3, zones: 3 }, undefined, 'bus'], ['r2', 'aws.rds', { engine: 'MySQL', aurora: true, role: 'primary', instances: 2 }, undefined, 'db']],
  });
  it('관리형 서비스와 엔진으로 센다', () => {
    assert.match(fact(m, '관리형 서비스'), /^5개/);
    assert.equal(fact(m, '사용 기술', B), 'Redis, Kafka 3.8, Aurora MySQL');
  });
  it('전환표에 개수와 엔진이 나온다', () => {
    const row = (name) => transition(m, A, B, { registry }).rows.find((r) => r.name === name);
    assert.deepEqual([row('cache').from.runs, row('cache').to.runs], ['1개', '3개']);
    assert.deepEqual([row('db').from.tech, row('db').to.tech], ['MySQL', 'Aurora MySQL']);
    assert.match(row('bus').to.spec, /가용 영역 3곳/);
  });
  it('서버 사양 시트에 개수를, 인터페이스 시트에 주기를 적는다', () => {
    const x = design({ a: ['worker'], b: ['external'] }, { [A]: [['mq', 'aws.msk', { version: '3.8', brokers: 3, zones: 3 }]] }, [['a', 'b', { protocol: '파일', cycle: '매일 02:00' }]]);
    const sheets = inventorySheets(x, [], registry, []);
    const flat = (name) => JSON.stringify(sheets.find((s) => s.name === name));
    assert.ok(flat('인터페이스').includes('매일 02:00') && flat('인터페이스').includes('주기'));
    assert.ok(flat('서버 사양').includes('Kafka 3.8') && flat('서버 사양').includes('가용 영역 3곳'));
  });
});

describe('배치 초안', () => {
  let ids = 0;
  it('Redis는 ElastiCache, Kafka는 MSK로 놓고 대수는 비워 둔다', () => {
    const m = design({ api: ['service'], cache: ['cache', { engine: 'redis' }], bus: ['data.broker'], db: ['database', { engine: 'mysql', version: '8.0' }] });
    m.components.cmp_bus.technology = 'Apache Kafka';
    m.components.cmp_db.technology = 'Aurora MySQL';
    const draft = buildDraft(m, 'eks', draftRows(m, 'eks'), { target: null, variant: '제안', stage: 'prod', entry: null }, registry, (prefix) => `${prefix}_${String(++ids).padStart(8, '0')}`);
    const of = (type) => Object.values(draft.model.components).find((c) => c.type === type)?.properties;
    assert.deepEqual([of('aws.elasticache'), of('aws.msk'), of('aws.rds')], [{ engine: 'Redis' }, {}, { engine: 'Aurora MySQL 8.0', aurora: true }]);
    assert.deepEqual(validateModel(draft.model).errors, []);
  });
});

describe('관계의 프로토콜과 주기', () => {
  const m = design({ a: ['service'], b: ['external'] }, {}, [['a', 'b', { protocol: 'SFTP' }]]);
  const [id] = Object.keys(m.relations);
  it('화면과 서버의 프로토콜 목록이 같다', () => assert.deepEqual([...PROTOCOLS], SERVER_PROTOCOLS));
  it('적고 지울 수 있고, 규칙은 서버와 같다', () => {
    const set = updateRelationAttr(m, id, 'cycle', '매일 02:00');
    assert.equal(set.relations[id].cycle, '매일 02:00');
    assert.ok(!('cycle' in updateRelationAttr(set, id, 'cycle', '').relations[id]));
    for (const bad of [' ', 'a'.repeat(61), '매일\n02:00']) {
      assert.ok(relationAttrError('cycle', bad));
      const broken = structuredClone(m); broken.relations[id].cycle = bad;
      assert.ok(validateModel(broken).errors.some((e) => e.path.endsWith('.cycle')));
    }
    assert.deepEqual(validateModel(set).errors, []);
  });
  it('선 위의 글자와 요약에 나온다. 개요에서는 뺀다', () => {
    const r = { ...m.relations[id], label: '정산 파일', cycle: '매일 02:00' };
    assert.equal(relationText(r), 'SFTP · 정산 파일 · 매일 02:00');
    assert.equal(relationText(r, 'overview'), '');
    assert.match(relationSummary(r), /매일 02:00/);
  });
  it('여러 개를 한꺼번에 고친다', () => {
    const target = { componentIds: [], relationIds: [id] };
    assert.equal(applyBulk(m, registry, target, { relation: { protocol: '전문', cycle: '5분마다' } }).relations[id].cycle, '5분마다');
    assert.ok(bulkErrors([], { relation: { cycle: 'a'.repeat(61) } })['relation:cycle']);
  });
});
