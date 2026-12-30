// AA Workbench API 클라이언트 (의존성 주입형).
// 브라우저 기본 인스턴스는 architecture-api.ts에서 만든다. 이 파일은 런타임 import가 없어 Node에서도 테스트 가능.
//
// 기존 lib/api.ts의 apiFetch는 오류를 `error` 문자열로만 던지므로,
// AA는 { status, code, details }를 보존하는 전용 래퍼를 쓴다 (409 충돌 처리에 currentRevision 필요).
import type {
  AaCareer, AaProject, AaProjectDetail, ProjectFileExport, ProjectFilePreview, AaProjectSummary, ArchitectureModel, DetailAssistPreview, DetailSuggestion, DiffSummary, DraftResponse,
  CompareResult, PublishPreview, PublishRequest, VersionDetail, VersionListItem,
  AskAiExportRequest, AskAiExportResult, ListProjectsParams, ListRequirementsParams, ProjectStatus, ReadmeExportRequest, ReadmeExportResult,
  Requirement, RequirementCreate, ReviewBundle, ReviewDetail, ReviewListItem,
  Decision, DecisionInput, DecisionStatus, Finding, FindingCreate, FindingSeverity, FindingStatus, FindingStatusChange,
  ArchitecturePattern, RequirementUpdate, SaveDraftResult, TechLifecycle, TechLifecycleInput, TechOverview, TechReleases, TypeRegistry, ValidationIssue,
} from './architecture-types';
import type { IntakeCreate, IntakeDetail, IntakeRegistration, IntakeSummary, IntakeUpload } from './intake-types';

export class AaApiError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AaApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** 409 REVISION_CONFLICT — 다른 탭/기기가 먼저 저장함. 덮어쓰려면 currentRevision을 baseRevision으로 다시 저장 */
export class RevisionConflictError extends AaApiError {
  currentRevision: number;
  serverUpdatedAt: string | null;
  constructor(message: string, currentRevision: number, serverUpdatedAt: string | null) {
    super(409, 'REVISION_CONFLICT', message, { currentRevision, updatedAt: serverUpdatedAt });
    this.name = 'RevisionConflictError';
    this.currentRevision = currentRevision;
    this.serverUpdatedAt = serverUpdatedAt;
  }
}

export interface AaClientDeps {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  buildQuery: (params?: Record<string, unknown>) => string;   // lib/api.ts의 buildQuery (CLAUDE.md 규칙)
  fetchImpl?: typeof fetch;
}

export function createAaClient(deps: AaClientDeps) {
  const doFetch = deps.fetchImpl ?? fetch;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await deps.getToken();
    let res: Response;
    try {
      res = await doFetch(`${deps.baseUrl}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.headers || {}),
        },
      });
    } catch (e) {
      throw new AaApiError(0, 'NETWORK_ERROR', '서버에 연결할 수 없습니다.', { cause: String(e) });
    }

    if (res.status === 204) return undefined as T;
    const text = await res.text();
    let body: any = null;
    if (text) {
      try { body = JSON.parse(text); } catch { body = null; }
    }

    if (!res.ok) {
      const code: string = body?.code || (res.status === 401 ? 'UNAUTHORIZED' : 'HTTP_' + res.status);
      const message: string = body?.error || '요청에 실패했습니다.';
      if (res.status === 409 && code === 'REVISION_CONFLICT') {
        throw new RevisionConflictError(message, Number(body?.details?.currentRevision), body?.details?.updatedAt ?? null);
      }
      throw new AaApiError(res.status, code, message, body?.details);
    }
    return body as T;
  }

  const json = (method: string, payload?: unknown): RequestInit =>
    ({ method, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const p = (id: string) => `/api/aa/projects/${encodeURIComponent(id)}`;
  const intake = (id: string) => `/api/aa/intakes/${encodeURIComponent(id)}`;

  return {
    // ── 프로젝트 ──
    listProjects(params?: ListProjectsParams) {
      return request<{ data: AaProjectSummary[]; total: number }>(`/api/aa/projects${deps.buildQuery(params as Record<string, unknown>)}`);
    },
    async createProject(input: { name: string; description?: string; readmeMd?: string; template?: AaTemplateKey }) {
      return (await request<{ data: AaProject & { draftRevision: number } }>('/api/aa/projects', json('POST', input))).data;
    },
    async getProject(projectId: string) {
      return (await request<{ data: AaProjectDetail }>(p(projectId))).data;
    },
    async updateProject(projectId: string, patch: Partial<{ name: string; description: string | null; status: ProjectStatus; readmeMd: string; careerProjectId: string | null }>) {
      return (await request<{ data: AaProject & { career?: AaCareer | null } }>(p(projectId), json('PATCH', patch))).data;
    },
    async deleteProject(projectId: string, confirmName: string) {
      await request<void>(`${p(projectId)}${deps.buildQuery({ confirm: confirmName })}`, { method: 'DELETE' });
    },

    // ── 프로젝트 파일 — 400 INVALID_FILE(details: FileIssue[]) ──
    async getProjectFile(projectId: string) {
      return (await request<{ data: ProjectFileExport }>(`${p(projectId)}/file`)).data;
    },
    async previewProjectFile(file: unknown) {
      return (await request<{ data: ProjectFilePreview }>('/api/aa/projects/import/preview', json('POST', { file }))).data;
    },
    async importProjectFile(file: unknown, name: string) {
      return (await request<{ data: AaProject }>('/api/aa/projects/import', json('POST', { file, name }))).data;
    },

    // ── 내보내기 (Sprint 4: readme-md) — 422는 AaApiError(details: SensitiveScanDetails) ──
    async exportReadme(projectId: string, body: ReadmeExportRequest) {
      return (await request<{ data: ReadmeExportResult }>(`${p(projectId)}/export`, json('POST', body))).data;
    },

    // Ask AI 번들 · Mermaid (Sprint 5)
    async exportAskAi(projectId: string, body: AskAiExportRequest) {
      return (await request<{ data: AskAiExportResult }>(`${p(projectId)}/export`, json('POST', body))).data;
    },

    // ── 요구사항 자료 분석 (Intake) ──
    /** projectId가 없으면 아직 등록하지 않은 자료, 있으면 그 프로젝트로 등록한 자료 */
    async listIntakes(params?: { projectId?: string }) {
      return (await request<{ data: IntakeSummary[] }>(`/api/aa/intakes${deps.buildQuery({ ...params })}`)).data;
    },
    /** 파일이면 upload 주소로 이어서 올린다. 409 LIMIT_REACHED, 413, 422(details: IntakeScan) */
    createIntake(body: IntakeCreate) {
      return request<{ data: IntakeSummary; upload: IntakeUpload | null }>('/api/aa/intakes', json('POST', body));
    },
    async getIntake(id: string, params?: { include?: 'source' }) {
      return (await request<{ data: IntakeDetail }>(`${intake(id)}${deps.buildQuery({ ...params })}`)).data;
    },
    async getIntakeFile(id: string) {
      return (await request<{ data: { url: string; expiresIn: number } }>(`${intake(id)}/file`)).data.url;
    },
    async extractIntake(id: string) { await request(`${intake(id)}/extract`, json('POST')); },
    /** 경고가 있으면 422(details.scanId) → acknowledgedScan으로 다시 */
    async analyzeIntake(id: string, acknowledgedScan?: string | null) {
      await request(`${intake(id)}/analyze`, json('POST', { transferConfirmed: true, acknowledgedScan }));
    },
    async retryIntake(id: string) { await request(`${intake(id)}/retry`, json('POST')); },
    async registerIntake(id: string, body: IntakeRegistration) {
      return (await request<{ data: { projectId: string; created: boolean } }>(`${intake(id)}/register`, json('POST', body))).data;
    },
    async discardIntake(id: string) { await request(intake(id), json('DELETE')); },
    async deleteIntakeSource(id: string) { await request(`${intake(id)}/source`, json('DELETE')); },

    // ── 외부 AI 수동 리뷰 (Sprint 5) ──
    listReviews(projectId: string, params?: { limit?: number; offset?: number }) {
      return request<{ data: ReviewListItem[]; total: number }>(`${p(projectId)}/reviews${deps.buildQuery({ ...params })}`);
    },
    async getReview(projectId: string, reviewId: string) {
      return (await request<{ data: ReviewDetail }>(`${p(projectId)}/reviews/${encodeURIComponent(reviewId)}`)).data;
    },
    /** bundle이 없으면 basis로 기준을 고른다(생략 = 저장 시점 현재 Draft) — Sprint 6 REV-M3 */
    async createManualReview(projectId: string, body: { bundle: ReviewBundle | null; basis?: { source: 'draft' } | { source: 'version'; versionId: string }; answer: { tool: string; answerMd: string }; clientRequestId: string }) {
      return (await request<{ data: { id: string; answerId: string; existing: boolean } }>(`${p(projectId)}/reviews/manual`, json('POST', body))).data;
    },
    // ── Finding (Sprint 12) ──
    /** 400 UNKNOWN_COMPONENT·ANSWER_NOT_IN_REVIEW·EXCERPT_NOT_IN_ANSWER·SENSITIVE_DATA_DETECTED, 409 STALE_BASIS·NOT_MANUAL_REVIEW */
    async createFindings(projectId: string, reviewId: string, findings: FindingCreate[]) {
      return (await request<{ data: { id: string; code: string }[] }>(`${p(projectId)}/reviews/${encodeURIComponent(reviewId)}/findings`, json('POST', { findings }))).data;
    },
    listFindings(projectId: string, params?: { status?: FindingStatus[]; severity?: FindingSeverity[]; reviewId?: string; componentId?: string }) {
      const q = { ...params, status: params?.status?.join(','), severity: params?.severity?.join(',') };
      return request<{ data: Finding[]; total: number }>(`${p(projectId)}/findings${deps.buildQuery(q)}`);
    },
    /** 409 INVALID_TRANSITION·STATUS_CHANGED(details.status = 현재 상태) */
    async updateFindingStatus(projectId: string, findingId: string, body: FindingStatusChange) {
      return (await request<{ data: Finding }>(`${p(projectId)}/findings/${encodeURIComponent(findingId)}`, json('PATCH', body))).data;
    },
    async addReviewAnswer(projectId: string, reviewId: string, body: { tool: string; answerMd: string; followUpOf?: string | null; followUpQuestion?: string | null; clientRequestId: string }) {
      return (await request<{ data: { id: string; existing: boolean } }>(`${p(projectId)}/reviews/${encodeURIComponent(reviewId)}/answers`, json('POST', body))).data;
    },

    // ── 결정 기록 ──
    async listDecisions(projectId: string) {
      return (await request<{ data: Decision[] }>(`${p(projectId)}/decisions`)).data;
    },
    async createDecision(projectId: string, body: DecisionInput) {
      return (await request<{ data: Decision }>(`${p(projectId)}/decisions`, json('POST', body))).data;
    },
    /** 409 DECISION_CHANGED(다른 곳에서 먼저 고침)·DECISION_LOCKED(제안이 아님) */
    async updateDecision(projectId: string, decision: Pick<Decision, 'id' | 'updatedAt'>, body: Partial<DecisionInput>) {
      return (await request<{ data: Decision }>(`${p(projectId)}/decisions/${encodeURIComponent(decision.id)}`, json('PATCH', { ...body, updatedAt: decision.updatedAt }))).data;
    },
    async setDecisionStatus(projectId: string, decision: Pick<Decision, 'id' | 'status'>, status: DecisionStatus) {
      return (await request<{ data: Decision }>(`${p(projectId)}/decisions/${encodeURIComponent(decision.id)}/status`, json('POST', { status, fromStatus: decision.status }))).data;
    },
    /** 409 IN_USE(컴포넌트에 연결됨) */
    async deleteDecision(projectId: string, id: string) {
      await request<void>(`${p(projectId)}/decisions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    // ── 요구사항 ──
    listNotes(projectId: string, params?: NoteListParams) {
      return request<{ data: ArchitectureNote[]; total: number }>(
        `${p(projectId)}/notes${deps.buildQuery({ ...params })}`,
      );
    },
    async getNoteSummary(projectId: string) {
      return (await request<{ data: NoteSummary }>(`${p(projectId)}/notes/summary`)).data;
    },
    async createNote(projectId: string, note: NoteCreate) {
      return (await request<{ data: ArchitectureNote }>(`${p(projectId)}/notes`, json('POST', note))).data;
    },
    async updateNote(projectId: string, noteId: string, patch: NoteUpdate) {
      return (await request<{ data: ArchitectureNote }>(
        `${p(projectId)}/notes/${encodeURIComponent(noteId)}`, json('PATCH', patch),
      )).data;
    },
    async deleteNote(projectId: string, noteId: string) {
      await request<void>(`${p(projectId)}/notes/${encodeURIComponent(noteId)}`, json('DELETE'));
    },

    listRequirements(projectId: string, params?: ListRequirementsParams) {
      return request<{ data: Requirement[]; total: number }>(
        `${p(projectId)}/requirements${deps.buildQuery({ ...params })}`,
      );
    },
    /** 요구사항 하나 (후속 수정: Trace가 목록 200건 한도와 무관하게 연다). 없으면 404 */
    async getRequirement(projectId: string, id: string) {
      return (await request<{ data: Requirement }>(`${p(projectId)}/requirements/${encodeURIComponent(id)}`)).data;
    },
    async createRequirement(projectId: string, input: RequirementCreate) {
      return (await request<{ data: Requirement }>(`${p(projectId)}/requirements`, json('POST', input))).data;
    },
    async updateRequirement(projectId: string, id: string, patch: RequirementUpdate) {
      return (await request<{ data: Requirement }>(
        `${p(projectId)}/requirements/${encodeURIComponent(id)}`, json('PATCH', patch),
      )).data;
    },
    async deleteRequirement(projectId: string, id: string) {
      await request<void>(`${p(projectId)}/requirements/${encodeURIComponent(id)}`, json('DELETE'));
    },

    // ── Draft ──
    /** 응답의 최상위 warnings(V9·V11)를 data에 붙여 돌려준다 (Sprint 7: V11은 조회 때마다 다시 계산) */
    async getDraft(projectId: string): Promise<DraftResponse> {
      const res = await request<{ data: DraftResponse; warnings?: ValidationIssue[] }>(`${p(projectId)}/architecture`);
      return res.warnings?.length ? { ...res.data, warnings: res.warnings } : res.data;
    },
    /** 409이면 RevisionConflictError. force 같은 우회 옵션은 없다 (D-20). */
    async saveDraft(projectId: string, baseRevision: number, model: ArchitectureModel): Promise<SaveDraftResult> {
      const res = await request<{ data: { revision: number; updatedAt: string }; warnings: ValidationIssue[] }>(
        `${p(projectId)}/architecture/draft`, json('PUT', { baseRevision, model }),
      );
      return { ...res.data, warnings: res.warnings ?? [] };
    },

    // ── 버전 (Sprint 6) ──
    listVersions(projectId: string, params?: { limit?: number; offset?: number }) {
      return request<{ data: VersionListItem[]; total: number }>(`${p(projectId)}/architecture/versions${deps.buildQuery({ ...params })}`);
    },
    async getPublishPreview(projectId: string) {
      // Sprint 11 (C2): 최상위 warnings(V19 VM 복귀)를 data에 붙인다
      const res = await request<{ data: PublishPreview; warnings?: ValidationIssue[] }>(`${p(projectId)}/architecture/versions/preview`);
      return res.warnings?.length ? { ...res.data, warnings: res.warnings } : res.data;
    },
    async getVersion(projectId: string, versionId: string) {
      return (await request<{ data: VersionDetail }>(`${p(projectId)}/architecture/versions/${encodeURIComponent(versionId)}`)).data;
    },
    /** 409: REVISION_CONFLICT(RevisionConflictError)·VERSION_CHANGED·PREVIEW_STALE·NO_CHANGES·LABEL_TAKEN */
    async publishVersion(projectId: string, body: PublishRequest) {
      return (await request<{ data: { id: string; versionNo: number; label: string; diffSummary: DiffSummary; createdAt: string } }>(
        `${p(projectId)}/architecture/versions`, json('POST', body))).data;
    },
    async restoreVersion(projectId: string, versionId: string, baseRevision: number) {
      const res = await request<{ data: { revision: number; updatedAt: string }; warnings: ValidationIssue[] }>(
        `${p(projectId)}/architecture/versions/${encodeURIComponent(versionId)}/restore`, json('POST', { baseRevision }));
      return { ...res.data, warnings: res.warnings ?? [] };
    },

    /** from: 버전 id, to: 버전 id 또는 'draft'. 모델은 담지 않는다 */
    async compareVersions(projectId: string, params: { from: string; to: string; includeLayout?: boolean }) {
      return (await request<{ data: CompareResult }>(`${p(projectId)}/architecture/compare${deps.buildQuery({ from: params.from, to: params.to, includeLayout: params.includeLayout ? 'true' : undefined })}`)).data;
    },

    // ── 기술 현황 ──
    async getTechOverview() {
      return (await request<{ data: TechOverview }>('/api/aa/tech')).data;
    },
    /** 424 SOURCE_UNAVAILABLE(endoflife.date가 답하지 않음) */
    async getTechReleases(source: string) {
      return (await request<{ data: TechReleases }>(`/api/aa/tech/releases/${encodeURIComponent(source)}`)).data;
    },
    /** 409 LIFECYCLE_CHANGED(다른 곳에서 먼저 고침) */
    async saveTechLifecycle(body: TechLifecycleInput) {
      return (await request<{ data: TechLifecycle }>('/api/aa/tech/lifecycles', json('PUT', body))).data;
    },
    async deleteTechLifecycle(id: string) {
      await request<void>(`/api/aa/tech/lifecycles/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    // ── AI 내부 구성 제안 ──
    async previewDetailAssist(projectId: string, componentId: string) {
      return (await request<{ data: DetailAssistPreview }>(`${p(projectId)}/assist/detail/preview`, json('POST', { componentId }))).data;
    },
    /** 409 STALE_BASIS(설계가 바뀜), 422 SENSITIVE_DATA_DETECTED, 424 AI_UNAVAILABLE */
    async suggestDetail(projectId: string, body: { componentId: string; ask: string; revision: number; acknowledgedScan: string | null }, signal?: AbortSignal) {
      return (await request<{ data: DetailSuggestion }>(`${p(projectId)}/assist/detail`, { ...json('POST', body), signal })).data;
    },

    // ── 메타 ──
    async listPatterns() {
      return (await request<{ data: ArchitecturePattern[] }>('/api/aa/meta/patterns')).data;
    },
    async getTypeRegistry() {
      return (await request<{ data: TypeRegistry }>('/api/aa/meta/types')).data;
    },
  };
}

export type AaTemplateKey = 'empty' | 'web-api' | 'sample-reports' | 'sample-migration';

export type NoteTargetType = 'project' | 'stage' | 'view' | 'component' | 'relation' | 'flow' | 'requirement' | 'finding' | 'validation' | 'version';
export type NoteStage = 'requirements' | 'design' | 'review' | 'validation' | 'retro';
export type NoteKind = 'memo' | 'question' | 'todo' | 'decision' | 'ai_answer';
export type NoteStatus = 'open' | 'done';

export type NoteUpdate = {
  targetType?: NoteTargetType;
  targetRef?: string | null;
  targetVersionId?: string | null;
  title?: string | null;
  bodyMd?: string;
  source?: string | null;
  status?: NoteStatus;
  pinned?: boolean;
};
export type NoteCreate = NoteUpdate & { targetType: NoteTargetType; kind?: NoteKind };
export type ArchitectureNote = Required<Omit<NoteUpdate, 'status'>> & {
  id: string;
  kind: NoteKind;
  status: NoteStatus | null;
  targetLabel: string | null;
  targetMissing: boolean;
  createdAt: string;
  updatedAt: string;
};
export type NoteCounts = { total: number; openQuestions: number; openTodos: number };
export type NoteSummary = {
  byTarget: (NoteCounts & { targetType: NoteTargetType; targetRef: string | null })[];
  byStage: Record<NoteStage, NoteCounts>;
  project: NoteCounts;
};
type NoteListParams = {
  targetType?: NoteTargetType;
  targetRef?: string;
  targetVersionId?: string;
  kind?: NoteKind;
  status?: NoteStatus;
  q?: string;
  limit?: number;
  offset?: number;
};

export type AaClient = ReturnType<typeof createAaClient>;

/** 저장 전 모델 크기 (바이트). 900KB를 넘으면 Toolbar 경고 (02 §4.1.1) */
export function modelByteSize(model: ArchitectureModel): number {
  return new TextEncoder().encode(JSON.stringify(model)).length;
}
