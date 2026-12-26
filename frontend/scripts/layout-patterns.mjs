// 패턴 파일(backend/lib/aa/patterns/*.json)의 노드 좌표를 자동 정렬로 다시 계산해 적는다.
// 패턴의 컴포넌트나 관계를 고친 뒤 실행한다: node scripts/layout-patterns.mjs
import fs from 'node:fs';
import ELK from 'elkjs/lib/elk.bundled.js';
import { layoutView } from '../lib/aa/auto-layout.ts';

const dir = new URL('../../backend/lib/aa/patterns/', import.meta.url);
const registry = JSON.parse(fs.readFileSync(new URL('../../backend/lib/aa/type-registry.json', import.meta.url), 'utf8'));

/** 짧은 값은 한 줄로 적어 파일을 읽기 쉽게 둔다 */
function format(value, indent = '') {
  const line = JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ');
  if (value === null || typeof value !== 'object' || line.length + indent.length <= 150) return line;
  const inner = `${indent}  `;
  const [open, close] = Array.isArray(value) ? '[]' : '{}';
  const items = Array.isArray(value) ? value.map((v) => format(v, inner)) : Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${format(v, inner)}`);
  return `${open}\n${items.map((item) => inner + item).join(',\n')}\n${indent}${close}`;
}

for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
  const url = new URL(file, dir);
  const pattern = JSON.parse(fs.readFileSync(url, 'utf8'));
  for (const view of pattern.modelFragment.views) {
    const placed = await layoutView(pattern.modelFragment, view.id, { direction: 'RIGHT', registry }, (graph) => new ELK().layout(graph));
    for (const node of view.nodes) {
      const p = placed.get(node.id);
      if (!p) continue;
      node.position = { x: Math.round(p.x), y: Math.round(p.y) };
      if (node.width !== undefined) Object.assign(node, { width: Math.ceil(p.width), height: Math.ceil(p.height) });
    }
  }
  fs.writeFileSync(url, `${format(pattern)}\n`);
  console.log(file);
}
