// AWS 자원의 사양 글자와 상자(계정·VPC·AZ) 합계. 저장하는 값은 없고 속성에서 계산만 한다.
import type { ArchitectureModel, Component, View } from './architecture-types';

export type Machine = { count: number; cpu: number | null; memoryGb: number | null };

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

/** 워커 노드·EC2의 대수와 대당 사양. 직접 적은 값이 규격에서 계산한 값보다 우선한다 */
export function machineOf(c: Pick<Component, 'type' | 'properties'>): Machine | null {
  if (c.type !== 'aws.nodegroup' && c.type !== 'aws.ec2') return null;
  const p = c.properties ?? {};
  const spec = instanceSpec(p.instanceType);
  return {
    count: isNumber(p.count) ? p.count : 1,
    cpu: isNumber(p.cpu) ? p.cpu : spec?.cpu ?? null,
    memoryGb: isNumber(p.memoryGb) ? p.memoryGb : spec?.memoryGb ?? null,
  };
}

const size = (cpu: number | null, memoryGb: number | null) =>
  [cpu === null ? null : `${round(cpu)} vCPU`, memoryGb === null ? null : `${round(memoryGb)} GiB`].filter(Boolean).join(' · ');

/** 캔버스 노드 안에 한 줄씩 보일 사양 */
export function specLines(c: Pick<Component, 'type' | 'properties'>): string[] {
  const p = c.properties ?? {};
  const join = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ');
  const machine = machineOf(c);
  if (machine) {
    const kind = text(p.instanceType);
    const total = size(machine.cpu === null ? null : machine.cpu * machine.count, machine.memoryGb === null ? null : machine.memoryGb * machine.count);
    return [kind ? `${kind} × ${machine.count}` : `${machine.count}대`, total, text(p.os) ?? ''].filter(Boolean);
  }
  switch (c.type) {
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

const SUMMED = new Set(['aws.account', 'aws.vpc', 'aws.az']);

/** 계정·VPC·AZ 상자 → 안에 있는 워커 노드·EC2의 합계 글자. 자원이 없는 상자는 넣지 않는다 */
export function boxTotals(model: ArchitectureModel, view: View): Map<string, string> {
  const out = new Map<string, string>();
  if (view.kind !== 'aws') return out;
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const sums = new Map<string, { nodes: number; servers: number; cpu: number; memoryGb: number; unknown: boolean }>();
  for (const node of view.nodes) {
    const component = node.componentId ? model.components[node.componentId] : undefined;
    const machine = component && machineOf(component);
    if (!machine) continue;
    const seen = new Set([node.id]);
    for (let box = node.parentId ? byId.get(node.parentId) : undefined; box && !seen.has(box.id); box = box.parentId ? byId.get(box.parentId) : undefined) {
      seen.add(box.id);
      if (!SUMMED.has(model.components[box.componentId ?? '']?.type)) continue;
      const sum = sums.get(box.id) ?? { nodes: 0, servers: 0, cpu: 0, memoryGb: 0, unknown: false };
      if (component.type === 'aws.nodegroup') sum.nodes += machine.count; else sum.servers += machine.count;
      sum.cpu += (machine.cpu ?? 0) * machine.count;
      sum.memoryGb += (machine.memoryGb ?? 0) * machine.count;
      if (machine.count && (machine.cpu === null || machine.memoryGb === null)) sum.unknown = true;
      sums.set(box.id, sum);
    }
  }
  for (const [id, s] of sums) {
    out.set(id, [
      s.nodes ? `노드 ${s.nodes}` : null, s.servers ? `EC2 ${s.servers}` : null,
      // 모르는 사양이 섞이면 모자란 합계를 전체처럼 보이지 않게 한다
      s.unknown ? '일부 사양 미입력' : size(s.cpu, s.memoryGb),
    ].filter(Boolean).join(' · '));
  }
  return out;
}
