// AA Workbench 도메인 타입 (docs/aa-workbench/03_data-model.md §2.1과 1:1)
// Phase 2 이후 필드는 optional로 미리 둔다.

export const MODEL_SCHEMA_VERSION = 1;

export type ViewKind = 'logical' | 'deployment' | 'kubernetes' | 'aws' | 'apiflow';
export type ComponentLayer = 'logical' | 'deployment' | 'kubernetes' | 'aws' | 'general' | 'ops';   // Sprint 11: ops = 운영 설계
export type RelationType = 'calls' | 'realizes' | 'depends_on'
  // Sprint 11 (OPS-02, V17): 운영 설계 관계 — 표시 엣지는 deployment View에만
  | 'scrapes' | 'alerts_to' | 'ships_logs' | 'exports_traces' | 'builds' | 'pushes' | 'syncs';
export type NodeKind = 'component' | 'group' | 'note';
export type Protocol = 'HTTP' | 'HTTPS' | 'gRPC' | 'TCP' | 'AMQP' | 'Kafka' | 'JDBC' | 'RESP' | 'SFTP' | '파일' | '전문' | 'Other';

export interface ArchitectureModel {
  schemaVersion: number;
  components: Record<string, Component>;   // key = componentId
  relations: Record<string, Relation>;     // key = relationId
  views: View[];
  flows?: Record<string, ApiFlow>;         // Sprint 8 (API Flow, D-25)
}

/** 도메인 엔티티 — 버전 안에서 유일 ('cmp_…') */
export interface Component {
  id: string;
  type: string;                 // 타입 레지스트리 key
  layer: ComponentLayer;
  name: string;
  technology?: string;
  description?: string;         // Markdown (NOTE-01)
  properties: Record<string, unknown>;
  custom?: Record<string, string>;
  requirementIds: string[];
  decisionIds: string[];
  tags?: string[];
  /** 무엇을 보고 그렸는지. 비우면 표시하지 않는다 (V21, basis.ts) */
  basis?: Basis;
}

/** 컴포넌트 간 관계 ('rel_…') */
export interface Relation {
  id: string;
  type: RelationType;
  from: string;                 // componentId
  to: string;                   // componentId
  protocol?: Protocol;
  mode?: 'sync' | 'async';
  label?: string;
  // Sprint 8 (REL-05·06, D-26): calls 운영·보안 속성 — 값 칸 없음(유형만)
  timeoutMs?: number;
  retry?: { max: number; backoff: RetryBackoff };
  onFailure?: OnFailure;
  credential?: Credential;
  dataClass?: DataClass;
  /** 용도. 비어 있으면 양 끝에서 어림한다 (relation-purpose.ts) */
  purpose?: RelationPurpose;
  /** 정해진 때에만 오가면 그 주기 (예: 매일 02:00) */
  cycle?: string;
  basis?: Basis;
  requirementIds: string[];
}
/** API Flow (Sprint 8 · 03 ApiFlow · D-25). 본문 participant id = componentId */
export interface ApiFlow {
  id: string;                                   // 'flw_' + 영숫자 10
  name: string;
  endpoint?: { method: HttpMethod; path: string };
  description?: string;
  participantIds: string[];                     // Logical 컴포넌트, 순서 = participant 순서
  outcomes: FlowOutcome[];
  requirementIds: string[];
  auth?: { tokenIssuer?: string; tokenVerifier?: string; dataAccessor?: string };
  mermaid: string;
}
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface FlowOutcome { id: string; kind: 'success' | 'failure'; label: string; cause?: OutcomeCause }
export type OutcomeCause = 'auth' | 'validation' | 'timeout' | 'dependency_down' | 'queue_retry' | 'other';
export type RetryBackoff = 'none' | 'fixed' | 'exponential';
export type OnFailure = 'propagate' | 'fallback' | 'queue_retry' | 'ignore';
export type Credential = 'none' | 'session-cookie' | 'jwt-bearer' | 'api-key' | 'service-role' | 'mtls';
export type DataClass = 'public' | 'internal' | 'personal' | 'sensitive';
export type RelationPurpose = 'business' | 'data' | 'auth';
export type Basis = 'fact' | 'guess' | 'check';
export type ViewStage = 'asis' | 'tobe' | 'proposal';

/** View — 표현 계층 ('view_…') */
export interface View {
  id: string;
  kind: ViewKind;
  name: string;
  nodes: ViewNode[];
  edges: ViewEdge[];
  viewport?: { x: number; y: number; zoom: number };
  variant?: string;             // deployment 배치안 이름 (Sprint 7: 필수 1~60자)
  stage?: ViewStage;            // 배치안(deployment·aws·kubernetes)이 당시 구성인지 제안인지 (V21)
  clusterRef?: string;
  ownerComponentId?: string;    // 내부 구성 View(kind 'logical')의 주인 Logical 컴포넌트 (V20)
  strategyMd?: string;          // deployment 배포 전략 Markdown (Sprint 7, 64KB)
  strategy?: DeploymentStrategy;   // Sprint 11: 구조화 전략 (deployment·aws 배치안, V18)
}

/** 구조화 배포 전략 (Sprint 11 · DEP-04 · 03 "Sprint 11 모델 계약"). path·decisionId·validationId는 예약 — 보내면 400 */
export interface DeploymentStrategy {
  environments: { name: string; approvalRole?: string; promotion: 'same-image' | 'rebuild' }[];
  release: {
    type: 'rolling' | 'blue-green' | 'canary' | 'recreate';
    rolling?: { maxSurge: string; maxUnavailable: string };
    canary?: { steps: { weight: number; pauseMin: number }[] };
    blueGreen?: { switchBy: 'service-selector' | 'lb' | 'dns' };
  };
  gates: { name: string; metric: string; threshold: string; observeMin: number; requirementIds: string[] }[];
  rollback: { method: 'previous-image' | 'redeploy'; targetMin: number; trigger: string };
  fallback?: { targetViewId?: string; trigger: string; switchMethod: 'lb-weight' | 'dns' | 'manual'; ownerRole: string; targetMin: number; dbCondition: string };
  dbChange: { policy: 'expand-contract' | 'backward-compatible' | 'downtime' | 'none'; note?: string };
}

export interface ViewNode {
  id: string;                   // 'nd_…' (React Flow node id)
  componentId?: string;
  kind: NodeKind;
  parentId?: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  label?: string;               // group 전용 (≤120자)
  text?: string;                // note 전용 (1~2,000자)
}

export interface ViewEdge {
  id: string;                   // 'ed_…' (React Flow edge id)
  relationId: string;
  sourceHandle?: string;
  targetHandle?: string;
}

// ── API 응답 타입 ─────────────────────────────────────────
export type ProjectStatus = 'active' | 'archived';

export interface AaProject {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  readmeMd: string;
  careerProjectId?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 이어 둔 커리어 프로젝트 (읽기만 한다) */
export interface AaCareer {
  id: string; name: string; company: string; role: string; startMonth: string; endMonth: string | null;
  overview: string; outcomes: string[]; basis: 'proof' | 'self' | 'guess' | 'check';
}

// ── 프로젝트 파일 ──
export type FileIssue = { path: string; message: string };
export interface ProjectFilePreview {
  name: string; description: string | null;
  counts: { components: number; relations: number; views: number; flows: number; requirements: number; decisions: number };
  warnings: ValidationIssue[];
  /** 밖으로 보내기 전에 볼 곳 (IP·내부 도메인·이메일) */
  sensitive: { rule: string; path: string; sample: string }[];
}
export type ProjectFileExport = { filename: string; file: unknown; sensitive: ProjectFilePreview['sensitive'] };

export interface AaProjectSummary extends AaProject {
  latestVersion: null | { id: string; label: string; createdAt: string };
  draftRevision: number | null;
  draftUpdatedAt: string | null;
  openFindings: { high: number; medium: number; low: number };
}

export interface AaProjectDetail extends AaProject {
  career?: AaCareer | null;
  counts: {
    fr: number; nfr: number; versions: number; openFindings: number;
    validations: { total: number; passed: number }; decisions: number;
  };
}

export interface DraftResponse {
  model: ArchitectureModel;
  revision: number;
  baseVersion: null | VersionRef;
  updatedAt: string;
  /** V9·V11 경고 (Sprint 7: V11은 조회할 때마다 다시 계산) */
  warnings?: ValidationIssue[];
}

// ── 결정 기록 (ADR) ──
/** superseded는 다른 결정이 채택되며 대체된 것 */
export type DecisionStatus = 'proposed' | 'accepted' | 'superseded';
/** 배치안에서 계산한 비교 값의 사본 */
export interface DecisionFact { label: string; value: string }
export interface DecisionOption {
  name: string;
  /** 비교한 배치안. null이면 직접 적은 대안 */
  viewId: string | null;
  chosen: boolean;
  effort: 'low' | 'medium' | 'high' | null;
  cost: string; pros: string; cons: string;
  facts: DecisionFact[];
}
export interface DecisionInput {
  title: string; context: string; options: DecisionOption[]; decision: string; consequences: string;
  /** 비교 값을 계산한 Draft revision */
  basisRevision: number | null;
  supersedesId: string | null;
}
export interface Decision extends DecisionInput { id: string; code: string; status: DecisionStatus; decidedAt: string | null; createdAt: string; updatedAt: string }

// ── 버전 (Sprint 6) ──
export interface VersionRef { id: string; label: string; versionNo: number }
/** 발행 때 저장한 변경 요약 (03 §4). 첫 버전은 first: true */
export type DiffSummary =
  | { hashVersion: number; first: true; components: number; relations: number }
  | {
      hashVersion: number; first?: false;
      componentsAdded: number; componentsRemoved: number; componentsModified: number; requirementLinksChanged: number;
      relationsAdded: number; relationsRemoved: number; relationsModified: number;
      nodesReparented: number; viewChanges: number; layoutOnly: number; requirementsChanged: number;
      /** Sprint 8: API Flow (이전 버전에는 없음 — 0으로 읽는다) */
      flowsAdded?: number; flowsRemoved?: number; flowsModified?: number;
      /** Sprint 7: 같은 배치안의 배포 전략 변경·삭제 (이전 버전에는 없음) */
      strategiesChanged?: number;
    };
export interface VersionListItem { id: string; versionNo: number; label: string; note: string | null; diffSummary: DiffSummary | null; sourceRevision: number; createdAt: string }
export interface VersionRequirement {
  id: string; code: string; kind: string; category: string | null; title: string; target: string | null; metric: string | null; priority: string;
  current?: { title: string; target: string | null; metric: string | null; priority: string };
  deleted?: true;
}
export interface VersionDetail extends VersionListItem { model: ArchitectureModel; readmeMd: string; requirements: VersionRequirement[] }
export type StrategyPart = 'markdown' | 'release' | 'gates' | 'rollback' | 'fallback' | 'environments' | 'dbChange';

export interface PublishPreview {
  revision: number;
  latestVersion: VersionRef | null;
  suggestedLabel: string;
  summary: DiffSummary;
  noChanges: boolean;
  layoutOnly: number;
  snapshotHash: string;
  /** Sprint 11 (C2): V19 VM 복귀 경고 — 발행을 막지 않는다 */
  warnings?: ValidationIssue[];
}
export type FieldChange = { path: string; before: unknown; after: unknown };
/** GET /architecture/compare 의 변경 한 건 (Sprint 7 Step 4) */
export type CompareChange =
  | { kind: 'component.added' | 'component.removed'; componentId: string; name: string; type: string; viewIds: string[] }
  | { kind: 'component.modified'; componentId: string; name: string; type: string; fields: FieldChange[]; viewIds: string[] }
  | { kind: 'component.decisions'; componentId: string; name: string; added: string[]; removed: string[]; viewIds: string[] }
  | { kind: 'component.requirements'; componentId: string; name: string; added: string[]; removed: string[]; viewIds: string[] }
  | { kind: 'relation.added' | 'relation.removed'; relationId: string; relationType: string; from: string; to: string; fromId: string; toId: string; protocol: string | null }
  | { kind: 'relation.modified'; relationId: string; relationType: string; from: string; to: string; fromId: string; toId: string; fields: FieldChange[]; security?: true }
  | { kind: 'relation.requirements'; relationId: string; relationType: string; from: string; to: string; fromId: string; toId: string; added: string[]; removed: string[] }
  | { kind: 'view.added' | 'view.removed'; viewId: string; viewKind: string; variant: string }
  | { kind: 'view.renamed'; viewId: string; viewKind: string; before: string; after: string }
  | { kind: 'view.stage'; viewId: string; before: ViewStage | null; after: ViewStage | null }
  | { kind: 'view.cluster'; viewId: string; before: string | null; after: string | null }
  | { kind: 'view.strategy'; viewId: string; variant: string; change: 'added' | 'modified' | 'removed';
      /** Sprint 11: 바뀐 하위 항목 */ parts?: StrategyPart[]; /** Sprint 11 (C2): 'fallback-unset' */ warnings?: string[] }
  | { kind: 'view.node.added' | 'view.node.removed' | 'layout.moved' | 'layout.resized'; viewId: string; nodeId: string; name: string }
  | { kind: 'view.node.reparented'; viewId: string; nodeId: string; name: string; before: string | null; after: string | null }
  | { kind: 'requirement.snapshot_changed'; code: string; change: 'added' | 'modified' | 'removed'; fields: FieldChange[] }
  // Sprint 8: API Flow
  | { kind: 'flow.added' | 'flow.removed'; flowId: string; name: string; endpoint: string | null }
  | { kind: 'flow.modified'; flowId: string; name: string; fields: FieldChange[] }
  | { kind: 'flow.requirements'; flowId: string; name: string; added: string[]; removed: string[] }
  | { kind: 'flow.mermaid'; flowId: string; name: string };
export interface CompareViewMeta { id: string; kind: string; name: string; variant: string | null }
export interface CompareResult {
  from: { type: 'version'; id: string; label: string; versionNo: number; createdAt: string };
  to: { type: 'version'; id: string; label: string; versionNo: number; createdAt: string } | { type: 'draft'; revision: number; updatedAt: string };
  includeLayout: boolean;
  summary: DiffSummary;
  changes: CompareChange[];
  views: { from: CompareViewMeta[]; to: CompareViewMeta[] };
}
export interface PublishRequest { label?: string; note?: string; baseRevision: number; expectedLatestVersionId: string | null; snapshotHash: string }

export interface ValidationIssue {
  rule: string;
  path: string;
  message: string;
  /** V9 경고: 현재 프로젝트에서 찾지 못해 저장 시 제외한 요구사항 ID */
  removedIds?: string[];
  /** V11 경고(Sprint 7): 배치안의 Process 위치 */
  code?: string;
  viewId?: string;
  nodeId?: string;
}

export interface SaveDraftResult {
  revision: number;
  updatedAt: string;
  warnings: ValidationIssue[];
}

export type PropertyType = 'string' | 'text' | 'number' | 'boolean' | 'enum' | 'list';

/** 타입 레지스트리 속성 정의 (backend/lib/aa/type-registry.json) */
export interface PropertyDef {
  key: string;
  label: string;
  type: PropertyType;
  default?: unknown;
  options?: string[];
  min?: number;
  max?: number;
  integer?: boolean;
  pattern?: string;
  placeholder?: string;
}

export interface TypeDef {
  label: string; category: string; layer: ComponentLayer; icon: string;
  nodeKind: NodeKind; views: ViewKind[]; aliases?: string[]; properties: PropertyDef[];
  /** 화면 아이콘 (components/Icon의 이름). icon은 Mermaid·문서에 쓰는 글자다 */
  iconName?: string;
  /** 기술 이름 추천. 목록에 없는 값도 적을 수 있다 */
  technologies?: string[];
  /** Sprint 7: 자식을 담는 컴포넌트 (배치안의 환경·구역·플랫폼·VM) */
  container?: boolean;
  /** Sprint 7: realizes 관계의 시작(구현체)이 될 수 있음 */
  realizes?: boolean;
}

export interface TypeRegistry {
  version: number;
  categories: { key: string; label: string }[];
  propertyTypes?: PropertyType[];
  types: Record<string, TypeDef>;
}

// ── 내보내기 기준 (Sprint 6 Step 4) ──
/** README는 latest(최신 발행본, 없으면 Draft)를 쓸 수 있고, Ask AI·Mermaid는 draft·version만 */
export type ExportSource = { type: 'draft' } | { type: 'latest' } | { type: 'version'; versionId: string };
export type ExportBasis =
  | { source: 'draft'; revision: number; readAt: string }
  | { source: 'version'; versionId: string; label: string; versionNo: number; publishedAt: string; readAt: string };

// ── README.md 내보내기 (Sprint 4 Step 5) ──
export type ReadmeSections = { overview: boolean; logicalDiagram: boolean; nfr: boolean; deployment: boolean; deployStrategy: boolean; decisions?: boolean; /** Sprint 8: 고른 흐름 id */ apiFlows?: string[] };
export interface ReadmeExportRequest {
  format: 'readme-md';
  source?: ExportSource;
  sections?: Partial<ReadmeSections>;
  acknowledgedScan?: string | null;
}
export interface ReadmeExportResult {
  filename: string;
  contentType: string;
  content: string;
  contentHash: string;
  sections: ReadmeSections;
  basis: ExportBasis;
  approxTokens: number;
  acknowledgedWarnings?: number;
}
// ── Ask AI 번들 (Sprint 5 Step 1) ──
export type AskAiFormat = 'ai-md' | 'ai-json' | 'mermaid';
export type AskAiTemplate = 'design-review' | 'failure-scenarios' | 'adr-draft' | 'nfr-validation' | 'cost-estimate' | 'explain' | 'custom';
export type AskAiScope =
  | { type: 'project' }
  | { type: 'view'; viewId: string }
  | { type: 'components'; componentIds: string[] }
  | { type: 'requirement'; requirementId: string }
  | { type: 'flow'; flowId: string };
export interface AskAiExportRequest {
  format: AskAiFormat;
  source?: { type: 'draft' } | { type: 'version'; versionId: string };
  scope?: AskAiScope;
  template?: AskAiTemplate;
  question?: string;
  noteIds?: string[];
  acknowledgedScan?: string | null;
}
export interface AskAiExportResult {
  filename: string;
  contentType: string;
  content: string;
  contentHash: string;
  basis: ExportBasis;
  approxTokens: number;
  bundleId?: string;
  scopeLabel?: string;
  template?: AskAiTemplate;
  omitted?: { components: number };
  counts?: { components: number; relations: number };
  acknowledgedWarnings?: number;
}

// ── 외부 AI 수동 리뷰 (Sprint 5 Step 3) ──
/** 답변 붙여넣기에 넘기는 번들 (복사한 것 그대로) */
export interface ReviewBundle {
  bundleId: string;
  format: 'ai-md' | 'ai-json';
  /** Draft 기준(Sprint 5 저장분은 source 없이 revision만) 또는 버전 기준 (Sprint 6) */
  basis: { source?: 'draft'; revision: number } | { source: 'version'; versionId: string; label: string };
  scopeLabel: string;
  scope: AskAiScope;
  template: AskAiTemplate;
  question: string;
  bundleMd: string;
}
export interface ReviewListItem {
  id: string;
  mode: 'manual' | 'api';
  source: string;
  tools: string[];
  /** 원래 기준 — 바뀌지 않는다 */
  target: { type: 'draft'; revision: number } | { type: 'version'; versionId: string; label: string | null };
  /** 지금 기준: 버전 리뷰는 최신 발행본, Draft 리뷰는 현재 revision (Sprint 6 REV-M6) */
  current: { type: 'draft'; revision: number | null } | { type: 'version'; id: string; label: string };
  /** 당시 요구사항 기록: 버전 스냅샷 / 보낸 번들 원문 / 없음 (Sprint 6 Q16) */
  requirementsRecord: 'version' | 'bundle' | 'none';
  bundleLinked: boolean;
  bundleId: string | null;
  format: 'ai-md' | 'ai-json' | null;
  scopeLabel: string | null;
  template: AskAiTemplate | null;
  question: string | null;
  status: string;
  answerCount: number;
  staleBasis: boolean;
  createdAt: string;
  finishedAt: string | null;
  /** Sprint 12: 열린(open·accepted) Finding 수. 목록에만 있다 */
  findingCounts?: FindingCounts;
}
export interface ReviewAnswer { id: string; tool: string; answerMd: string; followUpOf: string | null; followUpQuestion: string | null; createdAt: string }
export interface ReviewDetail extends ReviewListItem { bundleMd: string | null; answers: ReviewAnswer[]; findings: Finding[] }

// ── Sprint 12 Finding (D-46) ──
export type FindingArea = 'reliability' | 'performance' | 'scalability' | 'security' | 'operations' | 'cost' | 'quality';
export type FindingSeverity = 'high' | 'medium' | 'low';
export type FindingStatus = 'open' | 'accepted' | 'rejected' | 'in_validation' | 'resolved';
export interface FindingCounts { high: number; medium: number; low: number }
export interface Finding {
  id: string;
  code: string;
  reviewId: string;
  /** 리뷰의 기준 — 바뀌지 않는다 */
  basis: { type: 'version'; versionId: string; label: string | null } | { type: 'draft'; revision: number } | null;
  area: FindingArea;
  severity: FindingSeverity;
  title: string;
  rationale: string;
  recommendation: string;
  origin: string;
  excerpt: string | null;
  answerId: string | null;
  componentIds: string[];
  anchor: 'component' | 'project';
  /** 연결 컴포넌트가 모두 현재 Draft에서 사라짐 */
  orphaned: boolean;
  status: FindingStatus;
  allowedTransitions: FindingStatus[];
  rejectReason: string | null;
  resolveReason: string | null;
  statusChangedAt: string | null;
  createdAt: string;
}
export interface FindingCreate {
  title: string;
  area?: FindingArea;
  severity?: FindingSeverity;
  rationale?: string;
  recommendation?: string;
  componentIds?: string[];
  answerId?: string | null;
  excerpt?: string | null;
}
export interface FindingStatusChange { status: FindingStatus; fromStatus: FindingStatus; rejectReason?: string; resolveReason?: string }

/** 422 SENSITIVE_DATA_DETECTED의 details */
export interface SensitiveScanDetails {
  issues: { rule: string; path: string; sample: string }[];
  confirmable: boolean;
  scanId: string | null;
}

export type RequirementKind = 'fr' | 'nfr';
export type RequirementStatus = 'active' | 'deprecated';
export type RequirementPriority = 'must' | 'should' | 'could';
export type RequirementCategory =
  | 'availability' | 'performance' | 'scalability' | 'security' | 'operability' | 'cost' | 'other';

export interface Requirement {
  id: string;
  code: string;
  kind: RequirementKind;
  title: string;
  category: RequirementCategory | null;
  description: string | null;
  target: string | null;
  metric: string | null;
  priority: RequirementPriority;
  status: RequirementStatus;
  sortOrder: number;
  /** Sprint 8 (REQ-06): NFR 측정 기준. 없으면 {} */
  measurement?: RequirementMeasurement;
  /** 요구사항 자료에서 등록한 항목의 출처. 없으면 {} (읽기 전용) */
  source?: RequirementSource;
}
export interface RequirementSource { intakeId?: string; area?: 'design' | 'delivery'; externalIds?: string[]; section?: string; quote?: string; page?: number }
export interface RequirementMeasurement { flowId?: string; endpoint?: string; environment?: string; load?: string; method?: string }

export type RequirementUpdate = Partial<Omit<Requirement, 'id' | 'code' | 'kind' | 'source'>>;
export type RequirementCreate = RequirementUpdate & Pick<Requirement, 'kind' | 'title'>;
export interface ListRequirementsParams {
  kind?: RequirementKind;
  category?: RequirementCategory;
  status?: RequirementStatus;
  area?: 'design' | 'delivery';
  limit?: number;
  offset?: number;
}

export interface ListProjectsParams {
  status?: ProjectStatus;
  q?: string;
  limit?: number;
  offset?: number;
}

/** 참조 아키텍처 패턴 (backend/lib/aa/patterns/*.json). modelFragment의 ID는 넣을 때 새로 만든다 */
export interface ArchitecturePattern {
  patternId: string;
  version: number;
  minRegistryVersion: number;
  order: number;
  name: string;
  viewType: ViewKind;
  category: string;
  summary: string;
  purpose: string;
  prerequisites: string[];
  pros: string[];
  cons: string[];
  alternatives: { role: string; technologies: string[] }[];
  failures: string[];
  /** 고른 것만 요구사항으로 등록한다. appliesTo는 modelFragment의 컴포넌트·관계 ID */
  requirements: (Required<Pick<RequirementCreate, 'title' | 'priority'>> & { key: string; category: RequirementCategory; description: string; target: string; metric: string; appliesTo: string[] })[];
  checklist: string[];
  modelFragment: ArchitectureModel;
  /** 있으면 내부 구성에만 넣는 패턴이다. 값은 어울리는 주인의 타입 */
  innerOf?: string[];
}

// ── AI 내부 구성 제안 (/api/aa/projects/:id/assist/detail) ──
type AssistItem = { key: string; name: string; type: string; technology?: string };
/** Claude에 보낼 내용 그대로. 빈 칸은 없다 */
export interface DetailAssistPreview {
  revision: number;
  context: {
    target: Omit<AssistItem, 'key'> & { description?: string; properties?: Record<string, unknown> };
    neighbors?: AssistItem[];
    inside?: AssistItem[];
    requirements?: { code: string; title: string }[];
    [key: string]: unknown;
  };
  /** 너무 많아 보내지 않은 수 */
  omitted: { neighbors: number; inside: number; requirements: number };
}
export interface SuggestedComponent { key: string; type: string; name: string; technology: string; description: string; reason: string; requirementIds: string[] }
/** from·to는 새 컴포넌트의 key(C1…)이거나 이미 있는 컴포넌트의 ID */
export interface SuggestedRelation { from: string; to: string; label: string; protocol: Protocol | ''; mode: 'sync' | 'async' }
export interface DetailSuggestion {
  revision: number;
  summary: string;
  components: SuggestedComponent[];
  relations: SuggestedRelation[];
  assumptions: string[];
  cautions: string[];
  /** 쓸 수 없어 뺀 제안과 이유 */
  dropped: string[];
  usage: { model: string; input: number; output: number; costUsd: number | null };
}

// ── 기술 현황·지원 종료일 ──
export type TechStatus = 'check' | 'review' | 'done';
export type TechNeighborKind = 'caller' | 'callee' | 'realizes' | 'realizedBy' | 'host' | 'hosted';
export interface TechUse {
  projectId: string; componentId: string; name: string; type: string; layer: string;
  /** 설계에 적힌 글자 그대로 */
  text: string;
  neighbors: { id: string; name: string; how: TechNeighborKind }[];
}
export interface TechLifecycle {
  id: string; productKey: string; productName: string; version: string;
  supportEnd: string | null; extendedEnd: string | null; sourceUrl: string | null; checkedAt: string | null;
  status: TechStatus; note: string; evidence: Record<string, string>; updatedAt: string;
}
export type TechLifecycleInput = Omit<TechLifecycle, 'id' | 'updatedAt'> & { updatedAt: string | null };
export interface TechRow {
  id: string; key: string; product: string;
  /** 설계에 버전이 없으면 빈 글자 */
  version: string;
  /** 날짜 후보를 물어볼 수 있는 endoflife.date 제품 이름 */
  sources: string[];
  checks: { id: string; text: string }[];
  uses: TechUse[];
  lifecycle: TechLifecycle | null;
}
export interface TechOverview { projects: { id: string; name: string }[]; rows: TechRow[] }
export interface TechRelease { name: string; label: string; supportEnd: string | null; extendedEnd: string | null; ended: boolean }
export interface TechReleases {
  source: string; label: string; pageUrl: string; policyUrl: string | null;
  supportLabel: string | null; extendedLabel: string | null; releases: TechRelease[];
}
