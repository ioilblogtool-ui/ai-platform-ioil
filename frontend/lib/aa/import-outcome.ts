import type { ImportOutcome } from './studio-store';

const LIMITS: Record<string, string> = {
  too_large: '넣으면 설계가 저장 한도(1MB)를 넘습니다.',
  too_many_components: '넣으면 컴포넌트가 500개를 넘습니다.',
};
/** 넣지 못한 이유를 화면에 보일 글로 */
export function insertFailure(outcome: ImportOutcome): string {
  switch (outcome.status) {
    case 'blocked': return outcome.reason === 'save_conflict' ? '먼저 저장 충돌을 해결하세요.'
      : outcome.reason === 'save_failed' ? '직전 저장이 실패했습니다. 저장을 다시 시도한 뒤 넣으세요.' : '저장 중이라 넣지 못했습니다. 잠시 후 다시 누르세요.';
    case 'conflict': return `다른 곳에서 설계가 먼저 저장되었습니다 (rev ${outcome.revision ?? '?'}). 충돌을 해결한 뒤 다시 넣으세요.`;
    case 'invalid': return LIMITS[outcome.error] ?? outcome.error;
    case 'failed': return `저장하지 못했습니다: ${outcome.message}`;
    default: return '넣지 못했습니다.';
  }
}
