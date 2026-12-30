// 온프레미스 타입: 사양·합계, 비교, 점검, 장애 영향, 초안. 대수를 적지 않은 것을 1대로 세지 않는다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { boxTotals, specLines } from '../../lib/aa/aws-capacity.ts';
import { planFacts } from '../../lib/aa/compare-plans.ts';
import { designChecks } from '../../lib/aa/design-check.ts';
import { buildDraft, draftRows } from '../../lib/aa/draft-views.ts';
import { labelSize, textWidth } from '../../lib/aa/diagram-geometry.ts';
import { pointOnPath, routeEdges } from '../../lib/aa/edge-routes.ts';
import { failureImpact } from '../../lib/aa/failure-impact.ts';
import { toFlow } from '../../lib/aa/graph-mapper.ts';
import { inventorySheets } from '../../lib/aa/inventory.ts';
import { transition } from '../../lib/aa/transition.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const { validateModel } = require('../../../backend/lib/aa/architecture-validator.js');

/** logical: { id: 타입 }, plans: { viewId: [[id, 타입, 속성, 부모 id, 구현 대상]] }, calls: [[from, to, 속성]] */
function design(logical, plans, calls = []) {
  const m = { schemaVersion: 1, components: {}, relations: {}, flows: {}, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] };
  let n = 0;
  const add = (view, id, type, properties = {}, parent) => {
    m.components[`cmp_${id}`] = { id: `cmp_${id}`, type, layer: registry.types[type].layer, name: id, properties, requirementIds: [], decisionIds: [] };
    view.nodes.push({ id: `nd_${id}`, kind: 'component', componentId: `cmp_${id}`, position: { x: 0, y: 0 }, ...(parent ? { parentId: `nd_${parent}` } : {}), ...(registry.types[type].container ? { width: 400, height: 300 } : {}) });
  };
  for (const [id, type] of Object.entries(logical)) add(m.views[0], id, type);
  for (const [viewId, items] of Object.entries(plans)) {
    const view = { id: viewId, kind: 'deployment', name: 'Deployment', variant: viewId, nodes: [], edges: [] };
    m.views.push(view);
    for (const [id, type, properties, parent, target] of items) {
      add(view, id, type, properties, parent);
      if (target) m.relations[`rel_r${++n}`] = { id: `rel_r${n}`, type: 'realizes', from: `cmp_${id}`, to: `cmp_${target}`, requirementIds: [] };
    }
  }
  for (const [from, to, extra] of calls) {
    const id = `rel_c${++n}`;
    m.relations[id] = { id, type: 'calls', from: `cmp_${from}`, to: `cmp_${to}`, requirementIds: [], ...extra };
    for (const v of m.views) if ([from, to].every((x) => v.nodes.some((node) => node.componentId === `cmp_${x}`))) v.edges.push({ id: `ed_${n}`, relationId: id });
  }
  return m;
}
const A = 'view_dep_a', B = 'view_dep_b';
const fact = (m, label, view = A) => planFacts(m, view, { registry }).find((f) => f.label === label).value;
const spof = (m) => designChecks(m).filter((i) => i.rule === 'spof').map((i) => [i.level, i.title, i.message.replace(/^[^:]+: /, '')]);
const VM = { cpu: 4, memoryGb: 16, count: 2 };

describe('물리 서버와 VM', () => {
  const onHost = (host, vm = VM) => design({ api: 'service' }, { [A]: [['zone', 'dep.zone', { trust: 'internal' }], ['esx', 'dep.host', host, 'zone'], ['vm', 'dep.vm', vm, 'esx'], ['p', 'dep.process', { instances: 1 }, 'vm', 'api']] });

  it('가상화 호스트의 자원은 그 위의 VM과 두 번 더하지 않는다', () => {
    const m = onHost({ usage: 'hypervisor', cpu: 32, memoryGb: 256, count: 3 });
    assert.deepEqual(validateModel(m).errors, []);
    assert.equal(boxTotals(m, m.views[1]).get('nd_zone'), '물리 서버 3 · VM 2 · 8 vCPU · 32 GiB');
    assert.equal(boxTotals(m, m.views[1]).get('nd_esx'), '32 코어 · 256 GiB × 3대');
    assert.equal(fact(m, '서버'), '물리 서버 3대 · VM 2대');
    assert.equal(fact(m, 'CPU·메모리 합계'), '8 vCPU · 32 GiB');
    assert.equal(fact(m, '관리형 서비스'), '없음');
  });

  it('용도를 적지 않아도 VM을 담고 있으면 가상화 호스트로 본다', () => {
    assert.equal(fact(onHost({ cpu: 32, memoryGb: 256, count: 3 }), 'CPU·메모리 합계'), '8 vCPU · 32 GiB');
  });

  it('VM 없이 쓰는 물리 서버는 자기 자원을 더한다', () => {
    const m = design({ api: 'service' }, { [A]: [['box', 'dep.host', { usage: 'baremetal', cpu: 16, memoryGb: 64, count: 2 }], ['p', 'dep.process', {}, 'box', 'api']] });
    assert.equal(fact(m, 'CPU·메모리 합계'), '32 vCPU · 128 GiB');
    assert.ok(!validateModel(m).warnings.some((w) => w.code === 'V11'));
  });

  it('적지 않은 대수를 1대라고 하지 않는다', () => {
    const m = onHost({}, { cpu: 4, memoryGb: 16 });
    assert.equal(boxTotals(m, m.views[1]).get('nd_zone'), '물리 서버 대수 미입력 · VM 대수 미입력');
    assert.equal(fact(m, '서버'), '물리 서버 대수 적지 않음 · VM 대수 적지 않음');
    assert.equal(fact(m, 'CPU·메모리 합계'), '대수를 적지 않아 알 수 없음');
    const sheet = inventorySheets(m, [], registry, []).find((s) => s.name === '서버 사양'), at = (t) => sheet.columns.findIndex((c) => c.title === t);
    const row = sheet.rows.find((r) => r[at('이름')] === 'vm');
    assert.deepEqual([row[at('대수')], row[at('대당 vCPU')], row[at('합계 vCPU')]], [null, 4, null]);
  });

  it('한쪽만 대수를 적었으면 바뀐 것이 아니라 비교하지 못한 것이다', () => {
    const m = design({ api: 'service' }, { [A]: [['v1', 'dep.vm', { cpu: 4, memoryGb: 16 }], ['p1', 'dep.process', {}, 'v1', 'api']], [B]: [['v2', 'dep.vm', VM], ['p2', 'dep.process', {}, 'v2', 'api']] });
    const [row] = transition(m, A, B, { registry }).rows;
    assert.deepEqual([row.status, row.changed, row.unknown, row.from.spec], ['same', [], ['spec'], '대당 4 vCPU · 16 GiB (대수 적지 않음)']);
  });
});

describe('노드에 보이는 글자', () => {
  it('적은 값만 이름으로 바꿔 보이고, 비어 있으면 줄을 만들지 않는다', () => {
    const lines = (type, properties) => specLines({ type, properties });
    assert.deepEqual(lines('dep.database', { engine: 'Oracle Database', version: '19c', role: 'primary', replication: 'async', instances: 2 }), ['Oracle Database 19c', '주 DB · 비동기 복제 · 2개 실행']);
    assert.deepEqual(lines('dep.storage', { kind: 'nas', capacity: '2 TiB', sharing: 'NFS' }), ['NAS · 2 TiB · NFS']);
    assert.deepEqual(lines('dep.line', { bandwidth: '100 Mbps', count: 2, counterpart: '제휴 기관' }), ['100 Mbps · 2회선', '제휴 기관']);
    assert.deepEqual(lines('dep.firewall', { redundancy: 'active-standby' }), ['Active-Standby']);
    assert.deepEqual(lines('dep.process', { role: 'was', instances: 4 }), ['WAS · 4개 실행']);
    for (const type of ['dep.host', 'dep.database', 'dep.storage', 'dep.line', 'dep.firewall', 'dep.lb']) assert.deepEqual(lines(type, {}), [], type);
  });
});

describe('설계 점검', () => {
  const db = (...items) => design({ db: 'database' }, { [A]: items.map(([id, p, parent]) => [id, 'dep.database', p, parent, 'db']) });
  it('주 DB만 있으면 알리고, 대기 DB나 여러 인스턴스가 있으면 알리지 않는다', () => {
    const alone = [['risk', 'db', '주 DB만 있고 대기 DB가 없습니다.']];
    assert.deepEqual(spof(db(['m', { role: 'primary' }])), alone);
    assert.deepEqual(spof(db(['m', { role: 'primary' }], ['r', { role: 'read' }])), alone);
    assert.deepEqual(spof(db(['m', { role: 'primary' }], ['s', { role: 'standby' }])), []);
    assert.deepEqual(spof(db(['m', { role: 'primary', instances: 2 }])), []);
    assert.equal(spof(db(['m', {}]))[0][0], 'blank');   // 역할을 적지 않았으면 단정하지 않는다
  });
  it('VM이 나뉘어 있어도 물리 서버 한 대에 모여 있으면 알린다', () => {
    const on = (count, second = 'h1') => design({ api: 'service' }, { [A]: [
      ['h1', 'dep.host', { count }], ['h2', 'dep.host', { count }],
      ['v1', 'dep.vm', { count: 1 }, 'h1'], ['v2', 'dep.vm', { count: 1 }, second], ['p1', 'dep.process', { instances: 1 }, 'v1', 'api'], ['p2', 'dep.process', { instances: 1 }, 'v2', 'api']] });
    assert.deepEqual(spof(on(1)), [['risk', 'api', '2개가 모두 물리 서버 한 대(h1)에 있습니다.']]);
    assert.deepEqual(spof(on(1, 'h2')), []);
    assert.deepEqual(spof(on(2)), []);
    assert.deepEqual(spof(on(undefined)), []);
  });
  it('방화벽·전용선은 하나뿐이라고 적었을 때만, 운영에서만 알린다', () => {
    const edge = (stage, redundancy, count) => design({}, { [A]: [['env', 'dep.environment', { stage }], ['fw', 'dep.firewall', { redundancy }, 'env'], ['line', 'dep.line', { count }, 'env']] });
    assert.deepEqual(spof(edge('prod', 'single', 1)).map((x) => x[1]), ['fw', 'line']);
    assert.deepEqual(spof(edge('prod', 'active-standby', 2)), []);
    assert.deepEqual(spof(edge('prod')), []);
    assert.deepEqual(spof(edge('dev', 'single', 1)), []);
  });
});

describe('장애 영향', () => {
  const hit = (m, id) => { const i = failureImpact(m, { viewId: A, nodeId: `nd_${id}` }); return Object.fromEntries([...i.levels].map(([k, v]) => [k.slice(4), v])); };
  it('주 DB가 멈추면 대기 DB로 넘어가고, 읽기·보관 DB는 대신하지 않는다', () => {
    const db = (role) => design({ db: 'database' }, { [A]: [['m', 'dep.database', { role: 'primary' }, undefined, 'db'], ['x', 'dep.database', { role }, undefined, 'db']] });
    assert.equal(hit(db('standby'), 'm').db, 'partial');
    assert.equal(hit(db('read'), 'm').db, 'down');
    assert.equal(hit(db('archive'), 'm').db, 'down');
    assert.equal(hit(db('read'), 'x').db, 'partial');
  });
  it('방화벽이 멈추면 뒤가 막히고, 뒤 하나가 멈춘다고 다른 곳으로 보내지는 않는다', () => {
    const m = design({ a: 'service', b: 'service' }, { [A]: [['fw', 'dep.firewall'], ['v', 'dep.vm'], ['pa', 'dep.process', {}, 'v', 'a'], ['pb', 'dep.process', {}, 'v', 'b']] }, [['fw', 'pa'], ['fw', 'pb']]);
    assert.deepEqual([hit(m, 'fw').a, hit(m, 'fw').b], ['maybe', 'maybe']);
    const one = failureImpact(m, { viewId: A, nodeId: 'nd_pa' });
    assert.match(one.rows.find((r) => r.name === 'fw').reason, /가는 요청만 막힙니다/);
  });
  it('물리 서버가 멈추면 위의 VM과 실행 요소가 함께 멈춘다', () => {
    const m = design({ a: 'service' }, { [A]: [['h', 'dep.host'], ['v', 'dep.vm', {}, 'h'], ['p', 'dep.process', {}, 'v', 'a']] });
    assert.deepEqual(hit(m, 'h'), { h: 'down', v: 'down', p: 'down', a: 'down' });
  });
});

describe('VM 초안', () => {
  it('DB는 VM 안의 직접 운영 DB로, 함께 쓰는 파일 저장소는 VM 밖의 스토리지로 놓는다', () => {
    const m = design({ db: 'database', files: 'storage' }, {});
    Object.assign(m.components.cmp_db, { technology: 'PostgreSQL', properties: { version: '16' } });
    m.components.cmp_files.properties = { kind: 'file' };
    const rows = draftRows(m, 'vm');
    assert.deepEqual(rows.map((r) => r.place), ['database', 'storage']);
    let n = 0;
    const built = buildDraft(m, 'vm', rows, { target: null, variant: '초안', stage: 'prod', entry: null }, registry, (p) => `${p}_x${++n}`);
    assert.deepEqual(validateModel(built.model).errors, []);
    const view = built.model.views.at(-1), of = (type) => view.nodes.find((x) => built.model.components[x.componentId].type === type);
    const parent = (x) => built.model.components[view.nodes.find((y) => y.id === x.parentId).componentId].type;
    assert.deepEqual(built.model.components[of('dep.database').componentId].properties, { engine: 'PostgreSQL', version: '16' });
    assert.deepEqual([parent(of('dep.database')), parent(of('dep.storage'))], ['dep.vm', 'dep.zone']);
  });
});

describe('같은 두 상자를 잇는 선', () => {
  it('데이터 등급이 붙은 이름표 둘도 서로 가리지 않는다', () => {
    const m = design({ a: 'external', b: 'gateway' }, {}, [['a', 'b', { mode: 'sync', label: '온라인 심사 전문' }], ['a', 'b', { mode: 'async', label: '사고 정보 파일 (새벽)' }]]);
    m.views[0].nodes[1].position = { x: 442, y: 10 };
    const marks = new Map(Object.keys(m.relations).map((id) => [id, { dataClass: 'sensitive' }]));
    const [p, q] = toFlow(m, 'view_logical', undefined, undefined, marks).edges.map((e) => {
      const at = pointOnPath(e.data.path, e.data.spot.t), size = labelSize(e.data.text, textWidth('sensitive', 12) + 4);
      return { x: at.x, y: at.y + e.data.spot.dy, ...size };
    });
    assert.ok(Math.abs(p.x - q.x) >= (p.width + q.width) / 2 || Math.abs(p.y - q.y) >= (p.height + q.height) / 2, JSON.stringify([p, q]));
  });

  const box = (x, y) => ({ x, y, w: 168, h: 80 });
  const overlap = (p, q) => p.slice(1).some((b, i) => q.slice(1).some((d, j) => {
    const a = p[i], c = q[j], vertical = a.x === b.x && c.x === d.x && a.x === c.x, flat = a.y === b.y && c.y === d.y && a.y === c.y;
    const shared = (k) => Math.min(Math.max(a[k], b[k]), Math.max(c[k], d[k])) - Math.max(Math.min(a[k], b[k]), Math.min(c[k], d[k]));
    return (vertical && shared('y') > 0) || (flat && shared('x') > 0);
  }));
  it('두세 개를 이어도 겹치지 않는다. 방향이 반대여도 같다', () => {
    for (const [bx, by] of [[400, 0], [0, 300], [400, 260]]) for (const flip of [false, true]) for (const count of [2, 3]) {
      const edges = Array.from({ length: count }, (_, i) => (flip && i === 1 ? { id: `e${i}`, source: 'b', target: 'a' } : { id: `e${i}`, source: 'a', target: 'b' }));
      const boxes = new Map([['a', box(0, 0)], ['b', box(bx, by)]]);
      const paths = [...routeEdges(edges, boxes, boxes.keys()).values()];
      assert.equal(paths.length, count);
      for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) assert.ok(!overlap(paths[i], paths[j]), JSON.stringify({ bx, by, flip, count, i, j, p: paths[i], q: paths[j] }));
    }
  });
});
