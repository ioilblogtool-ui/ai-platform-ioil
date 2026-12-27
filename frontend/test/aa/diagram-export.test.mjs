// 이미지·PPTX 내보내기: 도형 목록, SVG 글, 연결선 변환, 파일 구조
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { arrow, exportFilename, safeScale, sceneToSvg, shapePath, xml } from '../../lib/aa/diagram-export.ts';
import { buildScene, mix } from '../../lib/aa/diagram-scene.ts';
import { buildPptx, connectorOf, siteOf } from '../../lib/aa/pptx.ts';
import { slideScale } from '../../lib/aa/slides.ts';
import { crc32, zip } from '../../lib/aa/zip.ts';
import { toFlow } from '../../lib/aa/graph-mapper.ts';
import { edgeMarks } from '../../lib/aa/boundary.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const patternDir = new URL('../../../backend/lib/aa/patterns/', import.meta.url);
const patterns = fs.readdirSync(patternDir).map((f) => JSON.parse(fs.readFileSync(new URL(f, patternDir), 'utf8')));
const css = fs.readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tokens = (selector) => { const at = css.indexOf(selector); assert.ok(at >= 0, selector); return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]])); };
const light = { ...tokens('[data-theme="light"], body'), ...tokens('[data-service="aa"] {\n'), ...tokens('[data-service="aa"][data-theme="light"] {') };
const options = { palette: light, level: 'detail', registry };

const cmp = (id, name, extra = {}) => [id, { id, type: 'service', layer: 'logical', name, properties: {}, requirementIds: [], decisionIds: [], ...extra }];
const model = () => ({
  schemaVersion: 1, flows: {},
  components: Object.fromEntries([cmp('c1', '주문 <API> & "창구"', { technology: 'Node.js' }), cmp('c2', '주문 DB', { type: 'database' })]),
  relations: { r1: { id: 'r1', type: 'calls', from: 'c1', to: 'c2', protocol: 'JDBC', dataClass: 'personal', requirementIds: [] } },
  views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', edges: [{ id: 'e1', relationId: 'r1' }], nodes: [
    { id: 'g', kind: 'group', label: '묶음', position: { x: 100, y: 100 }, width: 260, height: 200 },
    { id: 'n1', kind: 'component', componentId: 'c1', position: { x: 30, y: 50 }, parentId: 'g' },
    { id: 'n2', kind: 'component', componentId: 'c2', position: { x: 600, y: 300 } },
    { id: 'm', kind: 'note', text: '첫 줄\n\n셋째 줄', position: { x: 600, y: 20 } },
  ] }],
});
const scene = (m = model(), o = {}) => buildScene(m, 'view_logical', { ...options, ...o });
const files = (bytes) => {
  // 중앙 디렉터리를 읽어 이름 → 내용
  const view = new DataView(bytes.buffer), out = new Map(), decoder = new TextDecoder();
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const size = view.getUint32(at + 24, true), nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    assert.equal(view.getUint32(local, true), 0x04034b50);
    const data = bytes.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    assert.equal(view.getUint32(at + 16, true), crc32(data));
    out.set(name, decoder.decode(data));
    at += 46 + nameLength;
  }
  return out;
};

describe('도형 목록', () => {
  it('부모 상자 안의 노드를 절대 좌표로 놓고 모두 범위 안에 있다', () => {
    const s = scene();
    const box = (id) => s.boxes.find((b) => b.id === id);
    assert.deepEqual([box('n1').x, box('n1').y], [130, 150]);
    for (const r of [...s.boxes, s.lines[0].label]) {
      assert.ok(r.x >= s.bounds.x && r.y >= s.bounds.y && r.x + r.w <= s.bounds.x + s.bounds.w && r.y + r.h <= s.bounds.y + s.bounds.h);
    }
  });

  it('선 경로는 캔버스와 같다', () => {
    const m = model();
    assert.deepEqual(scene(m).lines[0].points, toFlow(m, 'view_logical', new Set(), new Map(), new Map(), null, new Set(), { registry }).edges[0].data.path);
  });

  it('메모를 빼면 그림에도 범위에도 없다', () => {
    const s = scene(model(), { notes: false });
    assert.ok(!s.boxes.some((b) => b.role === 'note'));
    assert.ok(s.bounds.y > scene().bounds.y);
  });

  it('개요 수준에서는 기술과 관계 이름이 없고, 데이터 등급 표시는 남는다', () => {
    const m = model(), marks = edgeMarks(m, 'view_logical', null);
    const s = scene(m, { level: 'overview', marks });
    assert.ok(!s.boxes.flatMap((b) => b.texts).some((t) => t.text === 'Node.js'));
    assert.deepEqual(s.lines[0].label.texts.map((t) => t.text), ['personal']);
    assert.equal(scene(m, { level: 'overview' }).lines[0].label, undefined);
  });

  it('짧은 선을 다 가리는 이름은 선 위로 올린다', () => {
    const m = model(); Object.assign(m.components.c1, { name: '주문' });
    const at = (x) => { m.views[0].nodes = [{ id: 'n1', kind: 'component', componentId: 'c1', position: { x: 0, y: 0 } }, { id: 'n2', kind: 'component', componentId: 'c2', position: { x, y: 0 } }]; const l = scene(m).lines[0]; return { l, y: l.points[0].y }; };
    const near = at(210), far = at(500);
    assert.ok(near.l.label.y + near.l.label.h < near.y);
    assert.ok(far.l.label.y < far.y && far.l.label.y + far.l.label.h > far.y);
  });

  it('숨긴 레이어의 선은 넣지 않는다', () => assert.equal(scene(model(), { hiddenLines: new Set(['api']) }).lines.length, 0));

  it('빈 View는 크기가 0이다', () => assert.deepEqual(scene({ ...model(), views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [], edges: [] }] }).bounds, { x: 0, y: 0, w: 0, h: 0 }));

  it('상자 글자의 문단 내용은 그린 글자와 같다', () => {
    const flat = (list) => list.join('').replace(/\s/g, '');
    for (const p of patterns) for (const v of p.modelFragment.views) for (const b of buildScene(p.modelFragment, v.id, options).boxes) {
      assert.equal(flat(b.paragraphs.flatMap((x) => x.runs.map((r) => r.text))), flat(b.texts.map((t) => t.text)));
    }
  });
});

describe('색', () => {
  it('두 색을 섞는다', () => { assert.equal(mix('#ffffff', '#000000', 50), '#808080'); assert.equal(mix('#123456', '#ffffff', 100), '#123456'); });
  it('밝은 배경의 분류 색은 흰 바탕에서 4.5:1 이상이다', () => {
    const lum = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const own = tokens('[data-service="aa"][data-theme="light"] {');
    assert.deepEqual(Object.keys(own).sort(), Object.keys(tokens('[data-service="aa"] {\n')).sort());
    for (const [name, value] of Object.entries(own)) assert.ok(1.05 / (lum(value) + 0.05) >= 4.5, name);
  });
});

describe('SVG', () => {
  it('이름의 특수 문자를 바꾸고 제어 문자는 뺀다', () => {
    const svg = sceneToSvg(scene(), new Map(), { title: 'a & b', background: '#ffffff' });
    assert.ok(svg.includes('&lt;API&gt;') && !svg.includes('<API>'));
    assert.ok(svg.includes('<title>a &amp; b</title>'));
    assert.equal(xml('가\u0000나\u000b\ud800다😀'), '가나다😀');
  });
  it('색 토큰과 NaN이 남지 않는다', () => {
    for (const p of patterns) for (const v of p.modelFragment.views) for (const level of ['overview', 'detail', 'technical']) {
      const svg = sceneToSvg(buildScene(p.modelFragment, v.id, { ...options, level }), new Map(), { title: 'x' });
      assert.ok(!/var\(|NaN|undefined/.test(svg), `${p.patternId} ${v.id} ${level}`);
    }
  });
  it('투명 배경이면 바탕을 그리지 않는다', () => assert.ok(!sceneToSvg(scene(), new Map(), { title: 'x' }).includes('fill="#abcdef"') && sceneToSvg(scene(), new Map(), { title: 'x', background: '#abcdef' }).includes('fill="#abcdef"')));
  it('아이콘 도형을 선 경로로 바꾼다', () => {
    assert.equal(shapePath('line', { x1: '1', y1: '2', x2: '3', y2: '4' }), 'M1,2L3,4');
    assert.equal(shapePath('polyline', { points: '1 2 3 4' }), 'M1 2 3 4');
    assert.equal(shapePath('polygon', { points: '1 2 3 4' }), 'M1 2 3 4z');
    assert.equal(shapePath('path', { d: 'M0 0' }), 'M0 0');
    assert.equal(shapePath('path', { d: 'm16 21 4-4-4-4' }), 'M0 0m16 21 4-4-4-4');
    assert.match(shapePath('circle', { cx: '12', cy: '12', r: '3' }), /^M9,12a3,3/);
    assert.equal(shapePath('rect', { x: '2', y: '2', width: '4', height: '5' }), 'M2,2h4v5h-4z');
    assert.match(shapePath('rect', { x: '2', y: '2', width: '20', height: '8', rx: '2' }), /^M4,2h16a2,2/);
    assert.equal(shapePath('g', {}), '');
  });
  it('화살촉은 끝점에서 시작하고 선은 그만큼 짧다', () => {
    const { head, shaft } = arrow({ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], width: 1 });
    assert.deepEqual(head[0], { x: 100, y: 0 });
    assert.deepEqual(shaft.at(-1), { x: 92, y: 0 });
  });
});

describe('PPTX 연결선', () => {
  const p = (...xy) => xy.map(([x, y]) => ({ x, y }));
  /** 연결선 값에서 경로를 다시 구한다 (PowerPoint가 그리는 규칙: 뒤집고, 가운데를 축으로 90도) */
  function redraw(c) {
    const [a1, a2, a3] = c.adjust.map((v) => v / 100000);
    const uv = c.adjust.length === 1 ? [[0, 0], [a1, 0], [a1, 1], [1, 1]] : c.adjust.length === 3 ? [[0, 0], [a1, 0], [a1, a2], [a3, a2], [a3, 1], [1, 1]] : [[0, 0], [1, 1]];
    return uv.map(([u, v]) => {
      const x = (c.flipH ? 1 - u : u) * c.w - c.w / 2, y = (c.flipV ? 1 - v : v) * c.h - c.h / 2;
      const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
      return c.vertical ? { x: cx - y, y: cy + x } : { x: cx + x, y: cy + y };
    });
  }
  const cases = {
    '곧은 선': p([0, 0], [100, 0]), '거꾸로 곧은 선': p([100, 50], [0, 50]), '세로 곧은 선': p([5, 100], [5, 0]),
    'Z': p([0, 0], [40, 0], [40, 80], [100, 80]), '왼쪽 위로 Z': p([100, 80], [60, 80], [60, 0], [0, 0]), '세로 Z': p([0, 0], [0, 30], [90, 30], [90, 100]), '위로 세로 Z': p([90, 100], [90, 60], [0, 60], [0, 0]),
    'U': p([100, 0], [130, 0], [130, 80], [90, 80]), '끝이 나란한 U': p([100, 0], [130, 0], [130, 80], [100, 80]), '아래로 U': p([0, 0], [0, 40], [200, 40], [200, 0]),
    '돌아가는 선': p([0, 0], [20, 0], [20, 90], [-60, 90], [-60, 30], [-40, 30]), '높이가 같은 돌아가는 선': p([0, 0], [14, 0], [14, -60], [200, -60], [200, 0], [214, 0]),
  };
  for (const [name, points] of Object.entries(cases)) it(`${name}: 같은 자리에 그려진다`, () => {
    const back = redraw(connectorOf(points));
    assert.equal(back.length, points.length);
    back.forEach((q, i) => assert.ok(Math.hypot(q.x - points[i].x, q.y - points[i].y) < 0.5, `${i}: ${JSON.stringify(q)}`));
  });
  it('꺾임이 홀수거나 더 많으면 자유형으로 둔다', () => {
    assert.equal(connectorOf(p([0, 0], [10, 0], [10, 10])), null);
    assert.equal(connectorOf(p([0, 0], [10, 0], [10, 10], [20, 10], [20, 20], [30, 20], [30, 30], [40, 30])), null);
  });
  it('상자의 네 연결점을 찾는다', () => {
    const r = { x: 0, y: 0, w: 100, h: 50 };
    assert.deepEqual(p([50, 0], [0, 25], [50, 50], [100, 25], [10, 0]).map((q) => siteOf(q, r)), [0, 1, 2, 3, null]);
  });
  it('참조 패턴의 관계는 모두 상자에 붙은 연결선이 된다', () => {
    for (const pattern of patterns) for (const v of pattern.modelFragment.views) {
      const s = buildScene(pattern.modelFragment, v.id, options), rect = new Map(s.boxes.map((b) => [b.id, b]));
      for (const l of s.lines) {
        assert.ok(connectorOf(l.points), `${pattern.patternId} ${l.id}`);
        assert.ok(siteOf(l.points[0], rect.get(l.source)) !== null && siteOf(l.points.at(-1), rect.get(l.target)) !== null);
      }
    }
  });
});

describe('PPTX 파일', () => {
  const build = (slides) => files(buildPptx(slides, { background: '#ffffff', text: '#17181b', iconPng: (name) => new TextEncoder().encode(name) }));
  it('View마다 슬라이드 한 장이고 관계가 모두 이어진다', () => {
    const m = model();
    const out = build([{ title: '하나 & 둘', scene: scene(m) }, { title: '둘', scene: scene(m) }]);
    assert.ok(out.has('ppt/slides/slide1.xml') && out.has('ppt/slides/slide2.xml') && !out.has('ppt/slides/slide3.xml'));
    assert.ok(out.get('ppt/slides/slide1.xml').includes('하나 &amp; 둘'));
    // 모든 관계 파일이 있는 파일을 가리키고, 쓴 rId가 모두 있다
    for (const [name, text] of out) if (name.endsWith('.rels')) {
      const owner = name.replace('_rels/', '').replace(/\.rels$/, ''), dir = `https://x/${owner}`;
      for (const [, target] of text.matchAll(/Target="([^"]+)"/g)) assert.ok(out.has(new URL(target, dir).pathname.slice(1)), `${name} → ${target}`);
      const ids = new Set([...text.matchAll(/ Id="([^"]+)"/g)].map((x) => x[1]));
      for (const [, id] of (out.get(owner) ?? '').matchAll(/r:(?:id|embed)="([^"]+)"/g)) assert.ok(ids.has(id), `${owner} ${id}`);
    }
    // 아이콘은 이름·색마다 한 번만 담는다
    assert.equal([...out.keys()].filter((n) => n.startsWith('ppt/media/')).length, 2);
  });
  it('도형 번호가 겹치지 않고, 연결선이 있는 상자를 가리킨다', () => {
    for (const p of patterns) {
      const text = build([{ title: 'x', scene: buildScene(p.modelFragment, p.modelFragment.views[0].id, options) }]).get('ppt/slides/slide1.xml');
      const ids = [...text.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
      assert.equal(new Set(ids).size, ids.length);
      for (const [, id] of text.matchAll(/<a:(?:st|end)Cxn id="(\d+)"/g)) assert.ok(ids.includes(id));
      assert.ok(!/NaN|undefined|Infinity/.test(text), p.patternId);
      const stack = [];
      for (const [, close, tag, self] of text.matchAll(/<(\/?)([\w:]+)[^<>]*?(\/?)>/g)) { if (close) assert.equal(stack.pop(), tag); else if (!self) stack.push(tag); }
      assert.equal(stack.length, 0);
    }
  });
  it('큰 그림은 슬라이드에 맞추고, 작은 그림은 지나치게 키우지 않는다', () => { assert.equal(slideScale({ w: 2400, h: 100 }), 0.5); assert.equal(slideScale({ w: 100, h: 100 }), 1.25); });
});

describe('파일', () => {
  it('ZIP 내용과 검사값이 맞다', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
    assert.deepEqual([...files(zip([{ name: 'a.txt', data: '가' }, { name: 'b/c.txt', data: '' }]))], [['a.txt', '가'], ['b/c.txt', '']]);
  });
  it('파일 이름에 쓸 수 없는 글자를 빼고 날짜를 붙인다', () => {
    assert.equal(exportFilename(['주문/결제: v1', '', 'Logical'], 'png', new Date(2026, 0, 5)), '주문 결제 v1_Logical_2026-01-05.png');
  });
  it('브라우저 한도를 넘지 않게 배율을 줄인다', () => { assert.equal(safeScale({ w: 1000, h: 500 }, 3), 3); assert.equal(safeScale({ w: 8000, h: 100 }, 3), 2); assert.ok(Math.abs(safeScale({ w: 10000, h: 10000 }, 3) - 1) < 1e-9); });
});
