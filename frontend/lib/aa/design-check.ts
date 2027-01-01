// 설계 점검: 적어 둔 값만으로 알 수 있는 빈틈을 모은다. 저장·발행을 막지 않고, 결과도 저장하지 않는다.
// 모양이 틀린 모델은 backend/lib/aa/architecture-validator.js가 막는다. 여기서는 모양은 맞지만 확인할 것만 찾는다.
// 위험(risk)은 적힌 값이 문제인 것, 미기재(blank)는 값이 없어 판단하지 못한 것. 둘을 섞지 않는다.
import type { ArchitectureModel, Component, Relation, Requirement, ValidationIssue, View, ViewNode } from './architecture-types';
import { K8S_REPLICATED, managedCount } from './aws-capacity.ts';
import { STAGE_VIEW_KINDS } from './basis.ts';
import { edgeMarks } from './boundary.ts';
import { componentPath, ROOT_VIEW } from './detail-views.ts';
import { layerCoverage, type RunLayer } from './layer-links.ts';
import { eksPlacements, realizesTargets } from './model-ops.ts';

export const CHECK_RULES = [
  { key: 'spof', label: '한 대뿐인 구성', hint: '멈추면 대신할 것이 없는 곳입니다. 개발·스테이징 환경은 보지 않습니다.' },
  { key: 'auth', label: '인증·암호화', hint: '개인·민감 데이터가 오가거나 신뢰 경계를 넘는 호출만 봅니다.' },
  { key: 'timeout', label: 'Timeout', hint: '응답을 기다리는 동기 호출만 봅니다. 화면에서 시작하는 호출은 뺍니다.' },
  { key: 'model', label: 'AI 모델 대체 경로', hint: '모델이 멈추거나 한도를 넘었을 때의 동작입니다.' },
  { key: 'placement', label: '배치 누락', hint: 'Logical 컴포넌트가 어디에서 도는지 이어져 있는지 봅니다.' },
  { key: 'basis', label: '근거', hint: '당시 구성으로 적은 배치안이 있는데 ‘확인 필요’로 남아 있는 것입니다. 제안에만 그린 것은 보지 않습니다.' },
  { key: 'requirement', label: '요구사항 미대응', hint: '컴포넌트·관계·API Flow·배포 기준 어디에도 연결하지 않은 요구사항입니다.' },
] as const;
export type CheckRule = (typeof CHECK_RULES)[number]['key'];
export type CheckLevel = 'risk' | 'blank';
export type CheckTarget =
  | { kind: 'node'; viewId: string; nodeId: string }
  | { kind: 'relation'; relationId: string }
  | { kind: 'requirement'; id: string };
/** id는 같은 문제면 다시 계산해도 같다. '확인함' 표시가 이 값을 쓴다 */
export type CheckItem = { id: string; rule: CheckRule; level: CheckLevel; title: string; message: string; target?: CheckTarget };

type Options = {
  layers?: readonly RunLayer[];
  /** 경계 기준 배치안 (캔버스의 방패와 같은 기준) */
  baseViewId?: string | null;
  /** 불러오지 못했으면 null. 이때는 요구사항을 점검하지 않는다 */
  requirements?: Pick<Requirement, 'id' | 'code' | 'title' | 'priority' | 'status'>[] | null;
  /** 마지막 저장 때 서버가 준 배치 경고 (V11·V16·V19) */
  placementWarnings?: ValidationIssue[];
};

const num = (v: unknown) => (typeof v === 'number' ? v : undefined);

/** 노드 자신과 조상의 컴포넌트를 가까운 것부터 */
function chain(model: ArchitectureModel, view: View, node: ViewNode): { node: ViewNode; component: Component }[] {
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const out: { node: ViewNode; component: Component }[] = [];
  const seen = new Set<string>();
  for (let cur: ViewNode | undefined = node; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
    seen.add(cur.id);
    const component = cur.componentId ? model.components[cur.componentId] : undefined;
    if (component) out.push({ node: cur, component });
  }
  return out;
}

const NOT_PROD = new Set(['local', 'dev', 'staging']);
const notProd = (c: Component) => (c.type === 'dep.environment' && NOT_PROD.has(String(c.properties?.stage))) || (c.type === 'aws.account' && NOT_PROD.has(String(c.properties?.purpose)));

/** 실행 요소의 대수. undefined = 적지 않음, null = 대수로 따지지 않는 것(관리형 서비스 등) */
function countOf(model: ArchitectureModel, c: Component): number | null | undefined {
  if (c.type === 'dep.process' || c.type === 'dep.database') return num(c.properties?.instances);
  if (c.type === 'aws.ec2') return num(c.properties?.count);
  // CronJob·Job은 한 번씩 도는 작업이고 DaemonSet은 노드 수를 따르므로 대수로 따지지 않는다
  if (!K8S_REPLICATED.has(c.type)) return null;
  // HPA가 붙어 있으면 최소 개수가 실제로 유지되는 수다
  const hpa = Object.values(model.relations).flatMap((r) => (r.from === c.id ? [r.to] : r.to === c.id ? [r.from] : [])).map((id) => model.components[id]).find((x) => x?.type === 'k8s.hpa');
  return num(hpa?.properties?.min) ?? num(c.properties?.replicas);
}

function singlePoints(model: ArchitectureModel, layers: readonly RunLayer[]): CheckItem[] {
  const out: CheckItem[] = [];
  const views = new Map(model.views.map((v) => [v.id, v]));
  const eks = new Map(eksPlacements(model).map((p) => [p.componentId, p]));
  const { plans, rows } = layerCoverage(model, layers);
  const counted = new Set<string>();   // 배치안에서 대수를 확인한 컴포넌트

  for (const row of rows) {
    const c = model.components[row.id];
    // 화면과 정해진 시각에 한 번 도는 작업은 한 대여도 된다
    if (row.external || c.type === 'client' || c.properties?.trigger === 'schedule') continue;
    row.spots.forEach((spots, i) => {
      const found = spots.flatMap((s) => {
        const view = views.get(s.viewId)!;
        const node = view.nodes.find((n) => n.id === s.nodeId)!;
        const up = chain(model, view, node);
        const cluster = view.clusterRef ? eks.get(view.clusterRef) : undefined;
        const home = cluster && views.get(cluster.viewId);
        const outer = home ? chain(model, home, home.nodes.find((n) => n.id === cluster!.nodeId)!) : [];
        if ([...up, ...outer].some((x) => notProd(x.component))) return [];
        // 실행 요소를 바로 담은 서버. VM이면 그 VM을 올린 물리 서버도 본다
        const vm = up.find((x) => x.component.type === 'dep.vm' || x.component.type === 'dep.host');
        const rack = up.find((x) => x.component.type === 'dep.host');
        const count = countOf(model, up[0].component);
        const hosts = num(vm?.component.properties?.count);
        return [{ spot: s, count: typeof count === 'number' ? count * (hosts ?? 1) : count, vm, hosts, rack, component: up[0].component }];
      });
      if (!found.length || found.some((f) => f.count === null)) return;
      const base = { rule: 'spof' as const, title: c.name, target: { kind: 'node' as const, viewId: found[0].spot.viewId, nodeId: found[0].spot.nodeId } };
      const id = `spof:${c.id}:${plans[i].key}`;
      const total = found.reduce((sum, f) => sum + (f.count ?? 1), 0);
      const known = found.every((f) => f.count !== undefined);
      if (known) counted.add(c.id);
      const host = found[0].vm;
      if (total === 0 && known) return;   // 0대로 꺼 둔 배치는 장애 지점이 아니다
      // 읽기·보관 DB는 주 DB를 대신하지 않는다
      const primary = found.filter((f) => f.component.type === 'dep.database' && f.component.properties?.role === 'primary');
      if (primary.length && primary.reduce((sum, f) => sum + (f.count ?? 1), 0) === 1 && !found.some((f) => f.component.type === 'dep.database' && f.component.properties?.role === 'standby' && f.count !== 0)) {
        out.push({ ...base, id: `${id}:db`, level: 'risk', message: `${plans[i].label}: 주 DB만 있고 대기 DB가 없습니다.` });
        return;
      }
      const rack = found[0].rack;
      if (total > 1 && host && host.component && found.every((f) => f.vm?.node.id === host.node.id) && found[0].hosts === 1) {
        out.push({ ...base, id: `${id}:host`, level: 'risk', message: `${plans[i].label}: ${total}개가 모두 ${host.component.type === 'dep.host' ? '물리 서버' : 'VM'} 한 대(${host.component.name})에 있습니다.` });
      } else if (total > 1 && rack && num(rack.component.properties?.count) === 1 && found.every((f) => f.rack?.node.id === rack.node.id)) {
        out.push({ ...base, id: `${id}:rack`, level: 'risk', message: `${plans[i].label}: ${total}개가 모두 물리 서버 한 대(${rack.component.name})에 있습니다.` });
      } else if (total === 1) {
        out.push(known
          ? { ...base, id, level: 'risk', message: `${plans[i].label}: 1대로 적혀 있습니다.` }
          : { ...base, id: `${id}:blank`, level: 'blank', message: `${plans[i].label}: 대수를 적지 않아 한 대로 보입니다.` });
      }
    });
  }

  // 요청이 지나가는 장비. 이중화하지 않는다고 적었을 때만 알린다
  if (layers.includes('deployment')) for (const view of model.views) if (view.kind === 'deployment') for (const node of view.nodes) {
    const c = node.componentId ? model.components[node.componentId] : undefined;
    if (!c) continue;
    const single = (c.type === 'dep.lb' || c.type === 'dep.firewall') && c.properties?.redundancy === 'single' ? '이중화하지 않는다고 적혀 있습니다.'
      : c.type === 'dep.line' && c.properties?.count === 1 ? '회선이 하나입니다.' : null;
    if (!single || chain(model, view, node).some((x) => notProd(x.component))) continue;
    out.push({ id: `spof:${c.id}:${view.id}`, rule: 'spof', level: 'risk', title: c.name, message: `${view.variant ?? view.name}: ${single}`, target: { kind: 'node', viewId: view.id, nodeId: node.id } });
  }

  // 관리형 서비스의 인스턴스 수와 NAT Gateway의 자리. 적히거나 그려진 것이 문제일 때만 알린다. RDS의 Multi-AZ는 서버 경고(V16)가 본다
  if (layers.includes('aws')) for (const view of model.views) if (view.kind === 'aws') {
    const nodes = view.nodes.flatMap((node) => { const up = chain(model, view, node); return up[0]?.node.id === node.id && !up.some((x) => notProd(x.component)) ? [{ node, c: up[0].component, up }] : []; });
    const add = (n: (typeof nodes)[number], message: string) => out.push({ id: `spof:${n.c.id}:${view.id}`, rule: 'spof', level: 'risk', title: n.c.name, message: `${view.variant ?? view.name}: ${message}`, target: { kind: 'node', viewId: view.id, nodeId: n.node.id } });
    for (const n of nodes) {
      // 같은 것을 영역마다 나눠 그렸으면 하나뿐이 아니다
      const p = n.c.properties ?? {}, runs = realizesTargets(model, n.c.id);
      const one = managedCount(n.c) === 1 && !nodes.some((x) => x.c.id !== n.c.id && x.c.type === n.c.type && realizesTargets(model, x.c.id).some((id) => runs.includes(id)));
      if (n.c.type === 'aws.elasticache') { if (one) add(n, '노드가 하나입니다. 멈추면 캐시가 비고 뒤쪽 DB로 요청이 몰립니다.'); else if (p.multiAz === false) add(n, 'Multi-AZ가 꺼져 있습니다.'); }
      else if (n.c.type === 'aws.msk') { if (one) add(n, '브로커가 하나입니다.'); else if (p.zones === 1) add(n, '브로커가 가용 영역 하나에만 있습니다.'); }
      else if (n.c.type === 'aws.rds' && p.aurora === true && one) add(n, 'Aurora 인스턴스가 하나입니다. 멈추면 새로 뜰 때까지 DB를 쓸 수 없습니다.');
    }
    const boxOf = (n: (typeof nodes)[number], type: string) => n.up.slice(1).find((x) => x.component.type === type)?.node.id;
    for (const vpc of nodes) if (vpc.c.type === 'aws.vpc') {
      const inside = nodes.filter((n) => boxOf(n, 'aws.vpc') === vpc.node.id);
      const nats = inside.filter((n) => n.c.type === 'aws.nat'), zones = new Set(nats.map((n) => boxOf(n, 'aws.az')));
      // Regional이거나 자리를 모르는 NAT가 있으면 하나뿐이라고 단정하지 않는다
      if (inside.filter((n) => n.c.type === 'aws.az').length > 1 && zones.size === 1 && !zones.has(undefined) && nats.every((n) => n.c.properties?.availability !== 'regional')) {
        add(nats[0], 'NAT Gateway가 가용 영역 하나에만 있습니다. 그 영역이 멈추면 다른 영역도 밖으로 나가지 못합니다.');
      }
    }
  }

  // 직접 운영하는 클러스터의 노드. EKS에 이어진 View의 노드는 AWS 구성도에서 본다
  if (layers.includes('kubernetes')) for (const view of model.views) if (view.kind === 'kubernetes' && !view.clusterRef) {
    const nodes = view.nodes.flatMap((node) => { const c = node.componentId ? model.components[node.componentId] : undefined; return c?.type === 'k8s.node' ? [{ node, c }] : []; });
    for (const [role, message] of [['control-plane', '컨트롤 플레인 노드가 하나입니다.'], ['worker', '워커 노드가 하나입니다. 복제를 늘려도 이 노드가 멈추면 함께 멈춥니다.']] as const) {
      const same = nodes.filter((n) => n.c.properties?.role === role || n.c.properties?.role === 'all');
      if (same.length !== 1 || same[0].c.properties?.count !== 1 || (role === 'worker' && same[0].c.properties?.role === 'all')) continue;
      // 역할을 적지 않은 노드가 있으면 하나뿐이라고 단정하지 않는다
      if (nodes.some((n) => !n.c.properties?.role)) continue;
      const { c, node } = same[0];
      out.push({ id: `spof:${c.id}:${view.id}`, rule: 'spof', level: 'risk', title: c.name, message: `${view.variant ?? view.name}: ${nodes.length === 1 && c.properties?.role === 'all' ? '노드가 하나뿐인 클러스터입니다.' : message}`, target: { kind: 'node', viewId: view.id, nodeId: node.id } });
    }
  }

  for (const c of Object.values(model.components)) {
    if (c.layer !== 'logical') continue;
    const p = c.properties ?? {};
    const message = c.type === 'database' && p.ha === 'none' ? '고가용성이 “none”입니다.'
      : c.type === 'data.broker' && p.replication === 1 ? '복제 수가 1입니다. 브로커 하나가 멈추면 메시지를 잃을 수 있습니다.'
        : c.type === 'service' && p.replicas === 1 && !counted.has(c.id) ? 'Replicas가 1입니다.' : null;
    if (message) out.push({ id: `spof:${c.id}`, rule: 'spof', level: 'risk', title: componentPath(model, c.id), message, target: nodeTarget(model, c.id) });
  }
  return out;
}

/** 컴포넌트를 보여 줄 자리. 최상위 Logical이 먼저 */
function nodeTarget(model: ArchitectureModel, componentId: string): CheckTarget | undefined {
  const views = [...model.views].sort((a, b) => Number(b.id === ROOT_VIEW) - Number(a.id === ROOT_VIEW));
  for (const v of views) {
    const node = v.nodes.find((n) => n.componentId === componentId);
    if (node) return { kind: 'node', viewId: v.id, nodeId: node.id };
  }
  return undefined;
}

const MESSAGING = new Set(['Kafka', 'AMQP']);
/** 파일로 주고받는 연계도 답을 기다리지 않는다 */
const NO_WAIT = new Set([...MESSAGING, 'SFTP', '파일']);
const waits = (r: Relation) => r.mode !== 'async' && !NO_WAIT.has(r.protocol ?? '');
/** 재시도까지 합친 가장 긴 대기 시간 (재시도 사이 쉬는 시간은 넣지 않는다) */
const longest = (r: Relation) => r.timeoutMs! * (1 + (r.retry?.max ?? 0));
const seconds = (ms: number) => (ms >= 1000 ? `${Number((ms / 1000).toFixed(1))}초` : `${ms}ms`);

function calls(model: ArchitectureModel, baseViewId: string | null | undefined): CheckItem[] {
  const out: CheckItem[] = [];
  const marks = new Map(model.views.filter((v) => v.kind === 'logical').flatMap((v) => [...edgeMarks(model, v.id, baseViewId)]));
  const drawn = new Set(model.views.flatMap((v) => v.edges.map((e) => e.relationId)));
  // 배치안의 실행 요소끼리 이은 선은 같은 호출을 다시 그린 것이라 Logical 호출만 본다
  const list = Object.values(model.relations).filter((r) => r.type === 'calls' && drawn.has(r.id) && model.components[r.from]?.layer === 'logical' && model.components[r.to]?.layer === 'logical');
  const outgoing = new Map<string, Relation[]>();
  for (const r of list) outgoing.set(r.from, [...(outgoing.get(r.from) ?? []), r]);

  for (const r of list) {
    const from = model.components[r.from], to = model.components[r.to];
    const title = `${from.name} → ${to.name}`;
    const add = (rule: CheckRule, key: string, level: CheckLevel, message: string) => out.push({ id: `${key}:${r.id}`, rule, level, title, message, target: { kind: 'relation', relationId: r.id } });

    const boundary = marks.get(r.id)?.boundary;
    const secret = r.dataClass === 'personal' || r.dataClass === 'sensitive';
    if (secret || boundary) {
      const why = [secret ? `${r.dataClass} 데이터` : '', boundary ? (boundary === 'possible' ? '경계를 넘을 수 있는 호출' : '경계를 넘는 호출') : ''].filter(Boolean).join(' · ');
      if (r.credential === 'none') add('auth', 'auth', 'risk', `${why}인데 자격증명이 “none”입니다.`);
      else if (!r.credential) add('auth', 'auth-blank', 'blank', `${why}인데 자격증명 유형을 적지 않았습니다.`);
      if (r.protocol === 'HTTP') add('auth', 'plain', 'risk', `${why}인데 암호화하지 않는 HTTP입니다.`);
    }

    if (waits(r)) {
      if (r.timeoutMs === undefined) {
        if (from.type !== 'client') add('timeout', 'timeout-blank', 'blank', '동기 호출에 timeout이 없습니다. 받는 쪽이 느려지면 함께 멈출 수 있습니다.');
      } else {
        const slow = (outgoing.get(r.to) ?? []).filter((n) => waits(n) && n.timeoutMs !== undefined && longest(n) > r.timeoutMs!).sort((a, b) => longest(b) - longest(a))[0];
        if (slow) add('timeout', 'timeout-short', 'risk', `${seconds(r.timeoutMs)}만 기다리는데, 다음 호출(${to.name} → ${model.components[slow.to].name})은 ${slow.retry?.max ? '재시도까지 ' : ''}${seconds(longest(slow))} 걸릴 수 있습니다.`);
      }
    }

    // 부르는 쪽이 모델을 하나만 알면 그 모델이 멈출 때 갈 곳이 없다
    if (to.type === 'ai.model' && (outgoing.get(r.from) ?? []).filter((n) => model.components[n.to].type === 'ai.model').length === 1) {
      if (!r.onFailure) add('model', 'model-blank', 'blank', '다른 모델로 가는 길이 없고, 실패 시 동작도 적지 않았습니다.');
      else if (r.onFailure === 'propagate') add('model', 'model', 'risk', '다른 모델로 가는 길이 없고, 실패하면 오류를 그대로 전합니다.');
    }
  }
  return out;
}

function placement(model: ArchitectureModel, layers: readonly RunLayer[], warnings: ValidationIssue[]): CheckItem[] {
  const out: CheckItem[] = [];
  const { plans, rows } = layerCoverage(model, layers);
  const own = rows.filter((r) => !r.external);
  if (!plans.length) {
    if (own.length) out.push({ id: 'placement:none', rule: 'placement', level: 'blank', title: '배치안 없음', message: `컴포넌트 ${own.length}개가 어디에서 도는지 그린 배치안이 아직 없습니다.` });
  } else for (const row of own) {
    const missing = plans.filter((_, i) => !row.spots[i].length);
    if (!missing.length) continue;
    const all = missing.length === plans.length;
    out.push({
      id: `placement:${row.id}${all ? '' : `:${missing.map((p) => p.key).join(',')}`}`, rule: 'placement', level: all && model.components[row.id].type !== 'client' ? 'risk' : 'blank', title: row.name, target: nodeTarget(model, row.id),
      message: all ? '어느 배치안에도 실행 위치가 없습니다.' : `${missing.map((p) => p.label).join(', ')}에는 실행 위치가 없습니다.`,
    });
  }
  // 저장한 뒤 지운 노드의 경고는 버린다
  for (const w of warnings) {
    const view = model.views.find((v) => v.id === w.viewId);
    const node = view?.nodes.find((n) => n.id === w.nodeId);
    if (!view || (w.nodeId && !node)) continue;
    const name = node?.componentId ? model.components[node.componentId]?.name : undefined;
    out.push({
      id: `placement:${w.rule}:${w.viewId}:${w.nodeId ?? ''}:${w.message}`, rule: 'placement', level: 'risk', title: name ?? view.variant ?? view.name, message: w.message,
      ...(node ? { target: { kind: 'node' as const, viewId: view.id, nodeId: node.id } } : {}),
    });
  }
  return out;
}

/** 당시 구성(이전·이후)에 확인하지 못한 것이 남았는가. 배치안에 그린 것은 그 배치안의 단계로, Logical에만 있는 것은 당시 배치안이 있으면 본다 */
function unchecked(model: ArchitectureModel): CheckItem[] {
  const past = (v: View) => v.stage === 'asis' || v.stage === 'tobe';
  if (!model.views.some(past)) return [];
  const counts = (has: (v: View) => boolean) => { const placed = model.views.filter((v) => STAGE_VIEW_KINDS.includes(v.kind) && has(v)); return !placed.length || placed.some(past); };
  const item = (id: string, title: string, target?: CheckTarget): CheckItem => ({ id: `basis:${id}`, rule: 'basis', level: 'blank', title, message: '당시 구성인데 ‘확인 필요’로 남아 있습니다.', target });
  const drawn = new Set(model.views.flatMap((v) => v.edges.map((e) => e.relationId)));
  return [
    ...Object.values(model.components).filter((c) => c.basis === 'check' && counts((v) => v.nodes.some((n) => n.componentId === c.id))).map((c) => item(c.id, componentPath(model, c.id), nodeTarget(model, c.id))),
    ...Object.values(model.relations).filter((r) => r.basis === 'check' && counts((v) => v.edges.some((e) => e.relationId === r.id)))
      .map((r) => item(r.id, `${model.components[r.from]?.name ?? '?'} → ${model.components[r.to]?.name ?? '?'}`, drawn.has(r.id) ? { kind: 'relation', relationId: r.id } : undefined)),
  ];
}

function unmetRequirements(model: ArchitectureModel, requirements: NonNullable<Options['requirements']>): CheckItem[] {
  const linked = new Set<string>();
  const add = (ids: string[] | undefined) => ids?.forEach((id) => linked.add(id.toLowerCase()));
  for (const c of Object.values(model.components)) add(c.requirementIds);
  for (const r of Object.values(model.relations)) add(r.requirementIds);
  for (const f of Object.values(model.flows ?? {})) add(f.requirementIds);
  for (const v of model.views) for (const g of v.strategy?.gates ?? []) add(g.requirementIds);
  return requirements.filter((r) => r.status === 'active' && !linked.has(r.id.toLowerCase())).map((r) => ({
    id: `requirement:${r.id}`, rule: 'requirement', level: r.priority === 'must' ? 'risk' : 'blank', title: `${r.code} ${r.title}`,
    message: r.priority === 'must' ? '꼭 필요한 요구사항인데 설계에 연결한 곳이 없습니다.' : '설계에 연결한 곳이 없습니다.', target: { kind: 'requirement', id: r.id },
  }));
}

/** 전체 점검. 규칙 순서대로, 같은 규칙 안에서는 위험을 먼저 */
export function designChecks(model: ArchitectureModel, { layers = ['deployment', 'aws', 'kubernetes'], baseViewId = null, requirements = null, placementWarnings = [] }: Options = {}): CheckItem[] {
  const order = new Map<string, number>(CHECK_RULES.map((r, i) => [r.key, i]));
  // 내부 구성의 컴포넌트는 주인과 함께 배포되므로 layerCoverage가 이미 뺐다
  const items = [...singlePoints(model, layers), ...calls(model, baseViewId), ...placement(model, layers, placementWarnings), ...unchecked(model), ...(requirements ? unmetRequirements(model, requirements) : [])];
  return items.map((item, i) => ({ item, i })).sort((a, b) => order.get(a.item.rule)! - order.get(b.item.rule)! || Number(b.item.level === 'risk') - Number(a.item.level === 'risk') || a.i - b.i).map((x) => x.item);
}

/** 관계를 보여 줄 View. 지금 View에 있으면 그대로, 없으면 최상위 Logical부터 */
export function relationEdge(model: ArchitectureModel, relationId: string, currentViewId: string): { viewId: string; edgeId: string; nodeIds: string[] } | null {
  const rank = (v: View) => (v.id === currentViewId ? 0 : v.id === ROOT_VIEW ? 1 : 2);
  const r = model.relations[relationId];
  for (const v of [...model.views].sort((a, b) => rank(a) - rank(b))) {
    const edge = v.edges.find((e) => e.relationId === relationId);
    if (edge) return { viewId: v.id, edgeId: edge.id, nodeIds: v.nodes.filter((n) => n.componentId === r?.from || n.componentId === r?.to).map((n) => n.id) };
  }
  return null;
}
