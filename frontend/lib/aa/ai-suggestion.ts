// 자료 분석에서 AI가 제안한 구성요소 표시. 모델의 tags에 남기고, 사람이 확인하면 지운다.
import type { ArchitectureModel, Component } from './architecture-types';

export const AI_SUGGESTED_TAG = 'ai-suggested';
export const isAiSuggested = (component: Pick<Component, 'tags'>) => Array.isArray(component.tags) && component.tags.includes(AI_SUGGESTED_TAG);

export function confirmSuggestion(model: ArchitectureModel, id: string): ArchitectureModel {
  const component = model.components[id];
  if (!component || !isAiSuggested(component)) return model;
  const { tags, ...rest } = component;
  const left = tags!.filter((tag) => tag !== AI_SUGGESTED_TAG);
  return { ...model, components: { ...model.components, [id]: { ...rest, ...(left.length ? { tags: left } : {}) } } };
}
