// 커리어 역량의 영역·수준과 표시 규칙 (순수 함수). 영역과 수준은 backend/lib/careerSkills.js와 같아야 한다 (test/my-ai/career-skills.test.mjs)
import type { Skill } from './career.ts';

export const AREAS: [string, string, string][] = [
  ['application', 'Application Architecture', 'MSA, 설계 표준, 프레임워크, 현대화'],
  ['cloud', 'Cloud Architecture', 'AWS, 네트워크, Landing Zone'],
  ['infra', 'Infrastructure', 'Kubernetes, OS, WAS, 용량 산정'],
  ['data', 'Data Architecture', 'DB 설계, 데이터 이행, 데이터 플랫폼'],
  ['integration', 'Integration', 'API Gateway, Kafka, EAI, ESB'],
  ['security', 'Security', 'IAM, 인증·인가, DevSecOps'],
  ['ai', 'AI Architecture', 'LLM Gateway, Agent, RAG, AI-DLC'],
  ['leadership', 'Business & Leadership', '기술 제안, 공수 산정, PL, 의사결정'],
];
export const LEVELS = ['개념 이해', '실습 및 학습 경험', '프로젝트 적용', '독립적인 설계·구축 수행', '조직 표준 수립 및 기술 리딩'];

export type EvidenceKind = 'project' | 'log' | 'credential' | 'study';
export interface SkillSuggestion { area: string; level: number | null; reason: string; next: string; evidence: { kind: EvidenceKind; id: string | null; name: string }[]; unsupported: string[] }
export const EVIDENCE_LABEL: Record<EvidenceKind, string> = { project: '프로젝트', log: '업무 기록', credential: '자격증·교육', study: '학습' };

export const areaName = (key: string) => AREAS.find(([k]) => k === key)?.[1] ?? '';
export const showLevel = (level: number | null | undefined) => (level ? `L${level} ${LEVELS[level - 1]}` : '정하지 않음');

/** 여덟 영역을 정해진 순서로. 적지 않은 영역은 빈 값이다 */
export const matrix = (skills: Skill[]) => AREAS.map(([area, name, details]) => {
  const s = skills.find((x) => x.area === area);
  const [level, target] = [s?.level ?? null, s?.target ?? null];
  return { area, name, details, level, target, note: s?.note ?? '', gap: level && target ? Math.max(0, target - level) : 0 };
});
/** 목표보다 낮은 영역. 차이가 큰 것부터 */
export const behind = (skills: Skill[]) => matrix(skills).filter((r) => r.gap > 0).sort((a, b) => b.gap - a.gap);
