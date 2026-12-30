// 내부 구성 View (Drill-down) 읽기 함수. backend/lib/aa/detail-views.js와 같은 규칙이고, 바꾸면 둘 다 고친다
// (frontend/test/aa/detail-views.test.mjs가 두 결과를 견준다).
// 최상위 Logical은 view_logical 하나. 그 밖의 kind 'logical' View는 ownerComponentId가 가리키는 컴포넌트의 안쪽이고 한 단계만 있다.
import type { ArchitectureModel, View } from './architecture-types';
import { withStage } from './basis.ts';

export const ROOT_VIEW = 'view_logical';

export const isDetailView = (view: Pick<View, 'id' | 'kind'> | undefined): boolean => view?.kind === 'logical' && view.id !== ROOT_VIEW;

/** 이 컴포넌트의 내부 구성 View */
export const detailViewOf = (model: ArchitectureModel, componentId: string): View | undefined =>
  model.views.find((v) => isDetailView(v) && v.ownerComponentId === componentId);

/** 화면에 쓰는 View 이름. 내부 구성은 주인 이름에서 만들어, 주인 이름을 바꿔도 어긋나지 않는다 */
export function viewTitle(model: ArchitectureModel, view: View): string {
  if (!isDetailView(view)) return withStage(view.variant ?? view.name, view);
  const owner = view.ownerComponentId ? model.components[view.ownerComponentId]?.name : undefined;
  return owner ? `${owner} 내부 구성` : view.name;
}

const rootComponents = (model: ArchitectureModel) =>
  new Set((model.views.find((v) => v.id === ROOT_VIEW)?.nodes ?? []).flatMap((n) => n.componentId ?? []));

/** 최상위 Logical에 그려진 컴포넌트만 내부 구성을 가질 수 있다 (한 단계) */
export const canHaveDetail = (model: ArchitectureModel, componentId: string): boolean =>
  model.components[componentId]?.layer === 'logical' && rootComponents(model).has(componentId);

/** 내부 구성에만 그려진 컴포넌트 → 그 주인. Logical에도 그려진 것은 밖의 컴포넌트라 넣지 않는다 */
export function innerOwners(model: ArchitectureModel): Map<string, string> {
  const out = new Map<string, string>();
  const details = model.views.filter((v) => isDetailView(v) && v.ownerComponentId && model.components[v.ownerComponentId]);
  if (!details.length) return out;
  const root = rootComponents(model);
  for (const v of details) for (const n of v.nodes) if (n.componentId && !root.has(n.componentId) && !out.has(n.componentId)) out.set(n.componentId, v.ownerComponentId!);
  return out;
}

/** 목록에서 어디에 있는 컴포넌트인지 보이는 이름: "주문 API › 접수" */
export function componentPath(model: ArchitectureModel, componentId: string, owners = innerOwners(model)): string {
  const name = model.components[componentId]?.name ?? '?';
  const owner = owners.get(componentId);
  return owner ? `${model.components[owner]?.name ?? '?'} › ${name}` : name;
}

/** 이 View들이 사라지면 어디에도 그려지지 않는 Logical 컴포넌트 */
export function drawnOnlyIn(model: ArchitectureModel, viewIds: ReadonlySet<string>): string[] {
  const elsewhere = new Set(model.views.filter((v) => !viewIds.has(v.id)).flatMap((v) => v.nodes.map((n) => n.componentId)));
  const here = new Set(model.views.filter((v) => viewIds.has(v.id)).flatMap((v) => v.nodes.flatMap((n) => n.componentId ?? [])));
  return [...here].filter((id) => !elsewhere.has(id) && model.components[id]?.layer === 'logical');
}
