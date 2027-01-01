// 장애 영향: 노드 하나가 멈췄다고 보고, 그려 둔 관계를 거슬러 올라가며 어디까지 영향이 가는지 계산한다.
// 저장하지 않는다. 그린 관계만 따르는 계산이고 실제 장애 시험이 아니다.
import type { ArchitectureModel, Component, Relation, View } from './architecture-types';
import { managedCount, rdsEngine, survivesZone } from './aws-capacity.ts';
import { componentPath, innerOwners } from './detail-views.ts';
import { flowsWith, layerCoverage } from './layer-links.ts';
import { runLocations } from './model-ops.ts';

/** down 멈춤 · blocked 오류를 그대로 받음 · maybe 실패 시 동작을 몰라 판단 못 함 · partial 기능 일부나 여유분만 잃음 */
export type ImpactLevel = 'down' | 'blocked' | 'maybe' | 'partial';
export const IMPACT_LEVELS: { key: ImpactLevel; label: string; color: string }[] = [
  { key: 'down', label: '멈춤', color: 'var(--danger)' },
  { key: 'blocked', label: '영향', color: 'var(--danger)' },
  { key: 'maybe', label: '영향 가능', color: 'var(--warning)' },
  { key: 'partial', label: '일부 영향', color: 'var(--info)' },
];
const RANK: Record<ImpactLevel, number> = { down: 4, blocked: 3, maybe: 2, partial: 1 };

export type ImpactOrigin = { viewId: string; nodeId: string };
type Hit = { level: ImpactLevel; reason: string };
export type ImpactRow = Hit & { componentId: string; name: string; viewId: string; nodeId: string };
export type FailureImpact = {
  origin: { componentId: string; name: string };
  /** 캔버스 표시용. 구현체와 컨테이너까지 모두 */
  levels: Map<string, ImpactLevel>;
  relationIds: Set<string>;
  /** 목록용. Logical과, Logical에 짝이 없는 실행 요소(로드밸런서 등). 고른 노드 자신은 빼고 심한 것부터 */
  rows: ImpactRow[];
  /** 멈춘 컴포넌트가 나오는 API 흐름 */
  flows: { id: string; name: string }[];
  /** 계산에 넣지 못한 것 */
  notes: string[];
};

/** 요청을 뒤로 나눠 보내는 것. 멈추면 뒤쪽에 요청이 닿지 않고, 뒤쪽 하나가 멈추면 나머지로 보낸다 */
const ROUTERS = new Set(['dep.lb', 'aws.alb', 'aws.nlb', 'k8s.service', 'k8s.ingress', 'k8s.gateway']);
/** 지나가는 길. 멈추면 뒤쪽에 닿지 않는 것은 같지만, 뒤쪽이 멈춰도 다른 곳으로 돌려보내지 않는다 */
const PATHS = new Set(['dep.firewall', 'dep.line', 'aws.nat', 'k8s.egress']);
/** 설정·정책·저장 공간·노드. 선이 이어져 있어도 요청을 보내는 쪽이 아니라 앞으로 번지지 않는다 */
const NOT_CALLERS = new Set(['k8s.hpa', 'k8s.pdb', 'k8s.networkpolicy', 'k8s.config', 'k8s.pvc', 'k8s.node']);
const isRoute = (type: string) => ROUTERS.has(type) || PATHS.has(type);
/** 받은 메시지를 넘겨주는 것. 멈추면 받는 쪽에 새 메시지가 오지 않는다 */
const FEEDS = new Set(['queue', 'data.broker', 'data.cdc']);
const isAsync = (r: Relation) => r.mode === 'async' || r.protocol === 'Kafka' || r.protocol === 'AMQP';
/** 파일로 주고받는 연계. 답을 기다리지 않아 상대가 멈춰도 바로 멈추지 않는다 */
const isFile = (r: Relation) => r.protocol === 'SFTP' || r.protocol === '파일';

/** 부르던 곳이 멈췄을 때 부르는 쪽이 받는 영향 */
function callerHit(r: Relation, target: string): Hit {
  if (r.onFailure === 'fallback') return { level: 'partial', reason: `${target} 대신 대체 동작을 합니다.` };
  if (r.onFailure === 'queue_retry') return { level: 'partial', reason: `${target}에 보낼 요청을 쌓아 두고 다시 시도합니다.` };
  if (r.onFailure === 'ignore') return { level: 'partial', reason: `${target} 호출 실패를 무시하고 계속합니다.` };
  if (r.onFailure === 'propagate') return { level: 'blocked', reason: `${target} 호출 실패를 그대로 전합니다.` };
  if (isFile(r)) return { level: 'partial', reason: `${target}에서 다음 파일을 주고받지 못합니다. 바로 멈추지는 않습니다.` };
  if (isAsync(r)) return { level: 'partial', reason: `${target}에 비동기로 보내 바로 멈추지는 않습니다. 실패 시 동작은 적혀 있지 않습니다.` };
  return { level: 'maybe', reason: `${target} 호출에 실패 시 동작이 적혀 있지 않습니다.` };
}

/** 고른 노드와 함께 멈추는 노드: 상자면 안의 것 전부, EKS면 연결된 K8s View 전부 */
function stopped(model: ArchitectureModel, view: View, nodeId: string): { views: View[]; nodeIds: Set<string> } {
  const views = [view];
  const nodeIds = new Set([nodeId]);
  const queue = [nodeId];
  for (let id = queue.pop(); id; id = queue.pop()) for (const n of view.nodes) if (n.parentId === id && !nodeIds.has(n.id)) { nodeIds.add(n.id); queue.push(n.id); }
  const clusters = new Set(view.nodes.filter((n) => nodeIds.has(n.id) && n.componentId && model.components[n.componentId]?.type === 'aws.eks').map((n) => n.componentId));
  for (const v of model.views) if (v.kind === 'kubernetes' && v.clusterRef && clusters.has(v.clusterRef)) {
    views.push(v);
    for (const n of v.nodes) nodeIds.add(n.id);
  }
  return { views, nodeIds };
}

/** 멈췄다고 볼 수 있는 노드. 메모·그룹·운영 설계는 호출 관계가 없다 */
export const canFail = (c: Pick<Component, 'layer'> | undefined): boolean => Boolean(c) && c!.layer !== 'ops' && c!.layer !== 'general';

export function failureImpact(model: ArchitectureModel, { viewId, nodeId }: ImpactOrigin): FailureImpact | null {
  const view = model.views.find((v) => v.id === viewId);
  const originId = view?.nodes.find((n) => n.id === nodeId)?.componentId;
  const origin = originId ? model.components[originId] : undefined;
  if (!view || !origin || !canFail(origin)) return null;

  const inner = innerOwners(model);
  const nameOf = (id: string) => componentPath(model, id, inner);
  const drawn = new Set(model.views.flatMap((v) => v.edges.map((e) => e.relationId)));
  const targets = new Map<string, string[]>();        // 구현체 → Logical
  const implementers = new Map<string, string[]>();   // Logical → 구현체
  for (const r of Object.values(model.relations)) if (r.type === 'realizes') {
    targets.set(r.from, [...(targets.get(r.from) ?? []), r.to]);
    implementers.set(r.to, [...(implementers.get(r.to) ?? []), r.from]);
  }
  const incoming = new Map<string, Relation[]>(), outgoing = new Map<string, Relation[]>();
  for (const r of Object.values(model.relations)) {
    if ((r.type !== 'calls' && r.type !== 'depends_on') || !drawn.has(r.id) || !model.components[r.from] || !model.components[r.to]) continue;
    // 구현체끼리 이은 선은 Logical 호출을 다시 그린 것이다. 실패 시 동작은 Logical에 적으므로 그쪽만 따른다
    if (targets.has(r.from) && targets.has(r.to)) continue;
    incoming.set(r.to, [...(incoming.get(r.to) ?? []), r]);
    outgoing.set(r.from, [...(outgoing.get(r.from) ?? []), r]);
  }

  const hits = new Map<string, Hit>();
  const relationIds = new Set<string>();
  const queue: string[] = [];
  const hit = (id: string, next: Hit) => {
    const now = hits.get(id);
    if (now && RANK[now.level] >= RANK[next.level]) return;
    hits.set(id, next);
    // 일부만 잃은 곳은 계속 답하므로 그 앞으로는 번지지 않는다
    if (next.level !== 'partial') queue.push(id);
  };
  const notes: string[] = [];

  // 1. 함께 멈추는 것
  let planViews: Set<string>;   // 구현체를 표시할 View. Logical을 골랐으면 모든 배치안
  hit(origin.id, { level: 'down', reason: '멈췄다고 가정한 곳입니다.' });
  if (origin.layer === 'logical') {
    planViews = new Set(model.views.map((v) => v.id));
    for (const [id, owner] of inner) if (owner === origin.id) hit(id, { level: 'down', reason: `${origin.name} 안에 있습니다.` });
  } else {
    const { views, nodeIds } = stopped(model, view, nodeId);
    planViews = new Set(layerCoverage(model).plans.find((p) => p.viewIds.includes(viewId))?.viewIds ?? [viewId]);
    // Multi-AZ RDS·ElastiCache와 여러 영역에 둔 MSK는 AZ·서브넷 하나가 멈춰도 이어서 답한다
    if (origin.type === 'aws.az' || origin.type === 'aws.subnet') for (const n of view.nodes) {
      const c = nodeIds.has(n.id) && n.componentId ? model.components[n.componentId] : undefined;
      if (!c || !survivesZone(c)) continue;
      nodeIds.delete(n.id);
      const reason = c.type === 'aws.msk' ? `다른 AZ의 브로커가 이어받습니다. 토픽의 복제 설정은 확인이 필요합니다 (${c.name}).` : `다른 AZ로 전환되는 동안 잠시 끊깁니다 (${c.name}, Multi-AZ).`;
      for (const id of [c.id, ...(targets.get(c.id) ?? [])]) hit(id, { level: 'partial', reason });
    }
    const downIds = new Set(views.flatMap((v) => v.nodes.filter((n) => nodeIds.has(n.id)).flatMap((n) => n.componentId ?? [])));
    for (const id of downIds) if (id !== origin.id && model.components[id]?.layer !== 'ops') hit(id, { level: 'down', reason: `${origin.name} 안에 있어 함께 멈춥니다.` });
    for (const id of new Set([...downIds].flatMap((d) => targets.get(d) ?? []))) {
      const roleOf = (componentId: string | undefined) => { const c = componentId ? model.components[componentId] : undefined; return c?.type === 'dep.database' ? c.properties?.role : c?.type === 'aws.rds' ? (c.properties?.role === 'read' && /aurora/i.test(`${rdsEngine(c.properties)} ${c.technology ?? ''}`) ? 'aurora-read' : c.properties?.role) : undefined; };
      const lostPrimary = [...downIds].some((d) => targets.get(d)?.includes(id) && roleOf(d) === 'primary');
      // 주 DB가 멈추면 읽기·보관 DB는 대신하지 못한다. Aurora의 읽기 DB는 주 DB로 전환된다
      const roles = runLocations(model, id).filter((l) => planViews.has(l.viewId) && !nodeIds.has(l.nodeId))
        .map((l) => roleOf(model.views.find((v) => v.id === l.viewId)?.nodes.find((n) => n.id === l.nodeId)?.componentId)).filter((role) => !lostPrimary || (role !== 'read' && role !== 'archive'));
      const left = roles.length;
      if (left && lostPrimary && roles.every((role) => role === 'standby' || role === 'aurora-read')) hit(id, { level: 'partial', reason: roles.every((role) => role === 'aurora-read') ? 'Aurora의 읽기 DB가 주 DB로 전환되는 동안 잠시 끊깁니다.' : '대기 DB로 전환되는 동안 잠시 끊깁니다. 자동으로 넘어가는지는 확인이 필요합니다.' });
      else hit(id, left
        ? { level: 'partial', reason: `같은 구성에 ${left}곳이 남아 계속 답합니다. 남은 곳이 감당할 수 있는지는 확인이 필요합니다.` }
        : { level: 'down', reason: '실행되는 곳이 모두 멈춥니다.' });
    }
    const types = new Set([...downIds].map((id) => model.components[id]?.type));
    if (types.has('aws.nodegroup') && !types.has('aws.eks')) notes.push('K8s 워크로드가 어느 워커 노드에서 도는지는 그림에 없어 계산에 넣지 않았습니다.');
    if (origin.type === 'k8s.node') notes.push(origin.properties?.role === 'control-plane'
      ? '컨트롤 플레인이 멈춰도 이미 도는 Pod는 계속 답합니다. 새로 띄우거나 옮기지 못합니다.'
      : '어느 Pod가 이 노드에서 도는지는 그림에 없어 계산에 넣지 않았습니다.');
    const count = origin.properties?.count ?? managedCount(origin) ?? origin.properties?.instances ?? origin.properties?.replicas;
    if (typeof count === 'number' && count > 1) notes.push(`${count}${origin.type === 'dep.line' ? '회선이' : origin.type.startsWith('aws.') && managedCount(origin) ? '개가' : '대가'} 모두 멈춘 경우입니다.`);
    if ((origin.type === 'aws.rds' || origin.type === 'aws.elasticache') && origin.properties?.multiAz === true) notes.push(`Multi-AZ 전환까지 실패해 ${origin.type === 'aws.rds' ? 'DB' : '캐시'}를 쓸 수 없는 경우입니다.`);
  }

  const inPlan = new Set(model.views.filter((v) => planViews.has(v.id)).flatMap((v) => v.nodes.flatMap((n) => n.componentId ?? [])));
  const runners = (id: string) => (implementers.get(id) ?? []).filter((x) => inPlan.has(x));

  // 2. 관계를 따라 번지는 것
  for (let id = queue.shift(); id; id = queue.shift()) {
    const { level } = hits.get(id)!;
    if (level === 'partial') continue;
    const c = model.components[id];
    const name = nameOf(id);
    // 앞이 "가능"이면 그 뒤도 아무리 심해야 "가능"이다
    const carry = (h: Hit): Hit => (level === 'maybe' && h.level === 'blocked' ? { level: 'maybe', reason: `${name}에 영향이 가면 함께 받습니다.` } : h);

    for (const r of incoming.get(id) ?? []) {
      const from = model.components[r.from];
      if (NOT_CALLERS.has(from.type)) continue;
      relationIds.add(r.id);
      if (ROUTERS.has(from.type)) {
        const others = (outgoing.get(r.from) ?? []).filter((o) => o.to !== id && !['down', 'blocked', 'maybe'].includes(hits.get(o.to)?.level ?? ''));
        hit(r.from, others.length
          ? { level: 'partial', reason: `${name} 대신 나머지 ${others.length}곳으로 보냅니다.` }
          : carry({ level: 'blocked', reason: `${name} 말고는 보낼 곳이 없습니다.` }));
        continue;
      }
      if (PATHS.has(from.type)) {
        const others = (outgoing.get(r.from) ?? []).filter((o) => o.to !== id && !['down', 'blocked', 'maybe'].includes(hits.get(o.to)?.level ?? ''));
        hit(r.from, others.length
          ? { level: 'partial', reason: `${name}(으)로 가는 요청만 막힙니다.` }
          : carry({ level: 'blocked', reason: `${name} 말고는 이어진 곳이 없습니다.` }));
        continue;
      }
      hit(r.from, r.type === 'depends_on' ? { level: 'maybe', reason: `${name}에 의존합니다.` } : carry(callerHit(r, name)));
    }
    for (const r of outgoing.get(id) ?? []) {
      if (FEEDS.has(c.type) && isAsync(r)) {
        relationIds.add(r.id);
        hit(r.to, { level: 'partial', reason: `${name}에서 새 메시지를 받지 못합니다.` });
      } else if (isRoute(c.type) && level === 'down') {
        const otherWay = (incoming.get(r.to) ?? []).some((o) => o.from !== id && isRoute(model.components[o.from].type) && hits.get(o.from)?.level !== 'down');
        relationIds.add(r.id);
        if (!otherWay) hit(r.to, { level: 'maybe', reason: `요청이 ${name}에서 막혀 닿지 않습니다.` });
      }
    }
    const owner = inner.get(id);
    if (owner) hit(owner, { level: 'maybe', reason: `안에 있는 ${c.name}에 문제가 생깁니다.` });

    if (c.layer === 'logical') {
      for (const x of runners(id)) hit(x, { level, reason: `${name} 실행 위치입니다.` });
    } else if (level !== 'down') for (const t of targets.get(id) ?? []) hit(t, { level: 'maybe', reason: `실행되는 ${c.name}에 요청이 닿지 않을 수 있습니다.` });
  }
  // 일부만 영향받는 Logical은 구현체에도 표시한다. 여유분만 잃은 경우의 남은 구현체는 멀쩡하므로 뺀다
  for (const [id, h] of [...hits]) if (h.level === 'partial' && model.components[id].layer === 'logical' && !runners(id).some((x) => hits.get(x)?.level === 'down')) {
    for (const x of runners(id)) hit(x, { level: 'partial', reason: h.reason });
  }

  // 3. 목록
  const order = [view, ...model.views.filter((v) => v.id === 'view_logical'), ...model.views];
  const rows = [...hits].flatMap(([id, h]): ImpactRow[] => {
    const c = model.components[id];
    // Logical을 골랐으면 Logical만 적는다. 실행 요소는 배치안 탭의 표시로 본다
    if (id === origin.id || (c.layer !== 'logical' && (origin.layer === 'logical' || targets.has(id) || h.level === 'down'))) return [];
    // Logical은 Logical에서, 실행 요소는 그 배치안에서 보여 준다
    const home = order.find((v) => (c.layer === 'logical' ? v.kind === 'logical' : planViews.has(v.id)) && v.nodes.some((n) => n.componentId === id));
    const node = home?.nodes.find((n) => n.componentId === id);
    return home && node ? [{ ...h, componentId: id, name: nameOf(id), viewId: home.id, nodeId: node.id }] : [];
  }).sort((a, b) => RANK[b.level] - RANK[a.level] || a.name.localeCompare(b.name, 'ko'));
  const flows = new Map([...hits].filter(([id, h]) => h.level === 'down' && model.components[id].layer === 'logical').flatMap(([id]) => flowsWith(model, id)).map((f) => [f.id, f]));

  return {
    origin: { componentId: origin.id, name: nameOf(origin.id) },
    levels: new Map([...hits].map(([id, h]) => [id, h.level])),
    relationIds, rows, flows: [...flows.values()], notes,
  };
}
