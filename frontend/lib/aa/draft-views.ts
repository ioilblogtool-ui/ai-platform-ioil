// 배치 초안: Logical 컴포넌트를 정해진 규칙으로 Deployment·AWS·K8s에 옮긴다 (순수 함수, AI 없음).
// 그대로 쓸 설계가 아니라 고치기 시작할 그림이다. 사양·대수·CIDR처럼 Logical에 없는 값은 지어내지 않고 비워 둔다.
import type { ArchitectureModel, Component, Relation, TypeRegistry, View, ViewNode } from './architecture-types';
import { layoutProblems, layoutView, LayoutError, sizeOf, type RunElk } from './auto-layout.ts';
import { innerOwners, ROOT_VIEW } from './detail-views.ts';
import { needsRunLocation } from './layer-links.ts';
import { addDeploymentView, addInfrastructureView, applyPlacements, cloneModel, realizesTargets, type ImportSummary, type NewId } from './model-ops.ts';
import { freeVariant, PATTERN_GAP, viewLimitError } from './pattern-ops.ts';

export type DraftForm = 'vm' | 'paas' | 'eks' | 'ec2' | 'k8s';
export type DraftKind = 'deployment' | 'aws' | 'kubernetes';
export const DRAFT_FORMS: { key: DraftForm; kind: DraftKind; label: string; variant: string; hint: string }[] = [
  { key: 'vm', kind: 'deployment', label: 'VM', variant: '초안 · VM', hint: '컴포넌트마다 VM을 하나씩 두고 외부 연결·앱·데이터 구역으로 나눕니다.' },
  { key: 'paas', kind: 'deployment', label: 'PaaS', variant: '초안 · PaaS', hint: '실행 요소는 플랫폼 하나에 모으고, 데이터 저장소는 관리형으로 둡니다.' },
  { key: 'eks', kind: 'aws', label: 'AWS + EKS', variant: '초안 · EKS', hint: 'AWS 구성도와, 거기에 이어진 K8s View를 함께 만듭니다. 가용 영역은 두 개로 둡니다.' },
  { key: 'ec2', kind: 'aws', label: 'AWS + EC2', variant: '초안 · EC2', hint: '컴포넌트마다 EC2를 하나씩 둡니다. 첫 번째 가용 영역에 놓으니, 나눌 것은 직접 옮기세요.' },
  { key: 'k8s', kind: 'kubernetes', label: 'K8s', variant: '초안 · K8s', hint: 'EKS가 아닌 Kubernetes입니다. 데이터 저장소는 클러스터 밖에 있다고 보고 뺍니다.' },
];
export const draftForm = (key: DraftForm) => DRAFT_FORMS.find((f) => f.key === key)!;

/** 실행 요소의 종류. skip이면 넣지 않는다 */
export type DraftPlace = 'process' | 'database' | 'storage' | 'managed_db' | 'managed_auth' | 'workload' | 'statefulset' | 'cronjob' | 'alb' | 'ec2' | 'rds' | 'elasticache' | 'msk' | 's3' | 'efs' | 'service' | 'system' | 'skip';
const PLACES: Record<Exclude<DraftPlace, 'skip'>, { type: string; label: string }> = {
  process: { type: 'dep.process', label: 'Process' }, database: { type: 'dep.database', label: '직접 운영 DB' }, storage: { type: 'dep.storage', label: '스토리지 (NAS·SAN)' }, managed_db: { type: 'dep.managed_db', label: 'Managed DB' }, managed_auth: { type: 'dep.managed_auth', label: 'Managed Auth' },
  workload: { type: 'k8s.deployment', label: 'K8s Deployment' }, statefulset: { type: 'k8s.statefulset', label: 'K8s StatefulSet' }, cronjob: { type: 'k8s.cronjob', label: 'K8s CronJob' }, alb: { type: 'aws.alb', label: 'ALB' }, ec2: { type: 'aws.ec2', label: 'EC2' }, rds: { type: 'aws.rds', label: 'RDS' }, elasticache: { type: 'aws.elasticache', label: 'ElastiCache' }, msk: { type: 'aws.msk', label: 'MSK (Kafka)' },
  s3: { type: 'aws.s3', label: 'S3' }, efs: { type: 'aws.efs', label: 'EFS' }, service: { type: 'aws.service', label: '기타 AWS 서비스' }, system: { type: 'aws.system', label: '사내·외부 시스템' },
};
/** K8s View에 그리는 것 */
const inPods = (place: DraftPlace) => place === 'workload' || place === 'statefulset' || place === 'cronjob';
export const placeLabel = (place: DraftPlace) => (place === 'skip' ? '넣지 않음' : PLACES[place].label);

export type DraftRow = { id: string; name: string; type: string; external: boolean; place: DraftPlace; choices: DraftPlace[]; note: string };
/** 새 배치안이면 null */
export type DraftTarget = string | null;

const STORES = new Set(['database', 'cache', 'queue', 'storage', 'ai.vector_db', 'data.broker']);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const techOf = (c: Component) => `${c.technology ?? ''} ${text(c.properties?.engine)}`.trim();

/** 이름으로 분명히 알 수 있는 AWS 서비스만 돌려준다. vpc는 VPC 안에 두는 것 */
function awsService(c: Component): { name: string; vpc: boolean } | null {
  const tech = techOf(c);
  const known: [RegExp, string, boolean][] = [
    [/elasticache|redis|valkey|memcached/i, 'Amazon ElastiCache', true], [/\bmsk\b|kafka/i, 'Amazon MSK', true], [/rabbitmq|activemq|amazon mq/i, 'Amazon MQ', true],
    [/opensearch/i, 'Amazon OpenSearch Service', true], [/\bsqs\b/i, 'Amazon SQS', false], [/eventbridge/i, 'Amazon EventBridge', false], [/bedrock/i, 'Amazon Bedrock', false],
  ];
  const hit = known.find(([re]) => re.test(tech));
  if (hit) return { name: hit[1], vpc: hit[2] };
  const own = (c.technology ?? '').trim();
  return /^(aws|amazon) /i.test(own) ? { name: own, vpc: false } : null;
}

/** 전용 타입이 있는 서비스 */
const OWN_TYPE: Record<string, DraftPlace> = { 'Amazon ElastiCache': 'elasticache', 'Amazon MSK': 'msk' };

type Suggestion = [DraftPlace, string?];
const COMPUTE: Record<DraftForm, DraftPlace> = { vm: 'process', paas: 'process', eks: 'workload', ec2: 'ec2', k8s: 'workload' };

/** 종류와 적힌 기술로 정한 기본값. 두 번째는 화면에 보일 이유 */
function suggest(c: Component, form: DraftForm): Suggestion {
  const kind = draftForm(form).kind, run = COMPUTE[form], tech = techOf(c), p = c.properties ?? {};
  if (c.type === 'external') return kind === 'aws' ? ['system', '우리가 배포하지 않아 바깥에 놓습니다'] : ['skip', '우리가 배포하지 않습니다'];
  if (c.type === 'client') {
    if (p.channel === 'web') return [run, '웹 화면을 내주는 서버로 봅니다'];
    return kind === 'aws' ? ['system', '서버에 배포하지 않아 바깥에 놓습니다'] : ['skip', p.channel ? '서버에 배포하지 않습니다' : '웹 화면을 직접 배포하면 바꾸세요'];
  }
  if (c.type === 'ai.model') {
    const remote = p.hosting === 'external-api' || (!p.hosting && /anthropic|openai|bedrock|gemini|vertex/i.test(tech));
    if (kind === 'aws' && /bedrock/i.test(tech)) return ['service', 'Amazon Bedrock'];
    if (remote || p.hosting === 'managed') return kind === 'aws' ? ['system', '바깥 API를 부릅니다'] : ['skip', '바깥 API를 부릅니다'];
    if (p.hosting === 'self-hosted' || /vllm|ollama|sglang|tgi|triton/i.test(tech)) return [run, '직접 띄우는 모델입니다. GPU 노드가 필요한지 확인하세요'];
    return ['skip', '직접 띄우는지 적혀 있지 않습니다'];
  }
  if (c.type === 'ai.mcp_server' && p.transport === 'stdio') return ['skip', '부르는 쪽 안에서 함께 실행됩니다 (stdio)'];

  if (STORES.has(c.type)) {
    if (form === 'k8s') return ['skip', '클러스터 밖에 있다고 봅니다'];
    if (form === 'vm') return c.type === 'storage' && p.kind === 'file' ? ['storage', '함께 쓰는 파일 저장소로 봅니다'] : [c.type === 'database' ? 'database' : 'process', 'VM에 직접 설치하는 것으로 봅니다'];
    if (form === 'paas') return ['managed_db', c.type === 'database' ? '' : '관리형 서비스로 봅니다'];
    if (c.type === 'storage') return p.kind === 'file' || /\bn?fs\b|\befs\b/i.test(tech) ? ['efs', ''] : p.kind === 'block' ? ['service', '블록 저장소입니다. 서비스 이름을 적으세요'] : ['s3', p.kind || /s3|minio|blob/i.test(tech) ? '' : '종류가 없어 객체 저장소로 봅니다'];
    if (/postgres|pgvector|mysql|mariadb|oracle|sql ?server|aurora/i.test(tech)) return ['rds', ''];
    if (c.type === 'ai.vector_db' && /qdrant|milvus|weaviate/i.test(tech)) return [run === 'workload' ? 'statefulset' : run, '직접 띄우는 것으로 봅니다. 저장 공간을 정하세요'];
    if (/pinecone/i.test(tech)) return ['system', '바깥 서비스입니다'];
    if (c.type === 'database' && !tech) return ['rds', 'DB 종류가 없어 RDS로 봅니다'];
    const service = awsService(c), own = service && OWN_TYPE[service.name];
    return own ? [own, ''] : ['service', service?.name ?? '서비스 이름을 직접 적으세요'];
  }

  if (kind === 'aws') {
    if (c.type === 'gateway' && !/kong|nginx|envoy|spring|apisix|traefik|api gateway/i.test(tech)) return ['alb', '들어오는 요청을 나누는 곳으로 봅니다'];
    const service = /^(aws|amazon) /i.test((c.technology ?? '').trim()) ? awsService(c) : null;
    if (service) return ['service', service.name];
  }
  if (run === 'workload' && c.properties?.trigger === 'schedule') return ['cronjob', '정해진 시각에 도는 작업입니다'];
  return [run, ''];
}

const podChoices = (c: Component): DraftPlace[] => (STORES.has(c.type) ? ['workload', 'statefulset'] : c.type === 'worker' ? ['workload', 'cronjob'] : ['workload']);
function choicesFor(c: Component, form: DraftForm): DraftPlace[] {
  const kind = draftForm(form).kind;
  if (kind === 'kubernetes') return c.type === 'external' ? ['skip'] : [...podChoices(c), 'skip'];
  if (kind === 'deployment') return c.type === 'external' ? ['managed_auth', 'skip'] : STORES.has(c.type) ? [...(form === 'vm' && c.type === 'database' ? ['database' as const] : []), 'process', ...(form === 'vm' && c.type === 'storage' ? ['storage' as const] : []), 'managed_db', 'skip'] : ['process', 'skip'];
  if (c.type === 'external') return ['system', 'skip'];
  return [
    ...(form === 'eks' ? podChoices(c) : []), 'ec2',
    ...(c.type === 'gateway' ? ['alb' as const] : []), ...(c.type === 'database' || c.type === 'ai.vector_db' ? ['rds' as const] : []),
    ...(c.type === 'cache' ? ['elasticache' as const] : []), ...(c.type === 'queue' || c.type === 'data.broker' ? ['msk' as const] : []),
    ...(c.type === 'storage' || c.type === 'client' ? ['s3' as const] : []), ...(c.type === 'storage' ? ['efs' as const] : []), 'service', 'system', 'skip',
  ];
}

/** 이 View에서 Logical 컴포넌트를 구현하는 컴포넌트들 */
function implementersIn(model: ArchitectureModel, view: View | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const n of view?.nodes ?? []) if (n.componentId) for (const id of realizesTargets(model, n.componentId)) out.set(id, [...(out.get(id) ?? []), n.componentId]);
  return out;
}

/** 초안을 넣을 수 있는 있던 배치안. AWS는 비어 있을 때만 (네트워크 상자를 다시 그릴 수 없다) */
export function draftTargets(model: ArchitectureModel, form: DraftForm): View[] {
  const { kind } = draftForm(form);
  return model.views.filter((v) => v.kind === kind && (kind !== 'aws' || !v.nodes.length));
}

/** 초안에 넣을 후보. 내부 구성의 컴포넌트는 주인과 함께 배포되므로 뺀다. 고른 배치안에 이미 이어진 것도 뺀다 */
export function draftRows(model: ArchitectureModel, form: DraftForm, target: DraftTarget = null): DraftRow[] {
  const inner = innerOwners(model), done = implementersIn(model, model.views.find((v) => v.id === target));
  return Object.values(model.components)
    .filter((c) => c.layer === 'logical' && !inner.has(c.id) && !done.has(c.id))
    .map((c) => {
      const [place, note = ''] = suggest(c, form);
      return { id: c.id, name: c.name, type: c.type, external: !needsRunLocation(c), place, choices: choicesFor(c, form), note };
    });
}

const ENGINES: Record<string, string> = { postgres: 'PostgreSQL', mysql: 'MySQL', mongodb: 'MongoDB', redis: 'Redis', memcached: 'Memcached', kafka: 'Apache Kafka', rabbitmq: 'RabbitMQ', sqs: 'Amazon SQS' };
/** Logical에 적힌 값만 옮긴다 */
function propertiesFor(c: Component, place: DraftPlace): Record<string, unknown> {
  const p = c.properties ?? {}, out: Record<string, unknown> = {};
  const put = (key: string, value: unknown) => { if (value !== undefined && value !== null && value !== '') out[key] = value; };
  const product = c.technology?.trim() || ENGINES[text(p.engine)] || '', version = text(p.version);
  const engine = product && version && !product.includes(version) ? `${product} ${version}` : product;
  if (place === 'process') { put('runtime', text(p.runtime) || engine); put('port', p.port); put('instances', p.replicas); }
  if (place === 'workload') { put('replicas', p.replicas); put('containerPort', p.port); }
  if (place === 'statefulset') put('replicas', p.replicas);
  if (place === 'cronjob') put('schedule', p.schedule);
  if (place === 'ec2') put('count', p.replicas);
  if (place === 'managed_db') put('engine', engine);
  if (place === 'database') { put('engine', product); if (!product.includes(version)) put('version', version); put('port', p.port); }
  if (place === 'rds') { put('engine', engine); if (/aurora/i.test(engine)) out.aurora = true; if (p.ha === 'multi-az') out.multiAz = true; if (p.ha === 'none') out.multiAz = false; }
  if (place === 'elasticache') { put('engine', product.replace(/^(amazon |aws )?elasticache( for)? ?/i, '')); if (!product.includes(version)) put('version', version); }
  if (place === 'service') put('service', awsService(c)?.name);
  if (place === 'system') put('role', c.type === 'client' ? '사용자 화면' : '');
  return out;
}

export type DraftOptions = {
  target: DraftTarget;
  variant: string;
  /** Deployment 초안의 환경 */
  stage: 'prod' | 'staging' | 'dev';
  /** ALB를 어디에서 부르는가. 모르면 비워 둔다 */
  entry: 'internet-facing' | 'internal' | null;
};
export const STAGES = { prod: '운영', staging: '스테이징', dev: '개발' } as const;

export type Draft = {
  model: ArchitectureModel;
  /** 새로 놓은 노드. 첫 번째가 열어 볼 View */
  views: { viewId: string; nodeIds: string[] }[];
  summary: ImportSummary;
};

/** 고른 대로 모델에 더한다. 자리는 아직 정하지 않았다 (placeDraft) */
export function buildDraft(model: ArchitectureModel, form: DraftForm, rows: Pick<DraftRow, 'id' | 'place'>[], options: DraftOptions, registry: TypeRegistry | null, newId: NewId): Draft | { error: string } {
  const { kind } = draftForm(form);
  const chosen = rows.flatMap((r) => { const c = model.components[r.id]; return c && r.place !== 'skip' ? [{ c, place: r.place }] : []; });
  if (!chosen.length) return { error: '넣을 컴포넌트를 하나 이상 고르세요.' };
  if (chosen.some(({ place }) => !registry?.types[PLACES[place as keyof typeof PLACES].type])) return { error: '화면의 타입 정보가 오래되었습니다. 새로고침한 뒤 다시 넣어 주세요.' };

  // 넣을 View를 먼저 정한다. 하나라도 만들 수 없으면 아무것도 바꾸지 않는다
  let next = cloneModel(model), mainId = options.target;
  if (!mainId) {
    const limit = viewLimitError(next, kind);
    if (limit) return { error: limit };
    const made = kind === 'deployment' ? addDeploymentView(next, options.variant, newId) : addInfrastructureView(next, kind, options.variant, newId);
    if (!made.viewId) return { error: made.error ?? '배치안을 만들 수 없습니다.' };
    next = made.model; mainId = made.viewId;
  } else if (!draftTargets(next, form).some((v) => v.id === mainId)) return { error: '고른 배치안에는 초안을 넣을 수 없습니다.' };
  let podViewId: string | null = kind === 'kubernetes' ? mainId : null;
  if (kind === 'aws' && chosen.some((x) => inPods(x.place))) {
    const limit = viewLimitError(next, 'kubernetes');
    if (limit) return { error: `${limit} 하나를 지우거나 EC2로 만드세요.` };
    const name = next.views.find((v) => v.id === mainId)!.variant ?? options.variant.trim();
    const made = addInfrastructureView(next, 'kubernetes', freeVariant(next, 'kubernetes', name), newId);
    if (!made.viewId) return { error: made.error ?? 'K8s View를 만들 수 없습니다.' };
    next = made.model; podViewId = made.viewId;
  }
  const main = next.views.find((v) => v.id === mainId)!, pods = next.views.find((v) => v.id === podViewId);
  const fresh = !main.nodes.length;
  const before = Object.keys(next.components).length;
  const added = new Map<string, string[]>([[main.id, []], ...(pods ? [[pods.id, []] as [string, string[]]] : [])]);

  const put = (view: View, type: string, name: string, properties: Record<string, unknown> = {}, parentId?: string) => {
    const id = newId('cmp'), nodeId = newId('nd'), def = registry!.types[type];
    next.components[id] = { id, type, layer: def.layer, name: name.slice(0, 120), properties, requirementIds: [], decisionIds: [] };
    const node: ViewNode = { id: nodeId, kind: 'component', componentId: id, position: { x: 0, y: 0 }, ...(parentId ? { parentId } : {}), ...(def.container ? { width: 200, height: 100 } : {}) };
    view.nodes.push(node);
    added.get(view.id)!.push(nodeId);
    return { id, nodeId };
  };
  /** 처음 쓸 때 한 번만 만드는 상자 */
  const boxes = new Map<string, string>();
  const box = (key: string, make: () => { nodeId: string }) => { let id = boxes.get(key); if (!id) boxes.set(key, id = make().nodeId); return id; };
  /** 그리는 View의 끝점. EKS에 올린 것은 AWS 그림에서 EKS가 대신한다 */
  const ends = new Map<string, Map<string, string[]>>([...added.keys()].map((id) => [id, implementersIn(next, next.views.find((v) => v.id === id))]));
  const place = (view: View, c: Component, kindOf: DraftPlace, parentId?: string, properties: Record<string, unknown> = {}) => {
    const { type } = PLACES[kindOf as keyof typeof PLACES];
    const { id } = put(view, type, c.name, { ...propertiesFor(c, kindOf), ...properties }, parentId);
    ends.get(view.id)!.set(c.id, [id]);
    if (registry!.types[type].realizes) { const rel = newId('rel'); next.relations[rel] = { id: rel, type: 'realizes', from: id, to: c.id, requirementIds: [] }; }
  };

  if (kind === 'deployment') {
    const env = () => (fresh ? box('env', () => put(main, 'dep.environment', STAGES[options.stage], { stage: options.stage })) : undefined);
    const ZONES = { dmz: '외부 연결 구역', internal: '앱 구역', data: '데이터 구역' } as const;
    const zone = (key: keyof typeof ZONES) => box(key, () => put(main, 'dep.zone', ZONES[key], { trust: key }, env()));
    // 구역이 앞에서 뒤로 놓이게 요청이 지나가는 순서로 넣는다
    const zoneOf = (c: Component) => (STORES.has(c.type) ? 'data' : c.type === 'client' || c.type === 'gateway' ? 'dmz' : 'internal');
    const order = Object.keys(ZONES);
    for (const { c, place: to } of [...chosen].sort((a, b) => order.indexOf(zoneOf(a.c)) - order.indexOf(zoneOf(b.c)))) {
      if (to !== 'process' && to !== 'database') place(main, c, to, form === 'vm' && (to === 'managed_db' || to === 'storage') ? zone('data') : env());
      else if (form === 'vm') place(main, c, to, put(main, 'dep.vm', `${c.name.slice(0, 116)} VM`, {}, zone(zoneOf(c))).nodeId);
      else place(main, c, to, box('platform', () => put(main, 'dep.platform', '플랫폼', {}, env())));
    }
  }

  if (pods) {
    const space = pods.nodes.length ? undefined : box('namespace', () => put(pods, 'k8s.namespace', 'app'));
    for (const { c, place: to } of chosen) if (inPods(to)) place(pods, c, to, space);
  }

  if (kind === 'aws') {
    const has = (...places: DraftPlace[]) => chosen.some((x) => places.includes(x.place));
    const inVpc = (c: Component) => awsService(c)?.vpc === true;
    const region = () => box('region', () => put(main, 'aws.region', '서울 리전', { region: 'ap-northeast-2' }));
    const vpc = () => box('vpc', () => put(main, 'aws.vpc', 'VPC', {}, region()));
    const TIERS = { public: '공개 서브넷', 'private-app': '앱 서브넷', 'private-data': '데이터 서브넷' } as const;
    const wanted = [
      ...(has('alb') && options.entry === 'internet-facing' ? ['public' as const] : []), ...(has('workload', 'statefulset', 'cronjob', 'ec2') ? ['private-app' as const] : []),
      ...(has('rds', 'elasticache', 'msk') || chosen.some((x) => x.place === 'service' && inVpc(x.c)) ? ['private-data' as const] : []),
    ];
    // 쓰이는 서브넷은 두 영역에 똑같이 만든다
    if (wanted.length) for (const z of ['a', 'c'] as const) {
      const az = box(`az-${z}`, () => put(main, 'aws.az', `가용 영역 ${z.toUpperCase()}`, { zone: `ap-northeast-2${z}` }, vpc()));
      for (const tier of wanted) box(`${tier}-${z}`, () => put(main, 'aws.subnet', `${TIERS[tier]} ${z.toUpperCase()}`, { tier }, az));
    }
    if (pods) {
      const eks = put(main, 'aws.eks', 'EKS', {}, vpc());
      pods.clusterRef = eks.id;
      for (const z of ['a', 'c']) put(main, 'aws.nodegroup', `워커 노드 ${z.toUpperCase()}`, {}, boxes.get(`private-app-${z}`));
      for (const x of chosen) if (inPods(x.place)) ends.get(main.id)!.set(x.c.id, [eks.id]);
    }
    for (const { c, place: to } of chosen) {
      if (inPods(to)) continue;
      const parent = to === 'system' ? undefined : to === 'ec2' ? boxes.get('private-app-a') : to === 'rds' || to === 'elasticache' || to === 'msk' || (to === 'service' && inVpc(c)) ? boxes.get('private-data-a')
        : to === 'alb' || to === 'efs' ? vpc() : region();
      place(main, c, to, parent, to === 'alb' && options.entry ? { scheme: options.entry } : {});
    }
  }

  // Logical에 그려진 호출을 실행 요소끼리 다시 잇는다. timeout·인증 같은 값은 Logical 관계에만 둔다
  const root = next.views.find((v) => v.id === ROOT_VIEW);
  const calls = (root?.edges ?? []).flatMap((e) => { const r = next.relations[e.relationId]; return r?.type === 'calls' ? [r] : []; });
  let newRelations = 0;
  for (const view of [main, ...(pods && pods !== main ? [pods] : [])]) {
    const mine = new Set(view.nodes.filter((n) => added.get(view.id)!.includes(n.id)).map((n) => n.componentId)), at = ends.get(view.id)!;
    const drawn = new Set(view.edges.map((e) => next.relations[e.relationId]).filter(Boolean).map((r) => `${r.from}>${r.to}`));
    const wires = new Map<string, Relation[]>();
    for (const r of calls) for (const from of at.get(r.from) ?? []) for (const to of at.get(r.to) ?? []) {
      const key = `${from}>${to}`;
      if (from !== to && (mine.has(from) || mine.has(to)) && !drawn.has(key)) wires.set(key, [...(wires.get(key) ?? []), r]);
    }
    for (const [key, same] of wires) {
      const [from, to] = key.split('>'), id = newId('rel');
      // 여러 호출이 한 선으로 모이면 모두 같은 값만 남긴다
      const shared = Object.fromEntries((['protocol', 'mode', 'purpose'] as const).flatMap((k) => (same[0][k] && same.every((r) => r[k] === same[0][k]) ? [[k, same[0][k]]] : [])));
      next.relations[id] = { id, type: 'calls', from, to, ...shared, requirementIds: [] };
      view.edges.push({ id: newId('ed'), relationId: id });
      newRelations++;
    }
  }

  const views = [...added].map(([viewId, nodeIds]) => ({ viewId, nodeIds })).filter((v) => v.nodeIds.length);
  return {
    model: next, views,
    summary: { newComponents: Object.keys(next.components).length - before, reused: 0, newRelations, skippedRelations: 0, newGroups: 0, newNodes: views.reduce((n, v) => n + v.nodeIds.length, 0), draft: next.views.find((v) => v.id === mainId)!.variant },
  };
}

/** 새 노드끼리 정렬한 뒤, 있던 노드가 있으면 그 오른쪽에 놓는다. 있던 노드는 움직이지 않는다 */
export async function placeDraft(draft: Draft, registry: TypeRegistry | null, run: RunElk): Promise<ArchitectureModel> {
  let model = draft.model;
  for (const { viewId, nodeIds } of draft.views) {
    const view = model.views.find((v) => v.id === viewId)!, own = new Set(nodeIds);
    const part: View = { ...view, nodes: view.nodes.filter((n) => own.has(n.id)) };
    const alone = { ...model, views: [part] };
    const spots = await layoutView(alone, viewId, { direction: view.kind === 'aws' ? 'DOWN' : 'RIGHT', registry }, run);
    const { overlaps, outside } = layoutProblems(applyPlacements(alone, viewId, spots), viewId, registry);
    if (overlaps.length || outside.length) throw new LayoutError('겹치지 않게 놓지 못해 초안을 넣지 않았습니다.');
    const old = view.nodes.filter((n) => !own.has(n.id) && !n.parentId);
    if (old.length) {
      const roots = part.nodes.filter((n) => !n.parentId).map((n) => spots.get(n.id)!);
      const dx = Math.ceil(Math.max(...old.map((n) => n.position.x + sizeOf(model, n, registry).width)) + PATTERN_GAP - Math.min(...roots.map((p) => p.x)));
      const dy = Math.round(Math.min(...old.map((n) => n.position.y)) - Math.min(...roots.map((p) => p.y)));
      for (const n of part.nodes) if (!n.parentId) { const p = spots.get(n.id)!; spots.set(n.id, { ...p, x: p.x + dx, y: p.y + dy }); }
    }
    model = applyPlacements(model, viewId, spots);
  }
  return model;
}
