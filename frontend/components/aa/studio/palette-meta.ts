// 팔레트 메타 — 런타임 import 없음 (Node 테스트에서 바로 불러온다)
import type { TypeRegistry } from '@/lib/aa/architecture-types';

// 카테고리 색 (04 §1, 값은 globals.css의 --aa-*). 아이콘에만 쓴다 — 레지스트리를 받기 전에도 노드를 그릴 수 있게 기본값을 둔다
export const CATEGORY_COLOR: Record<string, string> = {
  application: 'var(--aa-application)',
  ai: 'var(--aa-ai)',
  data: 'var(--aa-data)',
  networking: 'var(--aa-networking)',
  general: 'var(--aa-general)',
  deployment: 'var(--aa-deployment)',
  aws: 'var(--aa-aws)',
  kubernetes: 'var(--aa-kubernetes)',
  operations: 'var(--aa-operations)',   // Sprint 11 운영 설계
};

// 배치안 신뢰 구역 색 (04 §6.10: external 회색 · dmz 보라 · internal teal · data 파랑)
export const TRUST_COLOR: Record<string, string> = {
  external: 'var(--aa-general)', dmz: 'var(--aa-networking)', internal: 'var(--aa-deployment)', data: 'var(--aa-data)',
};

export type ContainerLook = { color: string; border: string; dashed: boolean; borderWidth: number; fill: { color: string; percent: number } };
/** 상자(계정·VPC·서브넷·구역 등)의 색과 테두리. 캔버스와 이미지 내보내기가 같이 쓴다 */
export function containerLook({ type, tier, trust }: { type: string; tier?: string; trust?: string }, category: string): ContainerLook {
  const subnet = type === 'aws.subnet';
  const isZone = type === 'dep.zone' || type === 'dep.environment';
  const color = subnet ? (tier === 'public' ? 'var(--success)' : 'var(--info)')
    : type === 'aws.vpc' ? 'var(--text-secondary)'
      : type === 'aws.az' ? 'var(--text-muted)'
        : type === 'dep.zone' && trust ? TRUST_COLOR[trust] ?? CATEGORY_COLOR.deployment : CATEGORY_COLOR[category];
  return {
    color, border: type.startsWith('aws.') && !subnet ? 'var(--border-strong)' : color, dashed: isZone, borderWidth: isZone ? 1.5 : 1,
    fill: subnet ? { color, percent: 10 } : isZone ? { color: 'var(--surface)', percent: 100 } : { color: 'var(--aa-deployment)', percent: 6 },
  };
}
/** 상자 이름 옆의 작은 글자 */
export const containerKind = ({ type, tier, trust, technology }: { type: string; tier?: string; trust?: string; technology?: string }) =>
  (type === 'dep.zone' ? `zone · ${trust ?? ''}` : tier || technology || type.replace(/^dep\./, ''));

// icon은 components/Icon의 이름. 레지스트리의 icon(특수문자)은 Mermaid·문서용이라 화면에는 쓰지 않는다
export const TYPE_FALLBACK: Record<string, { icon: string; category: string }> = {
  client: { icon: 'monitor', category: 'application' },
  gateway: { icon: 'network', category: 'application' },
  service: { icon: 'server', category: 'application' },
  worker: { icon: 'worker', category: 'application' },
  external: { icon: 'cloud', category: 'application' },
  database: { icon: 'database', category: 'data' },
  cache: { icon: 'zap', category: 'data' },
  queue: { icon: 'list', category: 'data' },
  storage: { icon: 'storage', category: 'data' },
  group: { icon: 'frame', category: 'general' },
  note: { icon: 'note', category: 'general' },
  'aws.onprem': { icon: 'building', category: 'aws' },
  'aws.account': { icon: 'briefcase', category: 'aws' },
  'aws.system': { icon: 'monitor', category: 'aws' },
  'aws.dx': { icon: 'zap', category: 'aws' },
  'aws.dxgw': { icon: 'diamond', category: 'aws' },
  'aws.tgw': { icon: 'network', category: 'aws' },
  'aws.nodegroup': { icon: 'layers', category: 'aws' },
  'aws.ec2': { icon: 'server', category: 'aws' },
  'aws.ecr': { icon: 'archive', category: 'aws' },
  'aws.s3': { icon: 'storage', category: 'aws' },
  'aws.efs': { icon: 'files', category: 'aws' },
  'aws.backup': { icon: 'undo', category: 'aws' },
  'aws.kms': { icon: 'key', category: 'aws' },
  'aws.service': { icon: 'cloud', category: 'aws' },
  'aws.region': { icon: 'globe', category: 'aws' },
  'aws.vpc': { icon: 'frame', category: 'aws' },
  'aws.az': { icon: 'building', category: 'aws' },
  'aws.subnet': { icon: 'grid', category: 'aws' },
  'aws.alb': { icon: 'swap', category: 'aws' },
  'aws.nlb': { icon: 'swap', category: 'aws' },
  'aws.nat': { icon: 'external', category: 'aws' },
  'aws.elasticache': { icon: 'zap', category: 'aws' },
  'aws.msk': { icon: 'list', category: 'aws' },
  'aws.eks': { icon: 'cluster', category: 'aws' },
  'aws.rds': { icon: 'database', category: 'aws' },
  'k8s.namespace': { icon: 'frame', category: 'kubernetes' },
  'k8s.deployment': { icon: 'component', category: 'kubernetes' },
  'k8s.service': { icon: 'swap', category: 'kubernetes' },
  'k8s.ingress': { icon: 'network', category: 'kubernetes' },
  'k8s.hpa': { icon: 'trend-up', category: 'kubernetes' },
  // Sprint 7 배치안 (레지스트리 v3와 같은 아이콘)
  'dep.environment': { icon: 'template', category: 'deployment' },
  'dep.zone': { icon: 'grid', category: 'deployment' },
  'dep.platform': { icon: 'cloud', category: 'deployment' },
  'dep.host': { icon: 'building', category: 'deployment' },
  'dep.vm': { icon: 'server', category: 'deployment' },
  'dep.firewall': { icon: 'shield', category: 'deployment' },
  'dep.line': { icon: 'zap', category: 'deployment' },
  'dep.database': { icon: 'database', category: 'deployment' },
  'dep.storage': { icon: 'storage', category: 'deployment' },
  'dep.lb': { icon: 'swap', category: 'deployment' },
  'dep.managed_db': { icon: 'database', category: 'deployment' },
  'dep.managed_auth': { icon: 'key', category: 'deployment' },
  'dep.process': { icon: 'worker', category: 'deployment' },
  // Sprint 11 운영 설계 (레지스트리 v5와 같은 아이콘)
  'ops.metrics': { icon: 'chart', category: 'operations' },
  'ops.alerting': { icon: 'bell', category: 'operations' },
  'ops.collector': { icon: 'download', category: 'operations' },
  'ops.telemetry': { icon: 'activity', category: 'operations' },
  'ops.ci': { icon: 'worker', category: 'operations' },
  'ops.registry': { icon: 'archive', category: 'operations' },
  'ops.config_repo': { icon: 'branch', category: 'operations' },
  'ops.gitops': { icon: 'refresh', category: 'operations' },
};

/** 노드·팔레트의 아이콘과 분류. 레지스트리에 적힌 값이 먼저다 — 새 타입은 레지스트리만 고치면 된다 */
export function typeMeta(type: string, registry?: TypeRegistry | null): { icon: string; category: string } {
  const def = registry?.types[type], known = TYPE_FALLBACK[type];
  return { icon: def?.iconName ?? known?.icon ?? 'component', category: def?.category ?? known?.category ?? 'application' };
}

/**
 * Sprint 11 (Q11) 호환 배포 플래그: NEXT_PUBLIC_AA_OPS_STRATEGY=false면 운영 설계 팔레트·레이어 토글·구조화 전략 폼만 숨긴다.
 * v5 타입·관계 읽기/보존, V17~V19, strategy 정규화·Diff·저장·발행·복원은 그대로 동작한다(S11-6).
 */
export const OPS_UI_ENABLED = process.env.NEXT_PUBLIC_AA_OPS_STRATEGY !== 'false';

/**
 * 팔레트에 그리는 분류 순서. 여기에 없는 분류의 항목은 화면에 나오지 않는다.
 * Sprint 11 Step 6: 'operations'가 빠져 운영 설계 팔레트가 보이지 않던 Step 3 누락을 고쳤다(테스트로 레지스트리 분류 전부를 확인).
 */
export const PALETTE_CATEGORY_ORDER = ['deployment', 'operations', 'aws', 'kubernetes', 'application', 'ai', 'data', 'general'] as const;

export const DND_MIME = 'application/aa-type';
/** Sprint 8 (VIEW-05): 다른 View의 컴포넌트를 참조 노드로 끌어 놓을 때 */
export const REF_MIME = 'application/aa-ref';

export type PaletteItem = { type: string; label: string; icon: string; category: string; nodeKind: string };

/**
 * 한 View의 팔레트 항목. query가 있으면 label·type key·별칭으로 거른다 (대소문자 무시, 부분 일치).
 * 예: postgres → Database, redis → Cache, kafka → Queue
 */
export function paletteItems(registry: TypeRegistry | null, viewKind: string, query = '', { ops = OPS_UI_ENABLED }: { ops?: boolean } = {}): PaletteItem[] {
  const q = query.trim().toLowerCase();
  const out: PaletteItem[] = [];
  const hidden = (category: string) => !ops && category === 'operations';   // Sprint 11 (Q11) 숨김 빌드
  if (!registry) {
    for (const [type, f] of Object.entries(TYPE_FALLBACK)) {
      // 레지스트리가 없을 때: 배치안 타입은 배치안에서만, 나머지는 Logical에서만
      const view = f.category === 'operations' ? 'deployment' : f.category === 'aws' || f.category === 'kubernetes' || f.category === 'deployment' ? f.category : 'logical';
      if (view !== viewKind && type !== 'group' && type !== 'note') continue;
      if (hidden(f.category)) continue;
      if (!q || type.includes(q)) out.push({ type, label: type, icon: f.icon, category: f.category, nodeKind: type === 'group' || type === 'note' ? type : 'component' });
    }
    return out;
  }
  for (const [type, d] of Object.entries(registry.types)) {
    if (!d.views.includes(viewKind as never)) continue;
    if (hidden(d.category)) continue;
    const hay = [d.label, type, ...(d.aliases ?? [])].map((s) => s.toLowerCase());
    if (q && !hay.some((s) => s.includes(q))) continue;
    out.push({ type, label: d.label, icon: typeMeta(type, registry).icon, category: d.category, nodeKind: d.nodeKind });
  }
  return out;
}
