// 요구사항 자료 분석(Intake) 타입 — backend/routes/aa/intakes.js 응답과 1:1
import type { ArchitectureModel, RequirementCategory, RequirementKind, RequirementPriority } from './architecture-types';

/** 플래그. 서버도 AA_INTAKE_ENABLED=true여야 열린다 */
export const INTAKE_ENABLED = process.env.NEXT_PUBLIC_AA_INTAKE === 'true';

export type IntakeStatus = 'uploading' | 'extracting' | 'extracted' | 'running' | 'ready' | 'registered' | 'failed';
export type IntakeProblem = { code: string; message: string };
export type RequirementArea = 'design' | 'delivery';

export interface IntakeSummary {
  id: string;
  status: IntakeStatus;
  projectId: string | null;
  error: IntakeProblem | null;
  source: { kind: 'pdf' | 'docx' | 'text'; name: string | null; size: number | null; hasFile: boolean };
  model: string | null;
  usage: Partial<Record<'extract' | 'compose', { input: number; output: number }>> | null;
  runs: number;
  createdAt: string;
  analyzedAt: string | null;
  registeredAt: string | null;
}

/** 원문에서 찾은 위치. 못 찾았으면 null */
export type Evidence = { start: number; end: number; page: number | null } | null;

export interface FoundRequirement {
  key: string;
  externalId: string;
  section: string;
  quote: string;
  kind: RequirementKind;
  category: RequirementCategory;
  area: RequirementArea;
  priority: RequirementPriority;
  title: string;
  description: string;
  target: string;
  evidence: Evidence;
  sameAs: string[];
}
export interface FoundQuestion { key: string; kind: 'conflict' | 'undecided' | 'missing'; title: string; detail: string; quotes: string[] }
export interface FoundDecision { key: string; title: string; detail: string; quote: string; evidence: Evidence }
export interface ComposedComponent { key: string; type: string; name: string; technology: string; basis: 'stated' | 'inferred'; requirementKeys: string[] }
export interface ComposedRelation { from: string; to: string; label: string; protocol: string; mode: 'sync' | 'async' }

export interface IntakeResult {
  extract: {
    overview: { projectName: string; summary: string; goals: string[]; inScope: string[]; outOfScope: string[] };
    requirements: FoundRequirement[];
    questions: FoundQuestion[];
    decisions: FoundDecision[];
  };
  checks: {
    sourceIds: number;
    missingIds: string[];
    otherIds: { count: number; examples: string[] }[];
    repeatedIds: string[];
    unnumbered: number;
    noEvidence: string[];
    removedTechnology?: { key: string; technology: string }[];
    removedRelations?: number;
  };
  compose?: { components: ComposedComponent[]; relations: ComposedRelation[] } | null;
  composeError?: IntakeProblem | null;
}

export interface IntakeDetail extends IntakeSummary {
  chars: number | null;
  estimate: { usd: number; model: string } | null;
  result: IntakeResult | null;
  readmeMd: string | null;
  sourceText?: string | null;
}

export type IntakeUpload = { url: string; method: string; contentType: string };
export type IntakeCreate = { rightsConfirmed: true } & ({ file: { name: string; size: number } } | { text: string; name?: string });
/** 422 SENSITIVE_DATA_DETECTED의 details. 위치는 원문 줄 번호 */
export interface IntakeScan { issues: { rule: string; line: number; sample: string }[]; confirmable: boolean; scanId: string | null }

export interface IntakeRegistration {
  name: string;
  readmeMd: string;
  requirements: {
    key: string; kind: RequirementKind; category: RequirementCategory | null; priority: RequirementPriority;
    title: string; description: string | null; target: string | null; area: RequirementArea;
  }[];
  notes: { kind: 'question' | 'decision'; title: string; bodyMd: string }[];
  model: ArchitectureModel | null;
}
