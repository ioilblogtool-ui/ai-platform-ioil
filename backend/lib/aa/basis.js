// 배치안의 단계(stage)와 컴포넌트·관계의 근거(basis). 모델 안에 저장하고, 비어 있으면 표시하지 않는다.
// 화면용 사본은 frontend/lib/aa/basis.ts (frontend/test/aa/basis.test.mjs가 견준다).
const STAGE_LABEL = { asis: '당시 이전', tobe: '당시 이후', proposal: '제안' };
const BASIS_LABEL = { fact: '사실', guess: '추정', check: '확인 필요' };
/** 단계를 둘 수 있는 View (Logical과 내부 구성에는 두지 않는다) */
const STAGE_VIEW_KINDS = ['deployment', 'aws', 'kubernetes'];

const has = (labels, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(labels, key);

/** 배치안 이름에 단계를 붙인다: "현재 · VM (당시 이전)" */
const withStage = (name, view) => (has(STAGE_LABEL, view?.stage) ? `${name} (${STAGE_LABEL[view.stage]})` : name);
const basisLabel = (item) => (has(BASIS_LABEL, item?.basis) ? BASIS_LABEL[item.basis] : null);

module.exports = { STAGE_LABEL, BASIS_LABEL, STAGE_VIEW_KINDS, withStage, basisLabel };
