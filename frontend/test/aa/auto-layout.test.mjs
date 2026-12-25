// 자동 정렬·직각선·표현 수준. 화면과 달리 ELK를 Worker 없이 바로 돌린다.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import ELK from 'elkjs/lib/elk.bundled.js';
import { layoutProblems, layoutView, LayoutError } from '../../lib/aa/auto-layout.ts';
import { detailLines, nodeSize } from '../../lib/aa/detail-level.ts';
import { cachedRoutes, crosses, fitEnds, routeEdges } from '../../lib/aa/edge-routes.ts';
import { relationText, toFlow } from '../../lib/aa/graph-mapper.ts';
import { applyPlacements } from '../../lib/aa/model-ops.ts';
import { aws, builder, logical, VIEW } from './layout-samples.mjs';

const registry = createRequire(import.meta.url)('../../../backend/lib/aa/type-registry.json');
const elk = new ELK();
const run = (graph) => elk.layout(graph);
const align = async (m, options = {}) => applyPlacements(m, VIEW, await layoutView(m, VIEW, { direction: 'RIGHT', registry, ...options }, run));
const node = (m, id) => m.views[0].nodes.find((n) => n.id === id);

function absolute(m, id) {
  let x = 0, y = 0;
  for (let n = node(m, id); n; n = n.parentId && node(m, n.parentId)) { x += n.position.x; y += n.position.y; }
  return { x, y };
}

/** 양 끝이 아닌 노드를 지나는 선 */
function pierced(m, level) {
  const { edges } = toFlow(m, VIEW, new Set(), new Map(), new Map(), null, new Set(), { level, registry });
  return edges.filter((e) => {
    assert.ok(e.data.path?.length >= 2, `경로 없음: ${e.id}`);
    e.data.path.slice(1).forEach((p, i) => assert.ok(Math.abs(p.x - e.data.path[i].x) < 0.01 || Math.abs(p.y - e.data.path[i].y) < 0.01, '직각이 아닌 선'));
    return m.views[0].nodes.some((n) => {
      if (n.width || !n.componentId || n.id === e.source || n.id === e.target) return false;
      const size = nodeSize(m.components[n.componentId], level, registry), at = absolute(m, n.id);
      return e.data.path.some((p, i) => i > 0 && crosses(e.data.path[i - 1], p, { ...at, w: size.width, h: size.height }));
    });
  }).map((e) => e.id);
}

describe('전체 정렬', () => {
  before(() => run({ id: 'warm-up', children: [] }));
  const samples = {
    'Logical 15': logical(15), 'Logical 50': logical(50), 'Logical 100': logical(100), 'Logical 200': logical(200),
    'AWS 50': aws(50), 'AWS 100 (AZ 3개)': aws(100, 2, 3), 'AWS 200': aws(200, 3),
  };
  for (const [name, model] of Object.entries(samples)) for (const direction of ['RIGHT', 'DOWN']) {
    it(`${name} ${direction}: 겹침·이탈·관통이 없고 AZ가 나란하다`, async () => {
      const original = JSON.stringify(model);
      const out = await align(model, { direction });
      assert.equal(JSON.stringify(model), original, '원래 모델을 바꾸면 안 된다');
      assert.deepEqual(layoutProblems(out, VIEW, registry), { overlaps: [], outside: [] });
      for (const level of ['overview', 'detail', 'technical']) assert.deepEqual(pierced(out, level), [], level);
      const zones = out.views[0].nodes.filter((n) => out.components[n.componentId].type === 'aws.az');
      for (const a of zones) for (const b of zones.filter((z) => z.parentId === a.parentId)) {
        assert.deepEqual([a.width, a.height], [b.width, b.height]);
        assert.equal(direction === 'RIGHT' ? a.position.x : a.position.y, direction === 'RIGHT' ? b.position.x : b.position.y);
      }
    });
  }

  it('AZ마다 같은 역할의 서브넷이 같은 자리와 크기를 가진다', async () => {
    const out = await align(aws(50));
    for (const tier of ['app', 'db']) {
      const [a, c] = [node(out, `${tier}00`), node(out, `${tier}01`)];
      assert.deepEqual([a.position, a.width, a.height], [c.position, c.width, c.height]);
    }
    assert.ok(node(out, 'app00').position.x < node(out, 'db00').position.x);
  });

  it('위치와 상자 크기만 바꾸고, 다시 정렬해도 결과가 같다', async () => {
    const model = aws(50), out = await align(model);
    const strip = (m) => ({ ...m, views: m.views.map((v) => ({ ...v, nodes: v.nodes.map((n) => ({ ...n, position: 0, width: 0, height: 0 })) })) });
    assert.deepEqual(strip(out), strip(model));
    assert.equal(applyPlacements(out, VIEW, await layoutView(out, VIEW, { direction: 'RIGHT', registry }, run)), out);
  });

  it('자기 참조, 상자와 그 안쪽을 잇는 관계, 메모가 있어도 정렬한다', async () => {
    const b = builder('aws');
    b.add('vpc', 'aws.vpc', null, {}, true); b.add('eks', 'aws.eks', 'vpc'); b.add('alb', 'aws.alb', 'vpc');
    b.link('vpc', 'eks'); b.link('eks', 'eks'); b.link('eks', 'alb'); b.link('alb', 'eks');
    b.view.nodes.push({ id: 'memo', kind: 'note', text: '긴 메모\n'.repeat(12), position: { x: 0, y: 0 } }, { id: 'grp', kind: 'group', label: '빈 그룹', position: { x: 5, y: 5 }, width: 200, height: 120 });
    const out = await align(b.model);
    assert.deepEqual(layoutProblems(out, VIEW, registry), { overlaps: [], outside: [] });
    assert.deepEqual(pierced(out, 'detail'), []);
  });

  it('엔진이 실패하거나 이상한 값을 주면 오류를 낸다', async () => {
    await assert.rejects(layoutView(logical(5), VIEW, { direction: 'RIGHT' }, async () => { throw new Error('x'); }));
    await assert.rejects(layoutView(logical(5), VIEW, { direction: 'RIGHT' }, async (g) => ({ ...g, children: g.children.map((c) => ({ ...c, x: NaN, y: 0 })) })), LayoutError);
    await assert.rejects(layoutView({ ...logical(1), views: [{ id: VIEW, kind: 'logical', name: '', nodes: [], edges: [] }] }, VIEW, { direction: 'RIGHT' }, run), LayoutError);
  });
});

describe('선택 정렬', () => {
  const moved = (a, b) => a.views[0].nodes.filter((n) => JSON.stringify(n) !== JSON.stringify(node(b, n.id))).map((n) => n.id).sort();

  it('고르지 않은 노드는 움직이지 않고, 고른 노드와 겹치지 않는다', async () => {
    const start = await align(logical(50));
    const picked = ['n3', 'n4', 'n5', 'n6'];
    const messy = applyPlacements(start, VIEW, new Map(picked.map((id, i) => [id, { x: 400 + i * 20, y: 300 + i * 10 }])));
    const out = await align(messy, { nodeIds: picked });
    assert.ok(moved(messy, out).every((id) => picked.includes(id)));
    assert.deepEqual(layoutProblems(out, VIEW, registry).overlaps, []);
  });

  it('상자 하나를 고르면 안쪽만 정렬한다', async () => {
    const start = await align(aws(50));
    const kids = start.views[0].nodes.filter((n) => n.parentId === 'app00').map((n) => n.id);
    const messy = applyPlacements(start, VIEW, new Map(kids.map((id, i) => [id, { x: 30 + i * 5, y: 50 }])));
    const out = await align(messy, { nodeIds: ['app00'] });
    assert.deepEqual(moved(messy, out).filter((id) => !kids.includes(id) && id !== 'app00'), []);
    assert.deepEqual(layoutProblems(out, VIEW, registry), { overlaps: [], outside: [] });
  });

  it('상자를 넓힐 자리가 없으면 거부한다', async () => {
    const b = builder('aws');
    b.add('left', 'aws.vpc', null, {}, true); b.add('right', 'aws.vpc', null, {}, true);
    for (let i = 0; i < 6; i++) b.add(`x${i}`, 'aws.alb', 'left');
    for (let i = 1; i < 6; i++) b.link(`x${i - 1}`, `x${i}`);
    node(b.model, 'left').position = { x: 0, y: 0 }; node(b.model, 'right').position = { x: 380, y: 0 };
    await assert.rejects(align(b.model, { nodeIds: ['left'] }), /넓힐 자리가 없습니다/);
  });

  it('서로 다른 상자에서 고르거나 하나만 고르면 이유를 알려 준다', async () => {
    const model = aws(50);
    await assert.rejects(align(model, { nodeIds: ['user', 'tgw'] }), /같은 상자/);
    await assert.rejects(align(model, { nodeIds: ['user'] }), /두 개 이상/);
  });
});

describe('직각선', () => {
  const box = (x, y) => ({ x, y, w: 100, h: 60 });

  it('사이에 노드가 있으면 돌아간다', () => {
    const boxes = new Map([['a', box(0, 0)], ['b', box(400, 0)], ['wall', { x: 180, y: -200, w: 100, h: 460 }]]);
    const path = routeEdges([{ id: 'e', source: 'a', target: 'b' }], boxes, boxes.keys()).get('e');
    assert.ok(path.length > 2);
    assert.ok(path.every((p, i) => !i || !crosses(path[i - 1], p, boxes.get('wall'))));
  });

  it('위아래로 놓인 노드는 아래 면에서 위 면으로 잇는다', () => {
    const boxes = new Map([['a', box(0, 0)], ['b', box(0, 200)]]);
    assert.deepEqual(routeEdges([{ id: 'e', source: 'a', target: 'b' }], boxes, boxes.keys()).get('e'), [{ x: 50, y: 60 }, { x: 50, y: 200 }]);
  });

  it('끌 때는 붙은 선만 바꾸고, 놓으면 처음부터 계산한 것과 같다', () => {
    const edges = [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'c', target: 'd' }];
    const at = (x) => new Map([['a', box(0, 0)], ['b', box(400, 0)], ['c', box(0, 200)], ['d', box(400, x)]]);
    const ids = new Set(['a', 'b', 'c', 'd']);
    const first = cachedRoutes(edges, at(200), ids);
    const drag = cachedRoutes(edges, at(300), ids, true);
    assert.equal(drag.get('e1'), first.get('e1'));
    assert.notDeepEqual(drag.get('e2'), first.get('e2'));
    assert.deepEqual(cachedRoutes(edges, at(300), ids), routeEdges(edges, at(300), ids));
  });

  it('실제 상자가 어림보다 길거나 짧으면 아래쪽 끝만 맞춘다', () => {
    const path = [{ x: 0, y: 60 }, { x: 0, y: 200 }];
    assert.deepEqual(fitEnds(path, 78), [{ x: 0, y: 78 }, { x: 0, y: 200 }]);
    assert.deepEqual(fitEnds(path, 210), path);
    assert.deepEqual(fitEnds([{ x: 0, y: 0 }, { x: 50, y: 0 }], 30), [{ x: 0, y: 0 }, { x: 50, y: 0 }]);
  });
});

describe('표현 수준', () => {
  const relation = { protocol: 'HTTPS', label: '주문 조회', timeoutMs: 3000, retry: { max: 2, backoff: 'fixed' }, credential: 'jwt-bearer' };

  it('선에는 상세에서 이름·프로토콜, 기술에서 timeout·재시도·인증이 붙는다', () => {
    assert.equal(relationText(relation, 'overview'), '');
    assert.equal(relationText(relation), 'HTTPS · 주문 조회');
    assert.equal(relationText(relation, 'technical'), 'HTTPS · 주문 조회 · 3s · 재시도 2회 · jwt-bearer');
  });

  it('노드에는 개요에서 이름만, 기술에서 속성까지 나오고 이미 나온 사양은 되풀이하지 않는다', () => {
    const group = { type: 'aws.nodegroup', name: '워커', properties: { instanceType: 'm6i.xlarge', count: 2 } };
    assert.deepEqual(detailLines(group, 'overview', registry), []);
    assert.deepEqual(detailLines(group, 'technical', registry), detailLines(group, 'detail', registry));
    const db = { type: 'aws.rds', name: 'DB', properties: { engine: 'PostgreSQL', role: 'standby', multiAz: true } };
    assert.deepEqual(detailLines(db, 'technical', registry), ['PostgreSQL', '대기 DB · Multi-AZ']);
    assert.deepEqual(detailLines({ type: 'service', properties: { runtime: 'Java 21', port: 8080, stateless: true } }, 'technical', registry), ['Runtime: Java 21', 'Port: 8080', 'Stateless: 예']);
  });

  it('표현 수준을 바꿔도 모델은 그대로다', () => {
    const model = aws(15), before = JSON.stringify(model);
    for (const level of ['overview', 'detail', 'technical']) toFlow(model, VIEW, new Set(), new Map(), new Map(), null, new Set(), { level, registry });
    assert.equal(JSON.stringify(model), before);
  });
});
