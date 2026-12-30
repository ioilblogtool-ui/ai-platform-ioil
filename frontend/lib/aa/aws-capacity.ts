// AWS·VM·K8s 노드의 사양·수량 글자와 상자(계정·VPC·AZ, 환경·구역) 합계. 저장하는 값은 없고 속성에서 계산만 한다.
import type { ArchitectureModel, Component, View } from './architecture-types';

/** counted가 false면 대수를 적지 않은 것이다. count의 1은 자리만 채운 값이라 화면에 대수로 보이지 않는다 */
export type Machine = { count: number; counted: boolean; cpu: number | null; memoryGb: number | null };

const PER_CPU: Record<string, number> = { c: 2, m: 4, r: 8 };   // vCPU당 메모리(GiB)

/** 규격 이름에서 대당 vCPU·메모리. 비율이 일정한 c·m·r 5세대 이상만 계산하고, 확실하지 않으면 null */
export function instanceSpec(instanceType: unknown): { cpu: number; memoryGb: number } | null {
  if (typeof instanceType !== 'string') return null;
  const m = /^([cmr])([5-9])([a-z]*)(?:-flex)?\.(?:(large)|(\d*)xlarge)$/.exec(instanceType.trim().toLowerCase());
  if (!m || `${m[1]}${m[2]}${m[3]}` === 'c5n') return null;   // c5n은 비율이 다르다
  const cpu = m[4] ? 2 : 4 * Number(m[5] || 1);
  return { cpu, memoryGb: cpu * PER_CPU[m[1]] };
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const round = (n: number) => Math.round(n * 100) / 100;

const MACHINE_TYPES = new Set(['aws.nodegroup', 'aws.ec2', 'dep.vm', 'dep.host']);
export const REDUNDANCY_LABEL: Record<string, string> = { single: '이중화 없음', 'active-standby': 'Active-Standby', 'active-active': 'Active-Active' };
export const DB_ROLE_LABEL: Record<string, string> = { primary: '주 DB', standby: '대기 DB', read: '읽기 DB', archive: '보관 DB' };
export const REPLICATION_LABEL: Record<string, string> = { none: '복제 없음', sync: '동기 복제', async: '비동기 복제', 'shared-storage': '공유 스토리지' };
export const PROCESS_ROLE_LABEL: Record<string, string> = { web: 'WEB', was: 'WAS', app: 'APP', batch: '배치', cache: '캐시', broker: '브로커', monitoring: '모니터링' };
export const STORAGE_LABEL: Record<string, string> = { nas: 'NAS', san: 'SAN', local: '로컬 디스크' };
const named = (labels: Record<string, string>, v: unknown) => (typeof v === 'string' ? labels[v] : undefined);

/** 워커 노드·EC2·VM·물리 서버의 대수와 대당 사양. 직접 적은 값이 규격에서 계산한 값보다 우선한다 */
export function machineOf(c: Pick<Component, 'type' | 'properties'>): Machine | null {
  if (!MACHINE_TYPES.has(c.type)) return null;
  const p = c.properties ?? {};
  const spec = instanceSpec(p.instanceType);
  return {
    count: isNumber(p.count) ? p.count : 1,
    // EC2·워커 노드는 규격까지 적었으면 한 대로 본다
    counted: isNumber(p.count) || (c.type.startsWith('aws.') && Boolean(text(p.instanceType))),
    cpu: isNumber(p.cpu) ? p.cpu : spec?.cpu ?? null,
    memoryGb: isNumber(p.memoryGb) ? p.memoryGb : spec?.memoryGb ?? null,
  };
}

/** 가상화 호스트인가. 위에 올린 VM과 사양을 함께 더하면 같은 자원을 두 번 센다 */
export function isVirtualHost(model: ArchitectureModel, view: View, node: View['nodes'][number]): boolean {
  const c = node.componentId ? model.components[node.componentId] : undefined;
  if (c?.type !== 'dep.host') return false;
  if (c.properties?.usage === 'hypervisor') return true;
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  return view.nodes.some((n) => {
    if (!n.componentId || model.components[n.componentId]?.type !== 'dep.vm') return false;
    const seen = new Set([n.id]);
    for (let p = n.parentId ? byId.get(n.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) { if (p.id === node.id) return true; seen.add(p.id); }
    return false;
  });
}

const size = (cpu: number | null, memoryGb: number | null) =>
  [cpu === null ? null : `${round(cpu)} vCPU`, memoryGb === null ? null : `${round(memoryGb)} GiB`].filter(Boolean).join(' · ');

/** 캔버스 노드 안에 한 줄씩 보일 사양 */
export function specLines(c: Pick<Component, 'type' | 'properties'>): string[] {
  const p = c.properties ?? {};
  const join = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ');
  const machine = machineOf(c);
  if (machine && (c.type === 'dep.vm' || c.type === 'dep.host')) {
    // 서버 목록처럼 대당 사양 × 대수. 아무것도 적지 않은 서버에는 줄을 더하지 않는다
    const spec = size(machine.cpu, machine.memoryGb), each = c.type === 'dep.host' ? spec.replace('vCPU', '코어') : spec, count = isNumber(p.count) ? `${p.count}대` : '';
    return [each && count ? `${each} × ${count}` : each || count, join(text(p.product), text(p.os))].filter(Boolean);
  }
  if (machine) {
    const kind = text(p.instanceType);
    const total = size(machine.cpu === null ? null : machine.cpu * machine.count, machine.memoryGb === null ? null : machine.memoryGb * machine.count);
    // 규격도 대수도 적지 않았으면 '1대'라고 단정하지 않는다
    return [kind ? `${kind} × ${machine.count}` : isNumber(p.count) ? `${machine.count}대` : '', total, text(p.os) ?? ''].filter(Boolean);
  }
  switch (c.type) {
    case 'dep.process': return [join(named(PROCESS_ROLE_LABEL, p.role), isNumber(p.instances) && `${p.instances}개 실행`)].filter(Boolean);
    case 'dep.database': return [
      [text(p.engine), text(p.version)].filter(Boolean).join(' '),
      join(named(DB_ROLE_LABEL, p.role), named(REPLICATION_LABEL, p.replication), isNumber(p.instances) && `${p.instances}개 실행`),
    ].filter(Boolean);
    case 'dep.storage': return [join(named(STORAGE_LABEL, p.kind), text(p.capacity), text(p.sharing))].filter(Boolean);
    case 'dep.firewall': return [join(text(p.product), named(REDUNDANCY_LABEL, p.redundancy))].filter(Boolean);
    case 'dep.lb': return [join(named(REDUNDANCY_LABEL, p.redundancy))].filter(Boolean);
    case 'dep.line': return [join(text(p.bandwidth), isNumber(p.count) && `${p.count}회선`), text(p.counterpart) ?? ''].filter(Boolean);
    case 'dep.managed_db': return [join(text(p.engine), text(p.plan))].filter(Boolean);
    // 복제 수와 Pod 하나가 요청하는 CPU·메모리
    case 'k8s.deployment': return [join(isNumber(p.replicas) && `복제 ${p.replicas}`, text(p.cpuRequest), text(p.memoryRequest))].filter(Boolean);
    case 'k8s.hpa': return [join(isNumber(p.min) && isNumber(p.max) && `복제 ${p.min}~${p.max}`, isNumber(p.targetCPU) && `CPU ${p.targetCPU}%`)].filter(Boolean);
    case 'aws.eks': return [join(text(p.version) && `Kubernetes ${text(p.version)}`, p.privateApi === true && '비공개 API')].filter(Boolean);
    case 'aws.rds': return [
      join(text(p.engine), text(p.instanceClass)),
      join(p.role === 'primary' ? '주 DB' : p.role === 'standby' && '대기 DB', p.multiAz === true && 'Multi-AZ'),
    ].filter(Boolean);
    case 'aws.alb': return p.scheme === 'internal' ? ['내부'] : p.scheme === 'internet-facing' ? ['인터넷 연결'] : [];
    case 'aws.dx': return [text(p.bandwidth) ?? ''].filter(Boolean);
    case 'aws.system': return [text(p.role) ?? ''].filter(Boolean);
    case 'aws.service': return [text(p.service) ?? ''].filter(Boolean);
    case 'aws.s3': return p.versioning === true ? ['버전 관리'] : [];
    case 'aws.backup': return isNumber(p.retentionDays) ? [`${p.retentionDays}일 보관`] : [];
    default: return [];
  }
}

const SUMMED = new Set(['aws.account', 'aws.vpc', 'aws.az', 'dep.environment', 'dep.zone']);

/** 상자 제목줄에 보일 글자: 계정·VPC·AZ·환경·구역은 안에 있는 서버의 합계, VM·물리 서버는 자기 사양. 자원이 없는 상자는 넣지 않는다 */
export function boxTotals(model: ArchitectureModel, view: View): Map<string, string> {
  const out = new Map<string, string>();
  if (view.kind !== 'aws' && view.kind !== 'deployment') return out;
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  type Kind = 'hosts' | 'nodes' | 'servers' | 'vms';
  const sums = new Map<string, Record<Kind, { count: number; blank: number }> & { cpu: number; memoryGb: number; known: boolean; unknown: boolean }>();
  const none = () => ({ count: 0, blank: 0 });
  for (const node of view.nodes) {
    const component = node.componentId ? model.components[node.componentId] : undefined;
    const machine = component && machineOf(component);
    if (!machine) continue;
    if (component.type.startsWith('dep.') && specLines(component).length) out.set(node.id, specLines(component).join(' · '));
    const kind: Kind = component.type === 'aws.nodegroup' ? 'nodes' : component.type === 'dep.vm' ? 'vms' : component.type === 'dep.host' ? 'hosts' : 'servers';
    const shared = isVirtualHost(model, view, node);
    const seen = new Set([node.id]);
    for (let box = node.parentId ? byId.get(node.parentId) : undefined; box && !seen.has(box.id); box = box.parentId ? byId.get(box.parentId) : undefined) {
      seen.add(box.id);
      if (!SUMMED.has(model.components[box.componentId ?? '']?.type)) continue;
      const sum = sums.get(box.id) ?? { hosts: none(), nodes: none(), servers: none(), vms: none(), cpu: 0, memoryGb: 0, known: false, unknown: false };
      if (machine.counted) sum[kind].count += machine.count; else sum[kind].blank++;
      sums.set(box.id, sum);
      if (shared) continue;
      sum.cpu += (machine.cpu ?? 0) * machine.count;
      sum.memoryGb += (machine.memoryGb ?? 0) * machine.count;
      if (machine.cpu !== null || machine.memoryGb !== null) sum.known = true;
      if (machine.count && (!machine.counted || machine.cpu === null || machine.memoryGb === null)) sum.unknown = true;
    }
  }
  for (const [id, s] of sums) {
    const kinds = ([['hosts', '물리 서버'], ['nodes', '노드'], ['servers', 'EC2'], ['vms', 'VM']] as const).map(([key, label]) => ({ ...s[key], label }));
    const blank = kinds.some((k) => k.blank);
    out.set(id, [
      ...kinds.map((k) => (k.count ? `${k.label} ${k.count}` : k.blank ? `${k.label} 대수 미입력` : null)),
      blank && kinds.some((k) => k.count && k.blank) && '일부 대수 미입력',
      // 모르는 사양이 섞이면 모자란 합계를 전체처럼 보이지 않게 한다
      blank ? null : s.unknown ? s.known && '일부 사양 미입력' : s.known && size(s.cpu, s.memoryGb),
    ].filter(Boolean).join(' · '));
  }
  return out;
}
