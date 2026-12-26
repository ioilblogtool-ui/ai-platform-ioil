// 결정 기록(ADR)의 표시 규칙과 연결 계산. React·네트워크 import 없음
import type { ArchitectureModel, Decision, DecisionOption, DecisionStatus } from './architecture-types';
import { componentPath, innerOwners } from './detail-views.ts';

export const DECISION_STATUS: Record<DecisionStatus, { label: string; color: string }> = {
  proposed: { label: '제안', color: 'var(--info)' },
  accepted: { label: '채택', color: 'var(--success)' },
  superseded: { label: '대체됨', color: 'var(--text-muted)' },
};
export const EFFORT_LABEL: Record<NonNullable<DecisionOption['effort']>, string> = { low: '낮음', medium: '보통', high: '높음' };

/** 이 결정을 대체한 결정. 아직 제안인 것은 대체한 것이 아니다 */
export const replacedBy = (decisions: readonly Decision[], id: string) => decisions.find((d) => d.supersedesId === id && d.status !== 'proposed');

export function linkedComponents(model: ArchitectureModel, decisionId: string): { id: string; name: string }[] {
  const inner = innerOwners(model);
  return Object.values(model.components).filter((c) => c.decisionIds?.includes(decisionId))
    .map((c) => ({ id: c.id, name: componentPath(model, c.id, inner) })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

/** 요구사항에 닿는 결정: 그 요구사항을 연결한 컴포넌트에 함께 연결된 것 */
export function decisionsFor(componentIds: readonly string[], model: ArchitectureModel, decisions: readonly Decision[]): Decision[] {
  const ids = new Set(componentIds.flatMap((id) => model.components[id]?.decisionIds ?? []));
  return decisions.filter((d) => ids.has(d.id)).sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
}
