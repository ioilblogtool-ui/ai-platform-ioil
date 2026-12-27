// 제안서용 슬라이드: 범례, 표지·목록, 큰 그림 나누기
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { edgeMarks } from '../../lib/aa/boundary.ts';
import { buildScene, legendScene, withLegend } from '../../lib/aa/diagram-scene.ts';
import { textWidth } from '../../lib/aa/diagram-geometry.ts';
import { buildPptx } from '../../lib/aa/pptx.ts';
import { AREA, buildSlides, sceneSpot, SMALL_TEXT, smallestPoint } from '../../lib/aa/slides.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const css = fs.readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tokens = (selector) => { const at = css.indexOf(selector); return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]])); };
const palette = { ...tokens('[data-theme="light"], body'), ...tokens('[data-service="aa"] {\n'), ...tokens('[data-service="aa"][data-theme="light"] {') };

/** cols × rows 격자. 왼쪽 절반과 오른쪽 절반이 각각 상자 안에 있고, 옆 칸으로 호출한다 */
function grid(cols, rows) {
  const components = {}, relations = {}, nodes = [], edges = [];
  const half = Math.ceil(cols / 2), w = 300, h = 160;
  nodes.push({ id: 'left', kind: 'group', label: '왼쪽', position: { x: 0, y: 0 }, width: half * w, height: rows * h + 60 });
  nodes.push({ id: 'right', kind: 'group', label: '오른쪽', position: { x: half * w + 40, y: 0 }, width: (cols - half) * w, height: rows * h + 60 });
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const id = `c${c}_${r}`, left = c < half;
    components[id] = { id, type: c === cols - 1 ? 'database' : 'service', layer: 'logical', name: `서비스 ${c}-${r}`, properties: {}, requirementIds: [], decisionIds: [] };
    nodes.push({ id: `n${c}_${r}`, kind: 'component', componentId: id, parentId: left ? 'left' : 'right', position: { x: (left ? c : c - half) * w + 40, y: r * h + 50 } });
    if (c) { const rid = `r${c}_${r}`; relations[rid] = { id: rid, type: 'calls', from: `c${c - 1}_${r}`, to: id, mode: c % 2 ? 'sync' : 'async', requirementIds: [], ...(c === cols - 1 ? { dataClass: 'personal' } : {}) }; edges.push({ id: `e${c}_${r}`, relationId: rid }); }
  }
  return { schemaVersion: 1, flows: {}, components, relations, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes, edges }] };
}
const make = (m, o = {}) => buildSlides(m, m.views, { palette, level: 'detail', registry, notes: true, marks: (id) => edgeMarks(m, id, null), hidden: () => new Set(), legend: true, split: true, cover: null, ...o });

describe('범례', () => {
  it('그림에 쓰인 표시만 넣는다', () => {
    const labels = (m, hiddenLines) => buildScene(m, 'view_logical', { palette, level: 'detail', registry, marks: edgeMarks(m, 'view_logical', null), hiddenLines }).legend.map((l) => l.label);
    assert.deepEqual(labels(grid(3, 1)), ['동기 호출', '비동기 호출', '개인정보(personal)', 'Service', 'Database']);
    assert.deepEqual(labels(grid(3, 1), new Set(['data'])), ['동기 호출', 'Service', 'Database']);
  });
  it('폭을 넘으면 줄을 바꾸고 칸이 겹치지 않는다', () => {
    const { boxes: [box], bounds } = legendScene(Array.from({ length: 14 }, (_, i) => ({ label: `이름이 조금 긴 유형 ${i}`, icon: { name: 'database', color: '#000000' } })), 600, palette);
    assert.equal(bounds.w, 600);
    for (const [i, t] of box.tags.entries()) {
      assert.ok(t.x + t.w <= 600 && t.y + t.h <= bounds.h && textWidth(t.text, 12) <= t.w);
      for (const u of box.tags.slice(i + 1)) assert.ok(u.y !== t.y || u.x >= t.x + t.w);
    }
    assert.ok(new Set(box.tags.map((t) => t.y)).size > 1);
  });
  it('이미지에는 그림 아래에 붙이고 범위를 늘린다', () => {
    const scene = buildScene(grid(3, 1), 'view_logical', { palette, level: 'detail', registry }), out = withLegend(scene, palette);
    const box = out.boxes.at(-1);
    assert.ok(out.bounds.h > scene.bounds.h && box.y >= Math.max(...scene.boxes.map((b) => b.y + b.h)));
    assert.ok(box.y + box.h <= out.bounds.y + out.bounds.h && box.x + box.w <= out.bounds.x + out.bounds.w);
  });
});

describe('장 나누기', () => {
  it('작은 그림은 한 장이다', () => assert.equal(make(grid(3, 2)).length, 1));

  it('큰 그림은 전체 뒤에 나눈 장이 붙고, 노드가 빠지거나 두 번 나오지 않는다', () => {
    const m = grid(12, 6), [whole, ...parts] = make(m);
    assert.ok(smallestPoint(whole) < SMALL_TEXT && parts.length > 1);
    assert.equal(whole.title, 'Logical · 전체');
    assert.deepEqual(parts.map((p) => p.title), parts.map((_, i) => `Logical (${i + 1}/${parts.length})`));
    for (const p of parts) assert.ok(smallestPoint(p) >= SMALL_TEXT, `${p.title} ${smallestPoint(p)}`);
    const ids = parts.flatMap((p) => p.scene.boxes.filter((b) => b.role === 'component').map((b) => b.id));
    assert.deepEqual([...ids].sort(), m.views[0].nodes.filter((n) => n.kind === 'component').map((n) => n.id).sort());
  });

  it('노드 자리는 전체 그림과 같고, 줄인 상자는 원래 상자 안에서 자식을 감싼다', () => {
    const m = grid(12, 6), [whole, ...parts] = make(m);
    const of = new Map(whole.scene.boxes.map((b) => [b.id, b]));
    const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
    for (const p of parts) {
      const boxes = new Map(p.scene.boxes.map((b) => [b.id, b]));
      for (const b of p.scene.boxes) {
        if (b.role === 'component') assert.deepEqual([b.x, b.y], [of.get(b.id).x, of.get(b.id).y]);
        else assert.ok(inside(b, of.get(b.id)));
        const parent = m.views[0].nodes.find((n) => n.id === b.id).parentId;
        if (parent) assert.ok(inside(b, boxes.get(parent)));
      }
    }
  });

  it('끊긴 관계는 양쪽 장에 글로 적고, 관계는 그림이나 글 어디에든 있다', () => {
    const m = grid(12, 6), [whole, ...parts] = make(m);
    const drawn = new Set(parts.flatMap((p) => p.scene.lines.map((l) => l.id)));
    const missing = whole.scene.lines.filter((l) => !drawn.has(l.id));
    assert.ok(missing.length > 0);
    assert.equal(parts.flatMap((p) => p.scene.lines).length + missing.length, whole.scene.lines.length);
    assert.ok(parts.filter((p) => p.texts.some((t) => t.text.startsWith('다른 장으로 이어지는 관계: '))).length >= 2);
  });

  it('범례 때문에 조금 작아진 그림은 나누지 않는다', () => {
    const m = grid(3, 1), h = 712;
    m.views[0].nodes.forEach((n) => { if (n.kind === 'group') n.height = h; });
    const slides = make(m);
    assert.ok(smallestPoint(slides[0]) < SMALL_TEXT && smallestPoint({ scene: slides[0].scene }) >= SMALL_TEXT);
    assert.equal(slides.length, 1);
  });

  it('끄면 나누지 않는다', () => assert.equal(make(grid(12, 6), { split: false }).length, 1));

  it('원래 모델을 바꾸지 않는다', () => { const m = grid(12, 6), before = structuredClone(m); make(m); assert.deepEqual(m, before); });

  it('컴포넌트 400개도 끝난다', () => {
    const m = grid(20, 20), slides = make(m);
    assert.ok(slides.slice(1).every((s) => smallestPoint(s) >= SMALL_TEXT));
  });
});

describe('표지·목록·자리', () => {
  it('목록의 쪽 번호가 실제 장과 맞다', () => {
    const m = grid(12, 6);
    for (let i = 0; i < 40; i++) m.views.push({ id: `v${i}`, kind: 'deployment', name: 'x', variant: `배치안 ${i}`, nodes: [{ id: `d${i}`, kind: 'note', text: '메모', position: { x: 0, y: 0 } }], edges: [] });
    const slides = make(m, { cover: { project: '주문 <시스템>', date: '2026년 1월 5일' } });
    assert.equal(slides[0].title, '주문 <시스템>');
    const toc = slides.filter((s) => s.title.startsWith('목록'));
    assert.equal(toc.length, 2);
    const texts = toc.flatMap((s) => s.texts);
    for (let i = 0; i < texts.length; i += 2) assert.ok(slides[Number(texts[i + 1].text) - 1].title.startsWith(texts[i].text), texts[i].text);
    assert.equal(texts.length, m.views.length * 2);
  });
  it('그림·안내·범례가 겹치지 않는다', () => {
    for (const s of make(grid(12, 6), { hidden: () => new Set(['data']) })) {
      const { k, y } = sceneSpot(s.scene, s.area), bottom = (s.scene.bounds.y + s.scene.bounds.h) * k + y;
      assert.ok(bottom <= Math.min(...s.texts.map((t) => t.y), s.legend.y) + 0.01);
      assert.ok(s.texts.every((t) => t.y + t.h <= s.legend.y));
      assert.ok(s.legend.y + s.legend.scene.bounds.h <= AREA.y + AREA.h);
    }
  });
  it('숨긴 용도를 적는다', () => {
    const texts = make(grid(3, 1), { hidden: () => new Set(['data', 'metrics']) })[0].texts.map((t) => t.text);
    assert.deepEqual(texts, ['숨긴 연결선: 데이터 1개']);
  });
  it('PPTX로 쓰면 도형 번호가 겹치지 않고 태그가 닫힌다', () => {
    const bytes = buildPptx(make(grid(12, 6), { cover: { project: 'A & B', date: '2026' } }), { background: '#ffffff', text: '#17181b', muted: '#4f545e', iconPng: () => new Uint8Array(1) });
    const all = new TextDecoder().decode(bytes), slides = [...all.matchAll(/<p:sld [\s\S]*?<\/p:sld>/g)].map((m) => m[0]);
    assert.ok(slides.length > 4 && slides[0].includes('A &amp; B') && slides[1].includes('목록'));
    for (const text of slides) {
      const ids = [...text.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
      assert.equal(new Set(ids).size, ids.length);
      assert.ok(!/NaN|undefined|Infinity|var\(/.test(text));
      const stack = [];
      for (const [, close, tag, self] of text.matchAll(/<(\/?)([\w:]+)[^<>]*?(\/?)>/g)) { if (close) assert.equal(stack.pop(), tag); else if (!self) stack.push(tag); }
      assert.equal(stack.length, 0);
    }
    assert.ok(slides[2].includes('type="slidenum"'));
  });
});
