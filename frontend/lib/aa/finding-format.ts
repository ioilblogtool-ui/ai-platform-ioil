// Sprint 12 Finding 표시 규칙. 순수 함수 (런타임 import 없음, Node 테스트 대상)
import type { Component, Finding, FindingArea, FindingSeverity, FindingStatus } from './architecture-types';

/** 플래그 `NEXT_PUBLIC_AA_FINDINGS=false`면 Finding UI를 숨긴다 (Q10 ①, API는 열려 있음) */
export const findingsEnabled = (flag: string | undefined = process.env.NEXT_PUBLIC_AA_FINDINGS) => flag !== 'false';

export const AREA_LABEL: Record<FindingArea, string> = {
  reliability: '신뢰성', performance: '성능', scalability: '확장성', security: '보안',
  operations: '운영', cost: '비용', quality: '품질',
};
export const SEVERITY_LABEL: Record<FindingSeverity, string> = { high: '높음', medium: '중간', low: '낮음' };
export const SEVERITY_COLOR: Record<FindingSeverity, string> = { high: 'var(--danger)', medium: 'var(--warning)', low: 'var(--info)' };
export const STATUS_LABEL: Record<FindingStatus, string> = {
  open: '열림', accepted: '수용', rejected: '제외', in_validation: '검증 중', resolved: '해결',
};
export const FINDING_LIMITS = { title: 120, text: 2000, reason: 1000 } as const;

/** 리뷰 기준 표시: "v1.0 기준" / "Draft r3 기준" */
export function findingBasisLabel(f: Pick<Finding, 'basis'>): string {
  const b = f.basis;
  if (!b) return '기준 없음';
  return b.type === 'version' ? `${b.label ?? '발행 버전'} 기준` : `Draft r${b.revision} 기준`;
}

/** Finding 창의 대상 후보: Logical 먼저, 같은 layer 안에서는 이름순 */
export function componentChoices(components: Record<string, Component>) {
  const rank = (layer: string) => (layer === 'logical' ? 0 : 1);
  return Object.values(components)
    .map((c) => ({ id: c.id, name: c.name, type: c.type, layer: c.layer as string }))
    .sort((a, b) => rank(a.layer) - rank(b.layer) || a.layer.localeCompare(b.layer) || a.name.localeCompare(b.name, 'ko'));
}

/** 발췌에 이름이 그대로 나오는 Logical 컴포넌트를 미리 고른다 (대소문자 무시, 2자 이상 이름만) */
export function suggestComponents(excerpt: string, components: Record<string, Component>): string[] {
  const text = excerpt.toLowerCase();
  return Object.values(components)
    .filter((c) => c.layer === 'logical' && c.name.trim().length >= 2 && text.includes(c.name.trim().toLowerCase()))
    .map((c) => c.id);
}

/** 만들기 API 오류 코드 → 화면 문구 */
export function createErrorText(code: string, fallback: string): string {
  switch (code) {
    case 'STALE_BASIS': return '리뷰 이후 Draft가 바뀌어 컴포넌트를 연결할 수 없습니다. 대상을 비우면 프로젝트 전체 Finding으로 만들 수 있습니다. 발행 버전 기준으로 검토하면 연결할 수 있습니다.';
    case 'UNKNOWN_COMPONENT': return '리뷰 기준 모델에 없는 컴포넌트가 있습니다. 창을 닫고 다시 여세요.';
    case 'EXCERPT_NOT_IN_ANSWER': return '발췌가 답변 원문과 다릅니다. 창을 닫고 문단을 다시 고르세요.';
    case 'ANSWER_NOT_IN_REVIEW': return '이 리뷰의 답변이 아닙니다. 새로고침 후 다시 시도하세요.';
    case 'SENSITIVE_DATA_DETECTED': return '키·토큰으로 보이는 값이 있어 저장하지 않았습니다. 해당 부분을 지우고 다시 시도하세요.';
    default: return fallback;
  }
}
