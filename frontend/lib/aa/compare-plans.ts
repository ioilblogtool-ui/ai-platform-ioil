// 배치안 비교: 대안마다 같은 항목을 설계에서 계산한다. 여기 값은 결정 기록에 글자로 저장되어, 설계를 고쳐도 판단 당시 그대로 남는다.
// 전환 난이도·운영비·장단점은 설계로 알 수 없어 사람이 적는다.
import type { ArchitectureModel, DecisionFact, DecisionOption, TypeRegistry, View } from './architecture-types';
import { isVirtualHost, K8S_REPLICATED, machineLabel, machineOf, rdsEngine } from './aws-capacity.ts';
import { designChecks, type CheckItem } from './design-check.ts';
import { layerCoverage, type RunLayer } from './layer-links.ts';
import { eksPlacements, isOpsDesignView } from './model-ops.ts';
import { RELEASE_LABEL } from './strategy-ops.ts';

/** 서버(decision-rules.js의 LIMITS)와 같은 값 */
export const DECISION_LIMITS = { title: 120, text: 3000, options: 3, name: 80, cost: 200, note: 1000, factValue: 400 };
const ALL_LAYERS: readonly RunLayer[] = ['deployment', 'aws', 'kubernetes'];

// 서버를 직접 관리하지 않는 것
const MANAGED = new Set(['dep.platform', 'dep.managed_db', 'dep.managed_auth', 'aws.rds', 'aws.s3', 'aws.efs', 'aws.elasticache', 'aws.msk', 'aws.eks', 'aws.alb', 'aws.nlb', 'aws.nat', 'aws.ecr', 'aws.kms', 'aws.backup', 'aws.service']);

/** 비교할 수 있는 배치안. EKS에 이어진 K8s View는 그 AWS 안에 들어간다. 운영 설계만 그린 것은 뺀다 */
export function comparablePlans(model: ArchitectureModel, layers: readonly RunLayer[] = ALL_LAYERS): { viewId: string; kind: string; name: string }[] {
  return model.views.filter((v) => (v.kind === 'deployment' || v.kind === 'aws' || (v.kind === 'kubernetes' && !v.clusterRef)) && layers.includes(v.kind) && !isOpsDesignView(model, v))
    .map((v) => ({ viewId: v.id, kind: v.kind === 'aws' ? 'AWS' : v.kind === 'kubernetes' ? 'K8s' : 'Deployment', name: v.variant ?? v.name }));
}

/** 처음 보여 줄 두 안: 지금 보던 것과, 같은 종류를 먼저 */
export function defaultPair(model: ArchitectureModel, currentViewId: string, layers?: readonly RunLayer[]): string[] {
  const plans = comparablePlans(model, layers);
  const first = plans.find((p) => p.viewId === currentViewId) ?? plans[0];
  if (!first) return [];
  const rest = plans.filter((p) => p !== first).sort((a, b) => Number(b.kind === first.kind) - Number(a.kind === first.kind));
  return [first, ...rest].slice(0, 2).map((p) => p.viewId);
}

const round = (n: number) => Math.round(n * 100) / 100;
/** 한도 안에 들어가는 만큼만 적고 나머지는 개수로 */
function listed(values: string[], limit = DECISION_LIMITS.factValue - 40): string {
  const names = [...new Set(values.filter(Boolean))];
  const out: string[] = [];
  for (const name of names) {
    if (out.join(', ').length + name.length + 2 > limit) break;
    out.push(name);
  }
  return `${out.join(', ')}${out.length < names.length ? ` 외 ${names.length - out.length}개` : ''}`;
}

function checkText(items: CheckItem[]): string {
  const risk = items.filter((i) => i.level === 'risk'), blank = items.filter((i) => i.level === 'blank');
  const part = (label: string, list: CheckItem[]) => (list.length ? `${label} ${list.length} (${listed(list.map((i) => i.title), 150)})` : '');
  return [part('위험', risk), part('미기재', blank)].filter(Boolean).join(' · ') || '없음';
}

/** 배치안 하나의 비교 값. 항목과 순서는 모든 안이 같다 */
export function planFacts(model: ArchitectureModel, viewId: string, { registry = null, layers = ALL_LAYERS }: { registry?: TypeRegistry | null; layers?: readonly RunLayer[] } = {}): DecisionFact[] {
  const main = model.views.find((v) => v.id === viewId);
  if (!main) return [];
  const homes = new Map(eksPlacements(model).map((p) => [p.componentId, p.viewId]));
  // AWS 배치안에는 그 안의 EKS에 연결한 K8s View까지 포함한다
  const views: View[] = [main, ...(main.kind === 'aws' && layers.includes('kubernetes') ? model.views.filter((v) => v.kind === 'kubernetes' && v.clusterRef && homes.get(v.clusterRef) === main.id) : [])];
  const inPlan = new Set(views.map((v) => v.id));
  const placed = views.flatMap((v) => v.nodes).flatMap((n) => (n.componentId && model.components[n.componentId] ? [model.components[n.componentId]] : []));
  const components = [...new Map(placed.map((c) => [c.id, c])).values()].filter((c) => c.layer !== 'logical');

  const coverage = layerCoverage(model, layers);
  const index = coverage.plans.findIndex((p) => p.key === viewId);
  const missing = coverage.rows.filter((r) => !r.external && !r.spots[index]?.length).map((r) => r.name);

  const count = new Map<string, { n: number; blank: number }>();
  const shared = new Set(views.flatMap((v) => v.nodes.filter((n) => isVirtualHost(model, v, n)).map((n) => n.componentId)));
  let cpu = 0, memoryGb = 0, unknown = 0, known = 0, blank = 0, blankSpec = false;
  const grouped = components.some((c) => c.type === 'aws.nodegroup');
  for (const c of components) {
    const m = machineOf(c);
    // AWS 구성도에 워커 노드를 그렸으면 K8s View의 노드는 같은 것을 다시 그린 것이다
    if (!m || (grouped && c.type === 'k8s.node')) continue;
    const label = machineLabel(c);
    const sum = count.get(label) ?? { n: 0, blank: 0 };
    if (m.counted) sum.n += m.count; else sum.blank++;
    count.set(label, sum);
    if (shared.has(c.id)) continue;   // VM을 올린 호스트의 자원은 VM에서 센다
    if (!m.counted) { blank++; blankSpec ||= m.cpu !== null || m.memoryGb !== null; }
    else if (m.cpu === null || m.memoryGb === null) unknown += m.count;
    else { known += m.count; cpu += m.cpu * m.count; memoryGb += m.memoryGb * m.count; }
  }
  // 배치안에 그리지 않았을 뿐 서버가 필요 없다는 뜻은 아니다
  const pods = components.reduce((sum, c) => sum + (K8S_REPLICATED.has(c.type) && typeof c.properties?.replicas === 'number' ? c.properties.replicas : 0), 0);
  const servers = [...[...count].map(([label, { n, blank: empty }]) => (n ? `${label} ${n}대${empty ? ` (대수를 적지 않은 ${empty}개 제외)` : ''}` : empty ? `${label} 대수 적지 않음` : `${label} 0대`)), pods && `Pod ${pods}개`, !count.size && '그린 서버 없음'].filter(Boolean).join(' · ');
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  const managed = components.filter((c) => MANAGED.has(c.type));
  const checks = designChecks(model, { layers, baseViewId: main.kind === 'deployment' ? main.id : null });
  const st = main.strategy;
  const kind = (type: string) => registry?.types[type]?.label ?? type;
  return [
    { label: '실행 위치', value: `${coverage.total - missing.length}/${coverage.total}개 컴포넌트${missing.length ? ` · 없음: ${listed(missing)}` : ''}` },
    { label: '서버', value: servers },
    { label: 'CPU·메모리 합계', value: known ? [`${round(cpu)} vCPU · ${round(memoryGb)} GiB`, unknown && `사양을 적지 않은 ${unknown}대 제외`, blank && `대수를 적지 않은 ${blank}개 제외`].filter(Boolean).join(' · ') : unknown ? '사양을 적지 않음' : blankSpec ? '대수를 적지 않아 알 수 없음' : count.size ? '사양을 적지 않음' : '그린 서버 없음' },
    { label: '관리형 서비스', value: managed.length ? `${managed.length}개 · ${listed(managed.map((c) => (c.name.toLowerCase().includes(kind(c.type).toLowerCase()) ? c.name : `${c.name} (${kind(c.type)})`)))}` : '없음' },
    { label: '사용 기술', value: listed(components.map((c) => text(c.technology) || (c.type === 'aws.rds' && rdsEngine(c.properties ?? {})) || [c.type === 'aws.msk' ? 'Kafka' : text(c.properties?.engine), text(c.properties?.version)].filter(Boolean).join(' ') || text(c.properties?.runtime) || text(c.properties?.product) || text(c.properties?.os))) || '적지 않음' },
    { label: '한 대뿐인 구성', value: checkText(checks.filter((c) => c.rule === 'spof' && c.target?.kind === 'node' && inPlan.has(c.target.viewId))) },
    { label: '배포 전략', value: st ? `${RELEASE_LABEL[st.release.type] ?? st.release.type} · 롤백 목표 ${st.rollback.targetMin}분` : main.strategyMd?.trim() ? '글로만 적음' : '적지 않음' },
  ];
}

export function planOption(model: ArchitectureModel, viewId: string, options?: Parameters<typeof planFacts>[2]): DecisionOption {
  const name = comparablePlans(model, options?.layers).find((p) => p.viewId === viewId)?.name ?? '';
  return { ...blankOption(name.slice(0, DECISION_LIMITS.name)), viewId, facts: planFacts(model, viewId, options) };
}

/** 배치안 없이 직접 적는 대안 (예: 현행 유지) */
export const blankOption = (name = ''): DecisionOption => ({ name, viewId: null, chosen: false, effort: null, cost: '', pros: '', cons: '', facts: [] });

/** 비교표의 자동 칸: 나온 순서대로 모든 항목. 값이 없는 안은 빈 문자열 */
export function factRows(options: readonly DecisionOption[]): { label: string; values: string[]; same: boolean }[] {
  return [...new Set(options.flatMap((o) => o.facts.map((f) => f.label)))].map((label) => {
    const values = options.map((o) => o.facts.find((f) => f.label === label)?.value ?? '');
    return { label, values, same: options.length > 1 && values.every((v) => v === values[0]) };
  });
}

/** 저장한 비교 값이 지금 설계와 다른가. 지운 배치안은 비교하지 않는다 */
export function factsOutdated(options: readonly DecisionOption[], model: ArchitectureModel, settings?: Parameters<typeof planFacts>[2]): boolean {
  return options.some((o) => o.viewId && model.views.some((v) => v.id === o.viewId) && JSON.stringify(planFacts(model, o.viewId, settings)) !== JSON.stringify(o.facts));
}
export const refreshFacts = (options: readonly DecisionOption[], model: ArchitectureModel, settings?: Parameters<typeof planFacts>[2]): DecisionOption[] =>
  options.map((o) => (o.viewId && model.views.some((v) => v.id === o.viewId) ? { ...o, facts: planFacts(model, o.viewId, settings) } : o));
