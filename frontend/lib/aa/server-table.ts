// 붙여넣은 서버 표 → Deployment 배치안 (순수 함수). 표 원문은 여기서만 쓰고 저장하지 않는다.
// 사양이 같은 서버를 VM 한 개로 묶고 대수를 적는다. 표에 없는 연결은 추측하지 않는다.
import type { ArchitectureModel, Component, View, ViewNode } from './architecture-types';
import { boxTotals } from './aws-capacity.ts';
import { textWidth } from './diagram-geometry.ts';
import { cloneModel, MAX_DEPLOYMENT_VIEWS, deploymentViews, variantError, type ImportSummary, type NewId } from './model-ops.ts';

export const MAX_ROWS = 5000;
const MAX_COLUMNS = 100, MAX_TEXT = 120, DESCRIPTION_MAX = 4000;

export const FIELDS = {
  system: '시스템', env: '환경', role: '역할', name: '서버 이름', ip: 'IP', os: 'OS', cpu: 'vCPU', memory: '메모리', count: '대수', middleware: '미들웨어', db: 'DB',
} as const;
export type Field = keyof typeof FIELDS;
/** 열마다 어떤 값인지. null이면 쓰지 않는다 */
export type Mapping = (Field | null)[];

/** Excel에서 복사한 글(탭 구분)을 칸으로 나눈다. 탭이 없으면 쉼표로 나눈다. 줄바꿈이 든 칸은 따옴표로 묶여 온다 */
export function parseTable(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const separator = src.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false, started = false;
  const endCell = () => { row.push(cell.replace(/\s+/g, ' ').trim()); cell = ''; started = false; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"' && !started && closes(src, i, separator)) { quoted = true; started = true; }
    else if (ch === separator) endCell();
    else if (ch === '\n') endRow();
    else { cell += ch; started = true; }
  }
  if (cell || row.length) endRow();
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')]);
}
/** 여는 따옴표의 짝이 칸 끝에 있는지. 없으면 그냥 글자다 (예: 24" 모니터) */
function closes(src: string, start: number, separator: string) {
  for (let i = src.indexOf('"', start + 1); i >= 0; i = src.indexOf('"', i + 1)) {
    if (src[i + 1] === '"') { i++; continue; }
    return i + 1 === src.length || src[i + 1] === separator || src[i + 1] === '\n';
  }
  return false;
}

const HEADERS: [Field, RegExp][] = [
  ['ip', /(^|[^a-z])ip([^a-z]|$)|아이피/],
  ['count', /대수|수량|^(count|qty|ea)$/],
  ['cpu', /cpu|core|코어/],
  ['memory', /메모리|memory|^mem|^ram/],
  ['os', /^os|운영 ?체제/],
  ['middleware', /미들웨어|middleware/],
  ['db', /^db|데이터베이스|database/],
  ['env', /환경|^env|^stage$/],
  ['role', /역할|용도|^role/],
  ['name', /(서버|호스트|장비|vm) ?(명|이름)|host ?name|server ?name|^(이름|서버|호스트|host|server)$/],
  ['system', /시스템|업무|서비스|^system|^service|application/],
];
/** 제목 글자로 열을 짐작한다. 합계 열과 모르는 열은 쓰지 않는다 */
export function guessMapping(header: string[]): Mapping {
  const used = new Set<Field>();
  return header.map((title) => {
    const t = title.toLowerCase().replace(/_/g, ' ');
    if (/합계|^총|total/.test(t)) return null;
    const field = HEADERS.find(([key, re]) => re.test(t) && !used.has(key))?.[0] ?? null;
    if (field) used.add(field);
    return field;
  });
}
/** 앞 20줄에서 아는 제목이 가장 많은 줄. 두 개도 못 찾으면 첫 줄 */
export function guessHeader(rows: string[][]): number {
  let best = 0, score = 1;
  rows.slice(0, 20).forEach((row, i) => {
    const known = guessMapping(row).filter(Boolean).length;
    if (known > score) { best = i; score = known; }
  });
  return best;
}

const decimal = (s: string) => Number(s.replace(/,/g, ''));
const NUMBER = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
/** 빈칸은 null, 읽지 못하면 undefined. "2 x 8"처럼 뜻이 갈리는 값은 읽지 않는다 */
export function readCpu(text: string): number | null | undefined {
  if (!text || text === '-') return null;
  const m = text.match(new RegExp(`^${NUMBER}\\s*(?:v?cpus?|v?cores?|c|ea|개|코어)?$`, 'i'));
  return m ? decimal(m[1]) : undefined;
}
export function readMemory(text: string, header = ''): number | null | undefined {
  if (!text || text === '-') return null;
  const m = text.match(new RegExp(`^${NUMBER}\\s*(?:([tgm])(?:i?b)?)?$`, 'i'));
  if (!m) return undefined;
  const unit = (m[2] ?? header.match(/(?:^|[^a-z])([tgm])i?b(?:[^a-z]|$)/i)?.[1] ?? 'g').toLowerCase();
  return unit === 't' ? decimal(m[1]) * 1024 : unit === 'm' ? decimal(m[1]) / 1024 : decimal(m[1]);
}
export function readCount(text: string): number | undefined {
  if (!text || text === '-') return 1;
  const m = text.match(new RegExp(`^${NUMBER}\\s*(?:대|ea|개)?$`, 'i')), n = m ? decimal(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}

export type ServerGroup = {
  system: string; env: string; role: string; os: string; middleware: string; db: string;
  cpu: number | null; memory: number | null; count: number; names: string[]; ips: string[];
};
export type SkippedRow = { line: number; reason: string; text: string };
export type ServerTable = { groups: ServerGroup[]; skipped: SkippedRow[]; rows: number; blanks: number };

/** 제목 줄 아래를 읽어 같은 서버끼리 묶는다. fillDown이면 빈 시스템·환경 칸을 위 칸 값으로 채운다 (병합한 셀) */
export function readServers(rows: string[][], header: number, mapping: Mapping, fillDown = false): ServerTable {
  const column = (field: Field) => mapping.indexOf(field);
  const groups = new Map<string, ServerGroup>(), skipped: SkippedRow[] = [];
  const last = { system: '', env: '' };
  let read = 0, blanks = 0;
  rows.slice(header + 1).forEach((row, i) => {
    const line = header + i + 2;
    if (row.every((c) => !c)) return;
    const get = (field: Field) => (column(field) < 0 ? '' : row[column(field)] ?? '');
    const skip = (reason: string) => skipped.push({ line, reason, text: row.filter(Boolean).slice(0, 4).join(' · ').slice(0, 80) });
    if (/^(합계|소계|총계|총합|계|total|sum)$/i.test(row.find(Boolean)!)) return skip('합계 줄');
    if (row.every((c, k) => c === rows[header][k])) return skip('제목 줄 반복');

    const used = (Object.keys(FIELDS) as Field[]).filter((f) => get(f));
    if (!used.length) return skip('고른 열이 모두 비어 있음');
    const text = { system: get('system'), env: get('env') };
    for (const key of ['system', 'env'] as const) {
      if (text[key]) last[key] = text[key];
      else if (column(key) >= 0) { blanks++; if (fillDown) text[key] = last[key]; }
    }
    const long = used.find((f) => get(f).length > MAX_TEXT);
    if (long) return skip(`${FIELDS[long]} 칸이 ${MAX_TEXT}자를 넘음`);
    const cpu = readCpu(get('cpu')), memory = readMemory(get('memory'), rows[header][column('memory')]), count = readCount(get('count'));
    if (cpu === undefined) return skip(`vCPU를 읽지 못함: ${get('cpu')}`);
    if (memory === undefined) return skip(`메모리를 읽지 못함: ${get('memory')}`);
    if (count === undefined) return skip(`대수를 읽지 못함: ${get('count')}`);

    read++;
    const same = { ...text, role: get('role'), os: get('os'), middleware: get('middleware'), db: get('db') };
    const key = JSON.stringify([...Object.values(same).map((v) => v.toLowerCase()), cpu, memory]);
    const group = groups.get(key) ?? { ...same, cpu, memory, count: 0, names: [], ips: [] };
    group.count += count;
    if (get('name')) group.names.push(get('name'));
    if (get('ip')) group.ips.push(get('ip'));
    groups.set(key, group);
  });
  return { groups: [...groups.values()], skipped, rows: read, blanks };
}

export const tableError = (rows: string[][]) =>
  rows.length > MAX_ROWS ? `한 번에 ${MAX_ROWS.toLocaleString()}줄까지 넣을 수 있습니다.` : (rows[0]?.length ?? 0) > MAX_COLUMNS ? `열은 ${MAX_COLUMNS}개까지 읽습니다. 필요한 열만 복사해 주세요.` : null;

const STAGES: [string, RegExp][] = [
  ['prod', /^(운영|상용|prod|production|prd|real|live)$/i], ['staging', /^(검증|스테이징|staging|stg|stage|qa)$/i], ['dev', /^(개발|dev|development)$/i], ['local', /^(로컬|local)$/i],
];
const list = (label: string, values: string[]) => {
  let text = `${label}: `, used = 0;
  for (const v of values) { if (text.length + v.length > DESCRIPTION_MAX / 2) break; text += `${used ? ', ' : ''}${v}`; used++; }
  return used < values.length ? `${text} 외 ${values.length - used}개` : text;
};

type Box = { nodes: ViewNode[]; width: number; height: number };
const GAP = 24, PAD = { top: 48, side: 20, bottom: 24 };
/** 한 방향으로만 길어지지 않게, 전체가 가로로 조금 넓은 모양이 되는 줄 폭 */
const rowWidth = (boxes: Box[]) => Math.max(...boxes.map((b) => b.width), Math.sqrt(boxes.reduce((sum, b) => sum + (b.width + GAP) * (b.height + GAP), 0) * 1.8));
/** 왼쪽부터 놓고 폭을 넘으면 다음 줄로 내린다. 최상위 노드만 옮긴다 */
function flow(boxes: Box[], maxWidth: number, left = 0, top = 0): Box {
  let x = left, y = top, rowHeight = 0, right = left;
  const nodes: ViewNode[] = [];
  for (const box of boxes) {
    if (x > left && x + box.width > left + maxWidth) { x = left; y += rowHeight + GAP; rowHeight = 0; }
    const own = new Set(box.nodes.map((n) => n.id)), at = { x, y };
    nodes.push(...box.nodes.map((n) => (n.parentId && own.has(n.parentId) ? n : { ...n, position: { x: n.position.x + at.x, y: n.position.y + at.y } })));
    right = Math.max(right, x + box.width);
    rowHeight = Math.max(rowHeight, box.height);
    x += box.width + GAP;
  }
  return { nodes, width: right - left, height: y + rowHeight - top };
}
/** 묶음을 상자 안에 넣는다. 부모가 먼저 나오게 한다 */
function wrap(parent: ViewNode, boxes: Box[], maxWidth: number, minWidth: number): Box {
  const inside = flow(boxes, maxWidth, PAD.side, PAD.top);
  const width = Math.ceil(Math.max(inside.width + PAD.side * 2, minWidth)), height = Math.ceil(inside.height + PAD.top + PAD.bottom);
  return { width, height, nodes: [{ ...parent, width, height }, ...inside.nodes.map((n) => (n.parentId ? n : { ...n, parentId: parent.id }))] };
}

export type ServerFragment = { view: View; components: Record<string, Component>; servers: number };

/** 환경 > 시스템 > VM 순서의 배치안 하나를 만든다. 서버 이름과 IP는 고른 경우에만 설명에 적는다 */
export function serverFragment(groups: ServerGroup[], options: { variant: string; names: boolean; ips: boolean }, newId: NewId): ServerFragment {
  const components: Record<string, Component> = {};
  const add = (c: Omit<Component, 'id' | 'requirementIds' | 'decisionIds'>) => { const id = newId('cmp'); components[id] = { ...c, id, requirementIds: [], decisionIds: [] }; return id; };
  const node = (rest: Partial<ViewNode>): ViewNode => ({ id: newId('nd'), kind: 'component', position: { x: 0, y: 0 }, ...rest });
  const by = (rows: ServerGroup[], key: 'env' | 'system') => {
    const out = new Map<string, ServerGroup[]>();
    for (const g of rows) { const k = g[key].toLowerCase(); out.set(k, [...(out.get(k) ?? []), g]); }
    return [...out.values()];
  };

  const envBoxes = by(groups, 'env').flatMap((inEnv): Box[] => {
    const systems = by(inEnv, 'system').flatMap((inSystem): Box[] => {
      const used = new Map<string, number>();
      const vms = inSystem.map((g): Box => {
        const base = g.role || g.system || '서버', nth = (used.get(base) ?? 0) + 1;
        used.set(base, nth);
        const custom = { ...(g.middleware ? { 미들웨어: g.middleware } : {}), ...(g.db ? { DB: g.db } : {}) };
        const description = [options.names && g.names.length ? list('서버 이름', g.names) : '', options.ips && g.ips.length ? list('IP', g.ips) : ''].filter(Boolean).join('\n');
        const id = add({
          type: 'dep.vm', layer: 'deployment', name: nth > 1 ? `${base.slice(0, MAX_TEXT - 5)} ${nth}` : base,
          properties: { ...(g.os ? { os: g.os } : {}), ...(g.cpu === null ? {} : { cpu: g.cpu }), ...(g.memory === null ? {} : { memoryGb: g.memory }), count: g.count },
          ...(Object.keys(custom).length ? { custom } : {}), ...(description ? { description } : {}),
        });
        return { nodes: [node({ componentId: id, width: 80, height: 80 })], width: 80, height: 80 };
      });
      // 상자 제목 줄에 이름과 사양이 함께 들어가는 폭으로 맞춘다
      const model = { components, relations: {}, views: [], flows: {} } as unknown as ArchitectureModel;
      const all = vms.flatMap((b) => b.nodes);
      const totals = boxTotals(model, { id: '', kind: 'deployment', name: '', nodes: all, edges: [] });
      const width = Math.ceil(Math.min(640, Math.max(240, ...all.map((n) => textWidth(components[n.componentId!].name, 13) * 1.1 + textWidth(totals.get(n.id) ?? '', 12) * 1.1 + 96))));
      for (const box of vms) { box.width = width; box.nodes[0].width = width; }
      const label = inSystem[0].system;
      const columns = Math.min(Math.ceil(Math.sqrt(vms.length)), 4);
      const maxWidth = columns * (width + GAP) - GAP;
      return label ? [wrap(node({ kind: 'group', label }), vms, maxWidth, textWidth(label, 13) + 80)] : [flow(vms, maxWidth)];
    });
    const env = inEnv[0].env;
    if (!env) return systems;
    const stage = STAGES.find(([, re]) => re.test(env))?.[0];
    const id = add({ type: 'dep.environment', layer: 'deployment', name: env, properties: stage ? { stage } : {} });
    return [wrap(node({ componentId: id }), systems, rowWidth(systems), textWidth(env, 13) + 320)];
  });
  const placed = flow(envBoxes, rowWidth(envBoxes), 40, 40);
  return {
    components, servers: groups.reduce((sum, g) => sum + g.count, 0),
    view: { id: newId('view').replace(/^view_/, 'view_dep_'), kind: 'deployment', name: 'Deployment', variant: options.variant.trim(), nodes: placed.nodes, edges: [] },
  };
}

/** 만든 배치안을 모델에 더한다. 있던 View와 컴포넌트는 그대로다 */
export function insertServers(model: ArchitectureModel, fragment: ServerFragment): { model: ArchitectureModel; summary: ImportSummary } | { error: string } {
  if (deploymentViews(model).length >= MAX_DEPLOYMENT_VIEWS) return { error: `배치안은 최대 ${MAX_DEPLOYMENT_VIEWS}개입니다. 하나를 지운 뒤 넣어 주세요.` };
  const error = variantError(model, fragment.view.variant ?? '');
  if (error) return { error };
  const next = cloneModel(model);
  Object.assign(next.components, structuredClone(fragment.components));
  next.views.push(structuredClone(fragment.view));
  const nodes = fragment.view.nodes;
  return { model: next, summary: {
    newComponents: Object.keys(fragment.components).length, reused: 0, newRelations: 0, skippedRelations: 0,
    newNodes: nodes.filter((n) => n.kind === 'component').length, newGroups: nodes.filter((n) => n.kind === 'group').length, servers: fragment.servers,
  } };
}
