import type { ChatModelKey } from './chat-models';
import type { QuickEntryResult } from './my-ai/quick-entry';
import type { AiUsage } from './ai-usage';
import type { HomeServices } from './portal';
import type { MyHome } from './my-ai/home';
import type { Career, CareerProfile, Skill } from './my-ai/career';
import type { Section, Suggestion } from './my-ai/career-log';
import type { CareerDoc, DocIntro, DocJob, DocKind, DocListItem, DocSettings } from './my-ai/career-docs';
import type { CareerGap } from './my-ai/career-gap';
import type { ReportFacts } from './my-ai/career-report';
import type { SkillSuggestion } from './my-ai/career-skills';
import type { Brand, BrandInput, StudioData, Topic, TopicInput, TopicPatch } from './my-ai/studio';
import type { Mark, RecruitCriteria, RecruitData, RecruitStatus } from './my-ai/recruit';
import type { AptCandidate, AptDetail, AptDistrict, AptWatchFields, AptWatchItem } from './my-ai/apartments';
import type { CbCase, CbEvent, CbImprovement, CbRetro, CbSummary, CbVersion, CodeLists } from './casebook/format';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

// 토큰 가져오기 (Supabase 세션에서)
export async function getToken(): Promise<string | null> {
  const { createClient } = await import('./supabase');
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token || null;
}

// undefined 값 제거한 쿼리스트링 생성
export function buildQuery(params?: Record<string, any>): string {
  if (!params) return '';
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const q = new URLSearchParams(clean as any).toString();
  return q ? '?' + q : '';
}

// 기본 fetch 래퍼
async function apiFetch(path: string, options: RequestInit = {}) {
  const token = await getToken();

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: '요청 실패' }));
    throw Object.assign(new Error(err.error || '요청 실패'), { code: err.code as string | undefined, status: res.status });
  }

  return res.json();
}

/** 지금 세션에 남은 로그인 단계. 'done'이면 비밀번호와 메일 인증번호를 모두 확인했다 */
export async function getLoginStep(): Promise<'done' | 'email-code' | 'password'> {
  try {
    await apiFetch('/api/auth/me');
    return 'done';
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === 'EMAIL_CODE_REQUIRED') return 'email-code';
    if (code === 'PASSWORD_LOGIN_REQUIRED') return 'password';
    throw err;
  }
}

// 로그인한 계정의 메일로 인증번호 보내기 / 확인
export async function sendEmailCode() {
  return apiFetch('/api/auth/email-code', { method: 'POST' });
}
export async function verifyEmailCode(code: string) {
  return apiFetch('/api/auth/email-code/verify', { method: 'POST', body: JSON.stringify({ code }) });
}

// 채팅 메시지 전송
export async function sendMessage(params: {
  conversation_id?: string;
  project_id?: string;
  message: string;
  model?: ChatModelKey;
}) {
  return apiFetch('/api/chat', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

// 대화 목록 가져오기
export async function getConversations(projectId?: string) {
  const query = projectId ? `?project_id=${projectId}` : '';
  return apiFetch(`/api/conversations${query}`);
}

// 대화 본문 검색 → { data: [{ conversation_id, snippet }] }
export async function searchConversationBodies(q: string): Promise<{ data: { conversation_id: string; snippet: string }[] }> {
  return apiFetch(`/api/conversations/search${buildQuery({ q })}`);
}

// 대화 메시지 가져오기
export async function getMessages(conversationId: string) {
  return apiFetch(`/api/conversations/${conversationId}/messages`);
}

// 대화 삭제
export async function deleteConversation(id: string) {
  return apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
}

// 프로젝트 목록
export async function getProjects() {
  return apiFetch('/api/conversations/projects/list');
}

// 프로젝트 생성
export async function createProject(params: {
  name: string;
  description?: string;
  system_prompt?: string;
}) {
  return apiFetch('/api/conversations/projects', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

// 토큰 통계
export async function getTokenStats() {
  return apiFetch('/api/conversations/stats');
}

// 태스크 목록
export async function getTasks(projectId: string) {
  return apiFetch(`/api/tasks?project_id=${projectId}`);
}

// 태스크 생성
export async function createTask(params: {
  project_id: string;
  title: string;
  description?: string;
  status?: 'todo' | 'in_progress' | 'done';
  priority?: number;
}) {
  return apiFetch('/api/tasks', { method: 'POST', body: JSON.stringify(params) });
}

// 태스크 수정 (상태/우선순위 변경)
export async function updateTask(id: string, params: {
  title?: string;
  status?: 'todo' | 'in_progress' | 'done';
  priority?: number;
}) {
  return apiFetch(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

// 태스크 삭제
export async function deleteTask(id: string) {
  return apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
}

// =============================================
// Content Ops — Types
// =============================================

export type ContentStatus = 'idea' | 'planned' | 'designed' | 'ready_dev' | 'in_dev' | 'deployed' | 'archived';
export type ContentType = 'calculator' | 'report';
export type DocType = 'plan' | 'design' | 'dev_request';
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped';
export type AIModel = 'claude' | 'gpt' | 'gemini' | 'codex';
export type ContentIdea = {
  id: string;
  model: AIModel;
  result_summary: string | null;
  suggested_titles: string[] | null;
  suggested_outline: string[] | null;
  seo_keywords: string[] | null;
  strengths: string | null;
  weaknesses: string | null;
  score: number | null;
  is_selected: boolean;
  created_at: string;
};

// =============================================
// Contents
// =============================================

export async function getContents(params?: {
  status?: ContentStatus;
  content_type?: ContentType;
  category?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  return apiFetch(`/api/contents${buildQuery(params)}`);
}

/** 통합 홈: 오늘 확인할 것과 서비스별 개수 */
export async function getHome(): Promise<{ data: { services: HomeServices } }> {
  return apiFetch('/api/home');
}

/** 나만의 AI 홈: 확인할 일과 숫자 */
export async function getMyHome(): Promise<{ data: MyHome }> {
  return apiFetch('/api/my-ai/home');
}

export async function getContentStats() {
  return apiFetch('/api/contents/stats');
}

export async function getContent(id: string) {
  return apiFetch(`/api/contents/${id}`);
}

export async function checkSimilarity(params: {
  title: string;
  seo_keyword?: string;
  content_type?: string;
}): Promise<{
  score: number;
  level: 'ok' | 'warn' | 'block';
  reason: string;
  similar_item: { id: string; title: string; content_type: string; status: string } | null;
}> {
  return apiFetch('/api/contents/check-similarity', { method: 'POST', body: JSON.stringify(params) });
}

export async function autoGenerateIdeas(): Promise<{
  today_category: string;
  items: Array<{
    item: { id: string; title: string; content_type: string; category: string };
    idea: { result_summary: string; suggested_titles: string[]; seo_keywords: string[]; score: number } | null;
    scores: { search: number; revenue: number; internal_link: number; difficulty: number; total: number };
    affiliate_hint: string;
    series_expansion: string;
  }>;
}> {
  return apiFetch('/api/contents/auto-generate', { method: 'POST' });
}

export async function createContent(params: {
  title: string;
  content_type: ContentType;
  category: string;
  seo_keyword?: string;
  priority?: number;
  raw_idea?: string;
  target_repo?: string;
  target_path?: string;
  notes?: string;
}) {
  return apiFetch('/api/contents', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateContent(id: string, params: Partial<{
  title: string;
  content_type: ContentType;
  category: string;
  seo_keyword: string;
  priority: number;
  raw_idea: string;
  target_repo: string;
  target_path: string;
  notes: string;
}>) {
  return apiFetch(`/api/contents/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function transitionContent(id: string, status: ContentStatus) {
  return apiFetch(`/api/contents/${id}/transition`, { method: 'POST', body: JSON.stringify({ status }) });
}

export async function deleteContent(id: string) {
  return apiFetch(`/api/contents/${id}`, { method: 'DELETE' });
}

// =============================================
// Documents
// =============================================

export async function getDocuments(params?: {
  content_item_id?: string;
  doc_type?: DocType;
  status?: string;
  limit?: number;
  offset?: number;
}) {
  return apiFetch(`/api/documents${buildQuery(params)}`);
}

export async function getDocument(id: string) {
  return apiFetch(`/api/documents/${id}`);
}

export async function createDocument(params: {
  content_item_id: string;
  doc_type: DocType;
  version?: string;
  file_path?: string;
  content?: string;
  generated_by?: string;
}) {
  return apiFetch('/api/documents', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateDocument(id: string, params: Partial<{
  version: string;
  file_path: string;
  content: string;
  status: 'draft' | 'reviewed' | 'approved';
}>) {
  return apiFetch(`/api/documents/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function approveDocument(id: string) {
  return apiFetch(`/api/documents/${id}/approve`, { method: 'POST' });
}

export async function deleteDocument(id: string) {
  return apiFetch(`/api/documents/${id}`, { method: 'DELETE' });
}

// =============================================
// Generate (AI 생성)
// =============================================

export async function generateIdeas(content_item_id: string) {
  return apiFetch('/api/generate/ideas', { method: 'POST', body: JSON.stringify({ content_item_id }) });
}

export async function getContentIdeas(content_item_id: string) {
  return apiFetch(`/api/ideas${buildQuery({ content_item_id })}`);
}

export async function selectContentIdea(id: string) {
  return apiFetch(`/api/ideas/${id}/select`, { method: 'POST' });
}

export async function generatePlan(params: {
  content_item_id: string;
  template_content?: string;
}) {
  return apiFetch('/api/generate/plan', { method: 'POST', body: JSON.stringify(params) });
}

export async function generateDesign(params: {
  content_item_id: string;
  plan_doc_id?: string;
  template_content?: string;
}) {
  return apiFetch('/api/generate/design', { method: 'POST', body: JSON.stringify(params) });
}

export async function generateDevRequest(params: {
  content_item_id: string;
  design_doc_id?: string;
  target_model?: AIModel;
  prompt_style?: 'implement' | 'modify' | 'refactor';
}) {
  return apiFetch('/api/generate/dev-request', { method: 'POST', body: JSON.stringify(params) });
}

// =============================================
// Jobs
// =============================================

export async function getJobs(params?: {
  status?: JobStatus;
  content_item_id?: string;
  limit?: number;
  offset?: number;
}) {
  return apiFetch(`/api/jobs${buildQuery(params)}`);
}

/** 상태별 전체 개수 (목록 필터·limit과 무관) */
export async function getJobStats(): Promise<Record<JobStatus, number>> {
  return apiFetch('/api/jobs/stats');
}

export async function getJob(id: string) {
  return apiFetch(`/api/jobs/${id}`);
}

export async function retryJob(id: string) {
  return apiFetch(`/api/jobs/${id}/retry`, { method: 'POST' });
}

export async function skipJob(id: string) {
  return apiFetch(`/api/jobs/${id}/skip`, { method: 'POST' });
}

// =============================================
// Git
// =============================================

export async function getGitChanges(content_item_id: string) {
  return apiFetch(`/api/git?content_item_id=${content_item_id}`);
}

export async function createGitChange(params: {
  content_item_id: string;
  branch_name?: string;
  commit_sha?: string;
  pr_url?: string;
  merge_status?: 'open' | 'merged' | 'closed';
  notes?: string;
}) {
  return apiFetch('/api/git', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateGitChange(id: string, params: Partial<{
  branch_name: string;
  commit_sha: string;
  pr_url: string;
  merge_status: 'open' | 'merged' | 'closed';
  notes: string;
}>) {
  return apiFetch(`/api/git/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

// =============================================
// Deployments
// =============================================

export async function getDeployments(params?: {
  content_item_id?: string;
  status?: string;
  limit?: number;
  offset?: number;
}) {
  return apiFetch(`/api/deployments${buildQuery(params)}`);
}

export async function createDeployment(params: {
  content_item_id: string;
  platform: 'cloudflare' | 'vercel' | 'railway' | 'other';
  environment?: 'prod' | 'staging' | 'dev';
  status?: string;
  deploy_url?: string;
  deployed_at?: string;
  notes?: string;
}) {
  return apiFetch('/api/deployments', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateDeployment(id: string, params: Partial<{
  platform: string;
  environment: string;
  status: string;
  deploy_url: string;
  deployed_at: string;
  notes: string;
}>) {
  return apiFetch(`/api/deployments/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function markDeploymentSuccess(id: string, deploy_url?: string) {
  return apiFetch(`/api/deployments/${id}/mark-success`, { method: 'POST', body: JSON.stringify({ deploy_url }) });
}

// =============================================
// Activity
// =============================================

export async function getActivity(params?: {
  content_item_id?: string;
  limit?: number;
  offset?: number;
}) {
  return apiFetch(`/api/activity${buildQuery(params)}`);
}

// =============================================
// Prompt Library
// =============================================

export async function getPrompts(params?: {
  usage_type?: string;
  target_model?: AIModel;
  category?: string;
}) {
  return apiFetch(`/api/prompts${buildQuery(params)}`);
}

export async function createPrompt(params: {
  title: string;
  target_model: AIModel;
  usage_type: string;
  category?: string;
  content: string;
}) {
  return apiFetch('/api/prompts', { method: 'POST', body: JSON.stringify(params) });
}

export async function updatePrompt(id: string, params: Partial<{
  title: string;
  content: string;
  last_used_at: string;
}>) {
  return apiFetch(`/api/prompts/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function deletePrompt(id: string) {
  return apiFetch(`/api/prompts/${id}`, { method: 'DELETE' });
}

// =============================================
// Templates
// =============================================

export async function getTemplates(params?: {
  doc_type?: DocType;
  content_type?: ContentType;
}) {
  return apiFetch(`/api/templates${buildQuery(params)}`);
}

export async function createTemplate(params: {
  name: string;
  doc_type: DocType;
  content_type?: ContentType;
  content: string;
  is_default?: boolean;
}) {
  return apiFetch('/api/templates', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateTemplate(id: string, params: Partial<{
  name: string;
  content_type: ContentType;
  content: string;
  is_default: boolean;
}>) {
  return apiFetch(`/api/templates/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function deleteTemplate(id: string) {
  return apiFetch(`/api/templates/${id}`, { method: 'DELETE' });
}

// =============================================
// 나만의 AI — Types
// =============================================

export type AssetType =
  | 'real_estate'   // 부동산
  | 'stock'         // 주식·ETF
  | 'cash'          // 현금·예금·적금
  | 'pension'       // 퇴직금·연금
  | 'gold'          // 금·귀금속
  | 'crypto'        // 암호화폐
  | 'loan_mortgage' // 담보대출
  | 'loan_credit'   // 신용대출
  | 'loan_minus'    // 마이너스통장
  | 'debt'          // 기타부채 (레거시)
  | 'other';        // 기타
export type ModuleKey = 'assets' | 'budget' | 'realestate' | 'portfolio' | 'parenting' | 'health' | 'career' | 'learning' | 'news' | 'recruit' | 'content';

export interface UserAsset {
  id: string;
  asset_type: AssetType;
  name: string;
  amount: number;
  metadata: Record<string, any>;
  recorded_at: string;
  created_at: string;
}

export interface BudgetRecord {
  id: string;
  record_type: 'income' | 'expense';
  category: string | null;
  amount: number;
  memo: string | null;
  recorded_at: string;
  created_at: string;
}

export interface RealestateItem {
  id: string;
  name: string;
  address: string | null;
  area_sqm: number | null;
  interest: 'buy' | 'rent' | null;
  price: number | null;
  note: string | null;
  created_at: string;
}

export interface UserKeyword {
  id: string;
  keyword: string;
  category: string | null;
  priority: number;
  created_at: string;
}

export interface AiReport {
  id: string;
  module_key: string;
  report_type: 'daily' | 'weekly' | 'monthly';
  title: string;
  content?: string;
  period?: string | null; // 가계부와 커리어 리포트가 다루는 달 (YYYY-MM)
  metadata?: { facts?: ReportFacts } | null; // 한 건을 읽을 때만 온다. facts는 달마다 만드는 커리어 리포트에만 있다
  // 무엇을 바탕으로 만들었는지. 이 값을 기록하기 전에 만든 리포트는 null
  basis?: {
    key: string; from: string; to: string; provisional: boolean; notes: string[]; version: number;
    sources: { url: string; title: string; page_age: string | null }[];
  } | null;
  generated_at: string;
}

// =============================================
// 나만의 AI — Modules
// =============================================

export async function getMyAiModules() {
  return apiFetch('/api/my-ai/modules');
}

export async function updateMyAiModule(key: ModuleKey, params: { is_active?: boolean; config?: Record<string, any>; schedule?: Record<string, any> }) {
  return apiFetch(`/api/my-ai/modules/${key}`, { method: 'PUT', body: JSON.stringify(params) });
}

// =============================================
// 나만의 AI — Assets
// =============================================

export async function getAssets(params?: { asset_type?: AssetType; recorded_at?: string }) {
  return apiFetch(`/api/my-ai/assets${buildQuery(params)}`);
}

export async function createAsset(params: { asset_type: AssetType; name: string; amount: number; metadata?: Record<string, any>; recorded_at?: string }) {
  return apiFetch('/api/my-ai/assets', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateAsset(id: string, params: Partial<{ asset_type: AssetType; name: string; amount: number; metadata: Record<string, any>; recorded_at: string }>) {
  return apiFetch(`/api/my-ai/assets/${id}`, { method: 'PUT', body: JSON.stringify(params) });
}

export async function deleteAsset(id: string) {
  return apiFetch(`/api/my-ai/assets/${id}`, { method: 'DELETE' });
}

// =============================================
// 나만의 AI — Asset Snapshots
// =============================================

export type SnapshotPayload = {
  snapshot_date: string;
  stock?: number; real_estate?: number; cash?: number; pension?: number;
  gold?: number; crypto?: number; other?: number;
  loan_mortgage?: number; loan_credit?: number; loan_minus?: number;
  note?: string; detail?: Record<string, any>;
};

export async function getSnapshots(params?: { from?: string; to?: string; limit?: number }) {
  return apiFetch(`/api/my-ai/snapshots${buildQuery(params)}`);
}

export async function getSnapshotStats() {
  return apiFetch('/api/my-ai/snapshots/stats');
}

export async function createSnapshot(params: SnapshotPayload) {
  return apiFetch('/api/my-ai/snapshots', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateSnapshot(id: string, params: Partial<SnapshotPayload>) {
  return apiFetch(`/api/my-ai/snapshots/${id}`, { method: 'PUT', body: JSON.stringify(params) });
}

export async function deleteSnapshot(id: string) {
  return apiFetch(`/api/my-ai/snapshots/${id}`, { method: 'DELETE' });
}

// =============================================
// 나만의 AI — Asset Goals
// =============================================

export type GoalType = 'annual' | 'longterm';

export type GoalPayload = {
  goal_type: GoalType; name: string; target_amount: number; target_year: number; sort_order?: number; description?: string;
};

export async function getGoals(params?: { goal_type?: GoalType }) {
  return apiFetch(`/api/my-ai/goals${buildQuery(params)}`);
}

export async function createGoal(params: GoalPayload) {
  return apiFetch('/api/my-ai/goals', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateGoal(id: string, params: Partial<GoalPayload & { is_achieved: boolean; achieved_at: string }>) {
  return apiFetch(`/api/my-ai/goals/${id}`, { method: 'PUT', body: JSON.stringify(params) });
}

export async function deleteGoal(id: string) {
  return apiFetch(`/api/my-ai/goals/${id}`, { method: 'DELETE' });
}

export async function getMilestones() {
  return apiFetch('/api/my-ai/goals/milestones');
}

// =============================================
// 나만의 AI — Budget
// =============================================

export interface BudgetFixedItem {
  id: string;
  record_type: 'income' | 'expense';
  category: string;
  subcategory: string | null;
  person: string | null;
  amount: number;
  memo: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export interface MonthSummary {
  month: number;
  income: number;
  expense: number;
  balance: number;
}

export interface BudgetCompare {
  prev:     { income: number; expense: number; balance: number };
  lastYear: { income: number; expense: number; balance: number };
}

export async function getBudget(params?: { year?: number; month?: number; record_type?: string }) {
  return apiFetch(`/api/my-ai/budget${buildQuery(params)}`);
}

export interface SavingsGoal {
  year: number;
  annual_amount: number;
  month_amounts: Record<string, number>;
  targets: number[];
}

/** 한 해의 누적 저축과 목표 대비 실적. 목표가 없으면 목표 쪽 값은 null */
export interface SavingsProgress {
  through: number;
  provisional: boolean;
  saved: number;
  savings_rate: number | null;
  forecast: number | null;
  annual_amount: number | null;
  targets: number[] | null;
  planned: number | null;
  gap: number | null;
  achieved_rate: number | null;
  needed_per_month: number | null;
}

export interface CategoryBudgetStatus { category: string; spent: number; budget: number | null; source: 'set' | 'fixed' | null }
export interface BudgetInsight { kind: 'change' | 'over' | 'missing' | 'spike'; tone: 'good' | 'bad' | 'same' | 'check'; text: string }

export interface BudgetOverview {
  target: number | null;
  provisional: boolean;
  composition: { income: number; expense: number; fixed: number; variable: number; saving: number };
  categories: CategoryBudgetStatus[];
  insights: BudgetInsight[];
  trend: { month: string; income: number; expense: number; balance: number }[];
}

export async function getBudgetOverview(year: number, month: number): Promise<{ data: BudgetOverview }> {
  return apiFetch(`/api/my-ai/budget/overview${buildQuery({ year, month })}`);
}

export async function getSavingsGoal(year: number): Promise<{ data: SavingsGoal | null }> {
  return apiFetch(`/api/my-ai/budget/goal${buildQuery({ year })}`);
}

export async function saveSavingsGoal(params: { year: number; annual_amount: number; month_amounts: Record<string, number> }): Promise<{ data: SavingsGoal }> {
  return apiFetch('/api/my-ai/budget/goal', { method: 'PUT', body: JSON.stringify(params) });
}

export async function deleteSavingsGoal(year: number) {
  return apiFetch(`/api/my-ai/budget/goal/${year}`, { method: 'DELETE' });
}

/** amount가 null이면 그 카테고리의 예산을 지운다 */
export async function saveCategoryBudgets(items: { category: string; amount: number | null }[]): Promise<{ data: { category: string; amount: number }[] }> {
  return apiFetch('/api/my-ai/budget/category-budgets', { method: 'PUT', body: JSON.stringify({ items }) });
}

export async function getBudgetYearly(year: number): Promise<{ year: number; months: MonthSummary[]; total: { income: number; expense: number; balance: number }; progress: SavingsProgress }> {
  return apiFetch(`/api/my-ai/budget/yearly${buildQuery({ year })}`);
}

export async function getBudgetCompare(year: number, month: number): Promise<BudgetCompare> {
  return apiFetch(`/api/my-ai/budget/compare${buildQuery({ year, month })}`);
}

export async function getBudgetFixed(): Promise<{ data: BudgetFixedItem[] }> {
  return apiFetch('/api/my-ai/budget/fixed');
}

export async function createBudgetFixed(params: {
  category: string; subcategory?: string; person?: string;
  amount: number; memo: string; record_type?: 'income' | 'expense'; sort_order?: number;
}): Promise<{ data: BudgetFixedItem }> {
  return apiFetch('/api/my-ai/budget/fixed', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateBudgetFixed(id: string, params: Partial<{
  category: string; subcategory: string | null; person: string | null;
  amount: number; memo: string; record_type: 'income' | 'expense';
  sort_order: number; is_active: boolean;
}>): Promise<{ data: BudgetFixedItem }> {
  return apiFetch(`/api/my-ai/budget/fixed/${id}`, { method: 'PUT', body: JSON.stringify(params) });
}

export async function deleteBudgetFixed(id: string) {
  return apiFetch(`/api/my-ai/budget/fixed/${id}`, { method: 'DELETE' });
}

export async function applyBudgetFixed(year: number, month: number): Promise<{ applied: number; message?: string }> {
  return apiFetch('/api/my-ai/budget/fixed/apply', { method: 'POST', body: JSON.stringify({ year, month }) });
}

export async function createBudgetRecord(params: { record_type: 'income' | 'expense'; category?: string; amount: number; memo?: string; recorded_at?: string }) {
  return apiFetch('/api/my-ai/budget', { method: 'POST', body: JSON.stringify(params) });
}

export async function deleteBudgetRecord(id: string) {
  return apiFetch(`/api/my-ai/budget/${id}`, { method: 'DELETE' });
}

// =============================================
// 나만의 AI — Realestate
// =============================================

export async function getRealestate() {
  return apiFetch('/api/my-ai/realestate');
}

export async function createRealestateItem(params: { name: string; address?: string | null; area_sqm?: number | null; interest?: 'buy' | 'rent'; price?: number | null; note?: string | null }) {
  return apiFetch('/api/my-ai/realestate', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateRealestateItem(id: string, params: Partial<{ name: string; address: string | null; area_sqm: number | null; interest: 'buy' | 'rent'; price: number | null; note: string | null }>) {
  return apiFetch(`/api/my-ai/realestate/${id}`, { method: 'PUT', body: JSON.stringify(params) });
}

export async function deleteRealestateItem(id: string) {
  return apiFetch(`/api/my-ai/realestate/${id}`, { method: 'DELETE' });
}

// =============================================
// 나만의 AI — 관심 단지 (아파트 실거래)
// =============================================

export async function getApartments(): Promise<{ data: { enabled: boolean; watches: AptWatchItem[] } }> {
  return apiFetch('/api/my-ai/apartments');
}

export async function getApartment(id: string): Promise<{ data: AptDetail }> {
  return apiFetch(`/api/my-ai/apartments/${encodeURIComponent(id)}`);
}

export async function getAptDistricts(): Promise<{ data: AptDistrict[] }> {
  return apiFetch('/api/my-ai/apartments/districts');
}

export async function searchAptComplexes(lawdCd: string): Promise<{ data: AptCandidate[] }> {
  return apiFetch(`/api/my-ai/apartments/complexes${buildQuery({ lawd_cd: lawdCd })}`);
}

export async function createApartment(params: AptWatchFields & { lawd_cd: string; umd: string; jibun: string; key: string; area_group: number }) {
  return apiFetch('/api/my-ai/apartments', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateApartment(id: string, params: Partial<AptWatchFields>) {
  return apiFetch(`/api/my-ai/apartments/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function deleteApartment(id: string) {
  return apiFetch(`/api/my-ai/apartments/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function collectApartments() {
  return apiFetch('/api/my-ai/apartments/collect', { method: 'POST' });
}

// =============================================
// 나만의 AI — Keywords
// =============================================

export async function getKeywords() {
  return apiFetch('/api/my-ai/keywords');
}

export async function createKeyword(params: { keyword: string; category?: string; priority?: number }) {
  return apiFetch('/api/my-ai/keywords', { method: 'POST', body: JSON.stringify(params) });
}

export async function deleteKeyword(id: string) {
  return apiFetch(`/api/my-ai/keywords/${id}`, { method: 'DELETE' });
}

// =============================================
// 나만의 AI — Reports
// =============================================

export async function getMyAiReports(params?: { module_key?: string; report_type?: string; limit?: number; offset?: number }) {
  return apiFetch(`/api/my-ai/reports${buildQuery(params)}`);
}

export async function getMyAiReport(id: string) {
  return apiFetch(`/api/my-ai/reports/${id}`);
}

export async function generateMyAiReport(module_key: ModuleKey, opts?: { year?: number; month?: number }): Promise<{ data: AiReport }> {
  return apiFetch('/api/my-ai/reports/generate', { method: 'POST', body: JSON.stringify({ module_key, ...opts }) });
}

// =============================================
// 나만의 AI — Parenting
// =============================================

export interface ParentingRecord {
  id: string;
  child_name: string | null;
  birth_date: string | null;
  record_type: 'growth' | 'milestone' | 'health' | 'daily';
  data: Record<string, any>;
  recorded_at: string;
  created_at: string;
}

export async function getParentingRecords(params?: { child_name?: string; record_type?: string }) {
  return apiFetch(`/api/my-ai/parenting${buildQuery(params)}`);
}

export async function createParentingRecord(params: {
  child_name?: string;
  birth_date?: string;
  record_type: 'growth' | 'milestone' | 'health' | 'daily';
  data?: Record<string, any>;
  recorded_at?: string;
}) {
  return apiFetch('/api/my-ai/parenting', { method: 'POST', body: JSON.stringify(params) });
}

export async function deleteParentingRecord(id: string) {
  return apiFetch(`/api/my-ai/parenting/${id}`, { method: 'DELETE' });
}

// =============================================
// 나만의 AI — Generic Module Records (portfolio/health/career/learning)
// =============================================

export interface ModuleRecord {
  id: string;
  module_key: string;
  record_type: string | null;
  data: Record<string, any>;
  recorded_at: string;
  created_at: string;
}

export async function getModuleRecords(module_key: string, params?: { record_type?: string; limit?: number }) {
  return apiFetch(`/api/my-ai/records${buildQuery({ module_key, ...params })}`);
}

export async function createModuleRecord(params: { module_key: string; record_type?: string; data: Record<string, any>; recorded_at?: string }) {
  return apiFetch('/api/my-ai/records', { method: 'POST', body: JSON.stringify(params) });
}

export async function deleteModuleRecord(id: string) {
  return apiFetch(`/api/my-ai/records/${id}`, { method: 'DELETE' });
}

// 커리어 이력
export type CareerSection = 'employments' | 'projects' | 'credentials' | 'goals';
export async function getCareer(): Promise<{ data: Career }> {
  return apiFetch('/api/my-ai/career');
}
export async function saveCareerProfile(params: Partial<CareerProfile>) {
  return apiFetch('/api/my-ai/career/profile', { method: 'PUT', body: JSON.stringify(params) });
}
/** id가 없으면 새로 만든다 */
export async function saveCareerItem(section: CareerSection, id: string | null, params: object) {
  return apiFetch(`/api/my-ai/career/${section}${id ? `/${encodeURIComponent(id)}` : ''}`, { method: id ? 'PATCH' : 'POST', body: JSON.stringify(params) });
}
export async function deleteCareerItem(section: CareerSection, id: string) {
  return apiFetch(`/api/my-ai/career/${section}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
/** 모아 둔 채용 공고의 요구와 내 역량·이력 비교 */
export async function getCareerGap(scope?: string): Promise<{ data: CareerGap }> {
  return apiFetch(`/api/my-ai/career/gap${buildQuery({ scope })}`);
}
export async function saveCareerSkill(area: string, params: object): Promise<{ data: Skill }> {
  return apiFetch(`/api/my-ai/career/skills/${encodeURIComponent(area)}`, { method: 'PUT', body: JSON.stringify(params) });
}
/** 이력과 기록을 보고 역량 수준을 추천한다. 저장하지 않는다 */
export async function suggestCareerSkills(): Promise<{ data: SkillSuggestion[] }> {
  return apiFetch('/api/my-ai/career/skills/suggest', { method: 'POST' });
}
/** 적은 글을 AI로 정리한다. 저장하지 않는다 */
export async function draftCareerLog(text: string, recorded_at: string): Promise<{ data: Suggestion }> {
  return apiFetch('/api/my-ai/career/logs/draft', { method: 'POST', body: JSON.stringify({ text, recorded_at }) });
}
export async function saveCareerLog(id: string | null, params: object): Promise<{ data: ModuleRecord }> {
  return apiFetch(`/api/my-ai/career/logs${id ? `/${encodeURIComponent(id)}` : ''}`, { method: id ? 'PATCH' : 'POST', body: JSON.stringify(params) });
}
/** 확인한 문장이나 기록에 적은 의사결정(index)을 프로젝트에 더한다 */
export async function applyCareerLog(id: string, params: { project_id: string; section: Section; text?: string; index?: number }): Promise<{ data: ModuleRecord }> {
  return apiFetch(`/api/my-ai/career/logs/${encodeURIComponent(id)}/apply`, { method: 'POST', body: JSON.stringify(params) });
}
// 커리어 문서
const DOCS = '/api/my-ai/career/documents';
export async function getCareerDocs(): Promise<{ data: DocListItem[] }> {
  return apiFetch(DOCS);
}
export async function getCareerDoc(id: string): Promise<{ data: CareerDoc }> {
  return apiFetch(`${DOCS}/${encodeURIComponent(id)}`);
}
/** 모아 둔 공고와, 공고가 바라는 단어가 나오는 내 프로젝트 */
export async function getCareerDocJobs(): Promise<{ data: DocJob[] }> {
  return apiFetch(`${DOCS}/jobs`);
}
export async function saveCareerDoc(id: string | null, params: { kind: DocKind; title: string; content: string; settings: DocSettings }): Promise<{ data: CareerDoc }> {
  return apiFetch(id ? `${DOCS}/${encodeURIComponent(id)}` : DOCS, { method: id ? 'PATCH' : 'POST', body: JSON.stringify(params) });
}
export async function deleteCareerDoc(id: string) {
  return apiFetch(`${DOCS}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
/** AI가 쓴 소개 글 후보. 저장하지 않는다 */
export async function writeCareerIntro(kind: DocKind, settings: DocSettings): Promise<{ data: DocIntro }> {
  return apiFetch(`${DOCS}/intro`, { method: 'POST', body: JSON.stringify({ kind, settings }) });
}
export async function importCareer(params: object): Promise<{ data: { employments: number; projects: number; credentials: number } }> {
  return apiFetch('/api/my-ai/career/import', { method: 'POST', body: JSON.stringify(params) });
}

// 통합 입력: 적은 글을 기록 후보로 나눈다 (저장하지 않는다)
export async function parseQuickEntry(text: string): Promise<{ data: QuickEntryResult }> {
  return apiFetch('/api/my-ai/quick-entry/parse', { method: 'POST', body: JSON.stringify({ text }) });
}

// =============================================
// 나만의 AI — 채용 (/api/my-ai/recruit)
// =============================================

export async function getRecruit(): Promise<{ data: RecruitData }> {
  return apiFetch('/api/my-ai/recruit');
}

export async function getRecruitStatus(): Promise<{ data: RecruitStatus }> {
  return apiFetch('/api/my-ai/recruit/status');
}

export async function startRecruitCollect() {
  return apiFetch('/api/my-ai/recruit/collect', { method: 'POST' });
}

export async function markRecruitJob(id: string, mark: Mark | null) {
  return apiFetch(`/api/my-ai/recruit/jobs/${id}`, { method: 'PATCH', body: JSON.stringify({ mark }) });
}

export async function getRecruitCriteria(): Promise<{ data: { criteria: RecruitCriteria; saved: boolean } }> {
  return apiFetch('/api/my-ai/recruit/settings');
}

export async function saveRecruitCriteria(criteria: unknown): Promise<{ data: { criteria: RecruitCriteria; saved: boolean } }> {
  return apiFetch('/api/my-ai/recruit/settings', { method: 'PUT', body: JSON.stringify({ criteria }) });
}

// =============================================
// 나만의 AI — 콘텐츠 스튜디오 (/api/my-ai/content)
// =============================================

export async function getStudio(): Promise<{ data: StudioData }> {
  return apiFetch('/api/my-ai/content');
}

export async function createStudioBrand(input: BrandInput): Promise<{ data: Brand }> {
  return apiFetch('/api/my-ai/content/brands', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateStudioBrand(id: string, input: Partial<BrandInput>): Promise<{ data: Brand }> {
  return apiFetch(`/api/my-ai/content/brands/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
}

export async function deleteStudioBrand(id: string) {
  return apiFetch(`/api/my-ai/content/brands/${id}`, { method: 'DELETE' });
}

export async function startStudioCollect(brandId: string) {
  return apiFetch(`/api/my-ai/content/brands/${brandId}/collect`, { method: 'POST' });
}

export async function createStudioTopic(input: TopicInput): Promise<{ data: Topic }> {
  return apiFetch('/api/my-ai/content/topics', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateStudioTopic(id: string, patch: TopicPatch): Promise<{ data: Topic }> {
  return apiFetch(`/api/my-ai/content/topics/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function deleteStudioTopic(id: string) {
  return apiFetch(`/api/my-ai/content/topics/${id}`, { method: 'DELETE' });
}

// =============================================
// AI 사용량 — 모든 서비스의 Claude 호출
// =============================================

export async function getAiUsage(): Promise<{ data: AiUsage }> {
  return apiFetch('/api/ai-usage');
}

// =============================================
// Casebook — 케이스 기록·개선 로그 (/api/casebook)
// =============================================

export async function getCbSettings(): Promise<{ data: { codes: CodeLists } }> {
  return apiFetch('/api/casebook/settings');
}

export async function saveCbSettings(codes: CodeLists): Promise<{ data: { codes: CodeLists } }> {
  return apiFetch('/api/casebook/settings', { method: 'PUT', body: JSON.stringify({ codes }) });
}

export async function getCbCases(params?: { kind?: string; package_code?: string; stage?: string }): Promise<{ data: CbCase[]; total: number }> {
  return apiFetch(`/api/casebook/cases${buildQuery(params)}`);
}

export async function getCbSummary(params?: { kind?: string }): Promise<{ data: CbSummary }> {
  return apiFetch(`/api/casebook/summary${buildQuery(params)}`);
}

export async function getCbCase(id: string): Promise<{ data: { case: CbCase; events: CbEvent[]; retro: CbRetro | null; improvements: CbImprovement[] } }> {
  return apiFetch(`/api/casebook/cases/${id}`);
}

export async function createCbCase(params: Partial<CbCase>): Promise<{ data: CbCase }> {
  return apiFetch('/api/casebook/cases', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateCbCase(id: string, params: Partial<CbCase>): Promise<{ data: CbCase }> {
  return apiFetch(`/api/casebook/cases/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function deleteCbCase(id: string) {
  return apiFetch(`/api/casebook/cases/${id}`, { method: 'DELETE' });
}

export async function createCbEvent(caseId: string, params: Partial<CbEvent>): Promise<{ data: CbEvent }> {
  return apiFetch(`/api/casebook/cases/${caseId}/events`, { method: 'POST', body: JSON.stringify(params) });
}

export async function deleteCbEvent(caseId: string, eventId: string) {
  return apiFetch(`/api/casebook/cases/${caseId}/events/${eventId}`, { method: 'DELETE' });
}

export async function saveCbRetro(caseId: string, params: CbRetro): Promise<{ data: CbRetro }> {
  return apiFetch(`/api/casebook/cases/${caseId}/retro`, { method: 'PUT', body: JSON.stringify(params) });
}

export async function getCbImprovements(params?: { status?: string; target_type?: string; source_case_id?: string }): Promise<{ data: CbImprovement[]; total: number }> {
  return apiFetch(`/api/casebook/improvements${buildQuery(params)}`);
}

export async function createCbImprovement(params: Partial<CbImprovement>): Promise<{ data: CbImprovement }> {
  return apiFetch('/api/casebook/improvements', { method: 'POST', body: JSON.stringify(params) });
}

export async function updateCbImprovement(id: string, params: Partial<CbImprovement>): Promise<{ data: CbImprovement }> {
  return apiFetch(`/api/casebook/improvements/${id}`, { method: 'PATCH', body: JSON.stringify(params) });
}

export async function deleteCbImprovement(id: string) {
  return apiFetch(`/api/casebook/improvements/${id}`, { method: 'DELETE' });
}

export async function getCbVersions(params?: { target_type?: string }): Promise<{ data: CbVersion[]; total: number }> {
  return apiFetch(`/api/casebook/versions${buildQuery(params)}`);
}

export async function createCbVersion(params: Partial<CbVersion>): Promise<{ data: CbVersion }> {
  return apiFetch('/api/casebook/versions', { method: 'POST', body: JSON.stringify(params) });
}

export async function deleteCbVersion(id: string) {
  return apiFetch(`/api/casebook/versions/${id}`, { method: 'DELETE' });
}
