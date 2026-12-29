// 내부 구성 View (Drill-down): Logical 컴포넌트 하나의 안쪽을 그린 kind 'logical' View. ownerComponentId가 그 컴포넌트다.
// 최상위 Logical은 view_logical 하나뿐이고, 내부 구성은 한 단계만 있다 (V20). React·DB import 없음.
const { withStage } = require('./basis');

const ROOT_VIEW = 'view_logical';

const isDetailView = (view) => view?.kind === 'logical' && view.id !== ROOT_VIEW;
const detailViews = (model) => (model?.views ?? []).filter((v) => isDetailView(v) && model.components?.[v.ownerComponentId]);

/** 화면·문서에 쓰는 View 이름. 내부 구성은 주인 이름에서 만들어, 주인 이름을 바꿔도 어긋나지 않는다 */
function viewTitle(model, view) {
  if (!isDetailView(view)) return withStage(view?.variant ?? view?.name, view);
  const owner = model?.components?.[view.ownerComponentId]?.name;
  return owner ? `${owner} 내부 구성` : view.name;
}

/** 내부 구성에만 그려진 컴포넌트 → 그 주인. Logical에도 그려진 것은 밖의 컴포넌트라 넣지 않는다 */
function innerOwners(model) {
  const details = detailViews(model);
  const out = new Map();
  if (!details.length) return out;
  const root = new Set((model.views.find((v) => v.id === ROOT_VIEW)?.nodes ?? []).map((n) => n.componentId));
  for (const view of details) {
    for (const n of view.nodes ?? []) if (n.componentId && !root.has(n.componentId) && !out.has(n.componentId)) out.set(n.componentId, view.ownerComponentId);
  }
  return out;
}

module.exports = { ROOT_VIEW, isDetailView, detailViews, viewTitle, innerOwners };
