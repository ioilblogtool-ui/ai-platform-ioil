// 콘텐츠 파이프라인 상태 전이 규칙
// idea → planned → designed → ready_dev → in_dev → deployed → archived
// (한 단계 뒤로 되돌리기와 archived 전환, archived → idea 복원 허용)
const VALID_TRANSITIONS = {
  idea:      ['planned', 'archived'],
  planned:   ['designed', 'idea', 'archived'],
  designed:  ['ready_dev', 'planned', 'archived'],
  ready_dev: ['in_dev', 'designed', 'archived'],
  in_dev:    ['deployed', 'ready_dev', 'archived'],
  deployed:  ['archived'],
  archived:  ['idea'],
};

/** from → to 전이가 허용되면 true */
function canTransition(from, to) {
  return (VALID_TRANSITIONS[from] || []).includes(to);
}

/** from 상태에서 갈 수 있는 상태 목록 (알 수 없는 상태면 빈 배열) */
function allowedTransitions(from) {
  return VALID_TRANSITIONS[from] || [];
}

const PIPELINE = ['idea', 'planned', 'designed', 'ready_dev', 'in_dev', 'deployed'];
const APPROVAL_STATUS = { plan: 'planned', design: 'designed', dev_request: 'ready_dev' };

/**
 * 문서를 승인했을 때 옮겨 갈 콘텐츠 상태. 바꾸지 않으면 null.
 * 앞으로만 옮긴다: 이미 그 단계이거나 더 나아갔으면(보관 포함) 다시 승인해도 되돌리지 않는다.
 */
function statusAfterApproval(current, docType) {
  const from = PIPELINE.indexOf(current);
  const next = APPROVAL_STATUS[docType];
  return next && from >= 0 && PIPELINE.indexOf(next) > from ? next : null;
}

module.exports = { VALID_TRANSITIONS, canTransition, allowedTransitions, statusAfterApproval };
