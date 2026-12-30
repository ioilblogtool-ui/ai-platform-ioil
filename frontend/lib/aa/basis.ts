// 배치안의 단계(stage)와 컴포넌트·관계의 근거(basis). 값과 이름은 backend/lib/aa/basis.js와 같아야 한다 (test/aa/basis.test.mjs가 견준다).
// 비어 있으면 어디에도 표시하지 않는다. 그림에는 사실이 아닌 것(추정·확인 필요)만 표시한다.
import type { ArchitectureModel, Basis, Component, Relation, View, ViewKind, ViewStage } from './architecture-types';

export const STAGES: { key: ViewStage; label: string; hint: string }[] = [
  { key: 'asis', label: '당시 이전', hint: '바꾸기 전에 실제로 있던 구성' },
  { key: 'tobe', label: '당시 이후', hint: '바꾼 뒤 실제로 쓴 구성' },
  { key: 'proposal', label: '제안', hint: '지금 다시 한다면 고를 구성. 실제로 쓴 적은 없습니다' },
];
export const BASES: { key: Basis; label: string; hint: string }[] = [
  { key: 'fact', label: '사실', hint: '자료나 기억으로 확인한 것' },
  { key: 'guess', label: '추정', hint: '남은 자료로 미뤄 본 것' },
  { key: 'check', label: '확인 필요', hint: '아직 확인하지 못한 것' },
];
const labels = (list: { key: string; label: string }[]) => Object.fromEntries(list.map((x) => [x.key, x.label]));
export const STAGE_LABEL = labels(STAGES) as Record<ViewStage, string>;
export const BASIS_LABEL = labels(BASES) as Record<Basis, string>;
export const STAGE_VIEW_KINDS: readonly ViewKind[] = ['deployment', 'aws', 'kubernetes'];

/** 배치안 이름에 단계를 붙인다: "현재 · VM (당시 이전)" */
export const withStage = (name: string, view: Pick<View, 'stage'>): string => (view.stage && STAGE_LABEL[view.stage] ? `${name} (${STAGE_LABEL[view.stage]})` : name);
/** 그림에 표시할 근거. 사실은 표시하지 않는다 */
export const unsure = (basis: Basis | undefined): Exclude<Basis, 'fact'> | undefined => (basis === 'guess' || basis === 'check' ? basis : undefined);

export function setStage(model: ArchitectureModel, viewId: string, raw: string): ArchitectureModel {
  const view = model.views.find((v) => v.id === viewId);
  if (!view || !STAGE_VIEW_KINDS.includes(view.kind) || (view.stage ?? '') === raw || (raw && !Object.hasOwn(STAGE_LABEL, raw))) return model;
  const next: View = { ...view, stage: raw as ViewStage };
  if (!raw) delete next.stage;
  return { ...model, views: model.views.map((v) => (v === view ? next : v)) };
}

export function setBasis(model: ArchitectureModel, target: 'components' | 'relations', id: string, raw: string): ArchitectureModel {
  const item: Component | Relation | undefined = model[target][id];
  if (!item || (item.basis ?? '') === raw || (raw && !Object.hasOwn(BASIS_LABEL, raw))) return model;
  const next = { ...item, basis: raw as Basis };
  if (!raw) delete (next as { basis?: Basis }).basis;
  return { ...model, [target]: { ...model[target], [id]: next } };
}
