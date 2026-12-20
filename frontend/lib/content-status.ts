import type { ContentStatus } from '../components/StatusBadge';

/**
 * 화면에서 고를 수 있는 상태 전이. 원본은 backend/lib/contentStatus.js이고
 * 서버가 다시 검사한다. 두 표가 같은지는 test/content-status.test.mjs가 확인한다.
 */
export const CONTENT_TRANSITIONS: Record<ContentStatus, ContentStatus[]> = {
  idea:      ['planned', 'archived'],
  planned:   ['designed', 'idea', 'archived'],
  designed:  ['ready_dev', 'planned', 'archived'],
  ready_dev: ['in_dev', 'designed', 'archived'],
  in_dev:    ['deployed', 'ready_dev', 'archived'],
  deployed:  ['archived'],
  archived:  ['idea'],
};

export function nextStatuses(status: string): ContentStatus[] {
  return CONTENT_TRANSITIONS[status as ContentStatus] ?? [];
}

/** 복원하면 아이디어 단계로 돌아가므로, 진행한 콘텐츠를 보관할 때는 먼저 묻는다 */
export function needsArchiveConfirm(from: string, to: string): boolean {
  return to === 'archived' && from !== 'idea';
}

export const ARCHIVE_CONFIRM = '보관한 콘텐츠를 복원하면 아이디어 단계부터 다시 시작합니다. 보관할까요?';

/** 상세 헤더와 개요 탭이 서로의 상태 변경을 알 수 있게 보내는 window 이벤트 */
export const CONTENT_STATUS_CHANGED = 'content-status-changed';
