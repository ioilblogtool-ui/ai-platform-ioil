// AS-IS/TO-BE 대응표: 두 실행 구성을 Logical 컴포넌트를 기준으로 짝짓는다. 적힌 값에서만 계산하고 저장하지 않는다.
// 한쪽 값이 비어 있으면 바뀌었다고 하지 않고 '적지 않음'으로 남긴다. TO-BE에 없는 것도 없앤다는 뜻으로 단정하지 않는다.
import type { ArchitectureModel, Component, TypeRegistry, View } from './architecture-types';
import { DB_ROLE_LABEL, K8S_REPLICATED, K8S_WORKLOADS, machineOf, managedCount, rdsEngine, RDS_ROLE_LABEL, REPLICATION_LABEL, scheduleLine, STORAGE_LABEL } from './aws-capacity.ts';
import { factRows, planFacts } from './compare-plans.ts';
import { layerCoverage, type RunLayer, type RunPlan } from './layer-links.ts';
import { realizesTargets } from './model-ops.ts';
import type { Cell, Sheet } from './xlsx.ts';

export type TransitionStatus = 'moved' | 'changed' | 'added' | 'removed' | 'none' | 'same';
/** 화면·Excel에 나오는 순서 */
export const TRANSITION_STATUS: { key: TransitionStatus; label: string; hint: string }[] = [
  { key: 'moved', label: '실행 방식 바뀜', hint: 'VM에서 K8s로 옮기는 것처럼 올라가는 곳의 종류가 다릅니다' },
  { key: 'changed', label: '구성 바뀜', hint: '실행 방식은 같고 기술·실행 수·사양이 다릅니다' },
  { key: 'added', label: 'TO-BE에만 있음', hint: 'AS-IS에 배치하지 않았습니다' },
  { key: 'removed', label: 'AS-IS에만 있음', hint: 'TO-BE에 배치하지 않았습니다. 없앨 것인지, 빠뜨린 것인지 확인하세요' },
  { key: 'none', label: '둘 다 없음', hint: '어느 쪽에도 배치하지 않았습니다' },
  { key: 'same', label: '차이 없음', hint: '적힌 값에서 다른 점이 없습니다' },
];
export const statusLabel = (key: TransitionStatus) => TRANSITION_STATUS.find((s) => s.key === key)!.label;

export type FieldKey = 'kind' | 'place' | 'tech' | 'runs' | 'spec';
export const FIELDS: { key: FieldKey; label: string }[] = [
  { key: 'kind', label: '실행 방식' }, { key: 'place', label: '위치' }, { key: 'tech', label: '기술' }, { key: 'runs', label: '실행 수' }, { key: 'spec', label: '서버·사양' },
];
/** 배치안마다 상자 이름이 다르므로 위치는 보여 주기만 하고 바뀐 것으로 세지 않는다 */
const COMPARED: FieldKey[] = ['kind', 'tech', 'runs', 'spec'];

export type TransitionSide = Record<FieldKey, string> & { viewId: string; componentId: string; /** 서버 대수를 모두 적었는가. 서버가 없으면 null */ counted: boolean | null };
export type TransitionRow = {
  id: string; name: string; type: string; status: TransitionStatus;
  from: TransitionSide | null; to: TransitionSide | null;
  /** 양쪽에 다 적혀 있고 값이 다른 항목 */
  changed: FieldKey[];
  /** 한쪽에만 적혀 있어 비교하지 못한 항목 */
  unknown: FieldKey[];
};
export type Loose = { name: string; type: string; view: string };
export type Transition = {
  from: RunPlan; to: RunPlan; rows: TransitionRow[];
  counts: Record<TransitionStatus, number>;
  /** Logical과 이어지지 않아 짝지을 수 없는 구성 */
  loose: { from: Loose[]; to: Loose[] };
  facts: { label: string; values: string[]; same: boolean }[];
};

type Options = { registry?: TypeRegistry | null; layers?: readonly RunLayer[] };
export const transitionPlans = (model: ArchitectureModel, layers?: readonly RunLayer[]): RunPlan[] => layerCoverage(model, layers).plans;

const NOW = /as-?is|현재|현행|기존/i, NEXT = /to-?be|목표|신규|전환|초안/i;
// 적어 둔 단계가 이름에서 어림한 것보다 먼저다
const isNow = (p: RunPlan) => (p.stage ? p.stage === 'asis' : NOW.test(p.label));
const isNext = (p: RunPlan) => (p.stage ? p.stage !== 'asis' : NEXT.test(p.label));
/** 처음 보여 줄 두 안. 단계나 이름으로 알 수 있으면 그대로, 아니면 보던 것을 TO-BE로 */
export function defaultTransition(plans: RunPlan[], currentViewId?: string | null): [string, string] | null {
  if (plans.length < 2) return null;
  const current = plans.find((p) => currentViewId && p.viewIds.includes(currentViewId));
  const from = (current && isNow(current) ? current : undefined) ?? plans.find((p) => p !== current && p.stage === 'asis') ?? plans.find((p) => p !== current && isNow(p)) ?? plans.find((p) => p !== current && !isNext(p)) ?? plans.find((p) => p !== current)!;
  const to = (current !== from ? current : undefined) ?? plans.find((p) => p !== from && p.stage === 'tobe') ?? plans.find((p) => p !== from && isNext(p)) ?? plans.find((p) => p !== from)!;
  return [from.key, to.key];
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const round = (n: number) => Math.round(n * 100) / 100;
const joined = (values: string[], by = ', ') => [...new Set(values.filter(Boolean))].join(by);
const plain = (v: string) => v.toLowerCase().replace(/\s+/g, ' ');

type Spot = { view: View; node: View['nodes'][number]; component: Component; ancestors: { id: string; component?: Component; name: string }[] };

function spotsOf(model: ArchitectureModel, spots: { viewId: string; nodeId: string }[]): Spot[] {
  return spots.flatMap(({ viewId, nodeId }) => {
    const view = model.views.find((v) => v.id === viewId), byId = new Map(view?.nodes.map((n) => [n.id, n]));
    const node = byId.get(nodeId), component = node?.componentId ? model.components[node.componentId] : undefined;
    if (!view || !node || !component) return [];
    const ancestors: Spot['ancestors'] = [], seen = new Set([node.id]);
    for (let p = node.parentId ? byId.get(node.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
      seen.add(p.id);
      const c = p.componentId ? model.components[p.componentId] : undefined;
      ancestors.unshift({ id: p.id, component: c, name: c?.name ?? p.label ?? '' });
    }
    return [{ view, node, component, ancestors }];
  });
}

const MACHINE: Record<string, string> = { 'dep.host': '물리 서버', 'dep.vm': 'VM', 'aws.ec2': 'EC2' };
function sideOf(spots: Spot[], label: (type: string) => string): TransitionSide | null {
  if (!spots.length) return null;
  // 서버는 여러 실행 요소가 함께 쓸 수 있어 상자마다 한 번만 센다
  const machines = new Map<string, Component>();
  const hostOf = (s: Spot) => (MACHINE[s.component.type] ? { id: s.node.id, component: s.component } : [...s.ancestors].reverse().find((a) => a.component && MACHINE[a.component.type]));
  const kinds = spots.map((s) => {
    const host = hostOf(s);
    if (host?.component) machines.set(host.id, host.component);
    const inside = host?.component && host.component !== s.component ? MACHINE[host.component.type] : s.component.type === 'dep.process' ? s.ancestors.findLast((a) => a.component?.type === 'dep.platform') && '플랫폼' : '';
    return inside ? `${inside}의 ${label(s.component.type)}` : label(s.component.type);
  });
  const runs = spots.map(({ component: { type, properties: p = {} } }) => managedCount({ type, properties: p }) ?? (K8S_REPLICATED.has(type) ? p.replicas : type === 'dep.process' || type === 'dep.database' ? p.instances : undefined));
  const sizes = [...machines.values()].map((c) => ({ label: MACHINE[c.type], ...machineOf(c)! }));
  const counted = sizes.length ? sizes.every((m) => m.counted) : null;
  const servers = !counted ? [] : joined(sizes.map((m) => m.label)).split(', ').filter(Boolean).map((name) => `${name} ${sizes.filter((m) => m.label === name).reduce((n, m) => n + m.count, 0)}대`);
  const sized = sizes.length > 0 && counted && sizes.every((m) => m.cpu !== null && m.memoryGb !== null);
  // 대수를 모르면 합계 대신 적힌 대당 사양만 보인다
  const each = sizes.map((m) => [m.cpu !== null && `${round(m.cpu)} vCPU`, m.memoryGb !== null && `${round(m.memoryGb)} GiB`].filter(Boolean).join(' · ')).filter(Boolean);
  const own = spots.map(({ component: { type, properties: p = {} } }) => {
    if (K8S_WORKLOADS.has(type)) { const each = [text(p.cpuRequest), text(p.memoryRequest)].filter(Boolean).join(' · '); return [scheduleLine(p), each && `Pod당 ${each}`, text(p.volumeSize) && `볼륨 ${text(p.volumeSize)}`].filter(Boolean).join(' · '); }
    if (type === 'dep.database') return [DB_ROLE_LABEL[text(p.role)], REPLICATION_LABEL[text(p.replication)]].filter(Boolean).join(' · ');
    if (type === 'k8s.pvc') return text(p.capacity);
    if (type === 'dep.storage') return [STORAGE_LABEL[text(p.kind)], text(p.capacity)].filter(Boolean).join(' · ');
    return [type === 'aws.rds' && RDS_ROLE_LABEL[text(p.role)], text(p.instanceClass) || text(p.nodeType) || (type === 'aws.msk' && text(p.instanceType)) || text(p.plan), type === 'aws.msk' && isNumber(p.zones) && `가용 영역 ${p.zones}곳`, p.multiAz === true && 'Multi-AZ'].filter(Boolean).join(' · ');
  });
  return {
    viewId: spots[0].view.id, componentId: spots[0].component.id, counted,
    kind: joined(kinds),
    place: joined(spots.map((s) => s.ancestors.map((a) => a.name).filter(Boolean).join(' / ')), '\n'),
    tech: joined(spots.map(({ component: c }) => text(c.technology) || (c.type === 'aws.rds' && rdsEngine(c.properties ?? {})) || [c.type === 'aws.msk' ? 'Kafka' : text(c.properties?.engine), text(c.properties?.version)].filter(Boolean).join(' ') || text(c.properties?.runtime) || text(c.properties?.service) || (c.type === 'aws.ec2' ? text(c.properties?.os) : ''))),
    // 하나라도 적지 않았으면 합계를 알 수 없다
    runs: runs.every(isNumber) ? `${(runs as number[]).reduce((a, b) => a + b, 0)}개` : '',
    spec: [...servers, sized && `${round(sizes.reduce((n, m) => n + m.cpu! * m.count, 0))} vCPU · ${round(sizes.reduce((n, m) => n + m.memoryGb! * m.count, 0))} GiB`, counted === false && each.length > 0 && `대당 ${joined(each)} (대수 적지 않음)`, joined(own)].filter(Boolean).join(' · '),
  };
}

function looseIn(model: ArchitectureModel, plan: RunPlan, registry: TypeRegistry | null, label: (type: string) => string): Loose[] {
  return plan.viewIds.flatMap((id) => {
    const view = model.views.find((v) => v.id === id)!;
    const parents = new Set(view.nodes.map((n) => n.parentId));
    return view.nodes.flatMap((n) => {
      const c = n.componentId ? model.components[n.componentId] : undefined;
      if (!c || c.layer === 'logical' || realizesTargets(model, c.id).length) return [];
      // 구역·서브넷 같은 상자는 빼고, 서버는 안에 아무것도 없을 때만 넣는다
      if (registry?.types[c.type]?.container && (!MACHINE[c.type] || parents.has(n.id))) return [];
      return [{ name: c.name, type: label(c.type), view: view.variant ?? view.name }];
    });
  });
}

export function transition(model: ArchitectureModel, fromKey: string, toKey: string, { registry = null, layers }: Options = {}): Transition | null {
  const { plans, rows: covered } = layerCoverage(model, layers);
  const a = plans.findIndex((p) => p.key === fromKey), b = plans.findIndex((p) => p.key === toKey);
  if (a < 0 || b < 0 || a === b) return null;
  // K8s Deployment·Service는 배치 탭·Logical 타입과 이름이 같아 앞에 K8s를 붙인다
  const label = (type: string) => `${type.startsWith('k8s.') ? 'K8s ' : ''}${registry?.types[type]?.label ?? type}`;
  const rows = covered.filter((r) => !r.external || r.spots[a].length || r.spots[b].length).map((r): TransitionRow => {
    const from = sideOf(spotsOf(model, r.spots[a]), label), to = sideOf(spotsOf(model, r.spots[b]), label);
    // 한쪽만 대수를 적었으면 사양 글자가 달라도 바뀐 것이 아니다
    const halfCounted = (k: FieldKey) => k === 'spec' && from?.counted !== to?.counted && (from?.counted === false || to?.counted === false);
    const changed = from && to ? COMPARED.filter((k) => from[k] && to[k] && !halfCounted(k) && plain(from[k]) !== plain(to[k])) : [];
    const unknown = from && to ? COMPARED.filter((k) => Boolean(from[k]) !== Boolean(to[k]) || (halfCounted(k) && plain(from[k]) !== plain(to[k]))) : [];
    const status: TransitionStatus = !from && !to ? 'none' : !from ? 'added' : !to ? 'removed' : changed.includes('kind') ? 'moved' : changed.length ? 'changed' : 'same';
    return { id: r.id, name: r.name, type: label(model.components[r.id].type), status, from, to, changed, unknown };
  });
  const order = TRANSITION_STATUS.map((s) => s.key);
  rows.sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status) || x.name.localeCompare(y.name, 'ko'));
  const settings = { registry, ...(layers ? { layers } : {}) };
  return {
    from: plans[a], to: plans[b], rows,
    counts: Object.fromEntries(order.map((k) => [k, rows.filter((r) => r.status === k).length])) as Record<TransitionStatus, number>,
    loose: { from: looseIn(model, plans[a], registry, label), to: looseIn(model, plans[b], registry, label) },
    facts: factRows([fromKey, toKey].map((viewId) => ({ name: '', viewId, chosen: false, effort: null, cost: '', pros: '', cons: '', facts: planFacts(model, viewId, settings) }))),
  };
}

/** Excel 시트 세 장: 대응표, 전체 비교, 짝지을 수 없는 구성 */
export function transitionSheets(t: Transition): Sheet[] {
  const cols = (...list: [string, number][]) => list.map(([title, width]) => ({ title, width }));
  const pair = FIELDS.flatMap((f): [string, number][] => [[`AS-IS ${f.label}`, 24], [`TO-BE ${f.label}`, 24]]);
  const names = (keys: FieldKey[]) => FIELDS.filter((f) => keys.includes(f.key)).map((f) => f.label).join(', ');
  return [
    { name: '전환 대응표', columns: cols(['컴포넌트', 26], ['유형', 16], ['구분', 16], ['다른 항목', 22], ['한쪽만 적은 항목', 20], ...pair),
      rows: t.rows.map((r): Cell[] => [r.name, r.type, statusLabel(r.status), names(r.changed) || null, names(r.unknown) || null, ...FIELDS.flatMap((f) => [r.from?.[f.key] || null, r.to?.[f.key] || null])]) },
    { name: '전체 비교', columns: cols(['항목', 20], [`AS-IS · ${t.from.label}`, 50], [`TO-BE · ${t.to.label}`, 50]), rows: t.facts.map((f): Cell[] => [f.label, ...f.values.map((v) => v || null)]) },
    { name: '이어지지 않은 구성', columns: cols(['구분', 10], ['배치안', 26], ['이름', 28], ['유형', 20]),
      rows: (['from', 'to'] as const).flatMap((side) => t.loose[side].map((x): Cell[] => [side === 'from' ? 'AS-IS' : 'TO-BE', x.view, x.name, x.type])) },
  ];
}
