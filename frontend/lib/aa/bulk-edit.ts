// 여러 개 한꺼번에 고치기: 고른 것들이 함께 가진 속성만 보이고, 적은 칸만 바꾼다. 검사와 저장 모양은 하나씩 고칠 때와 같다(model-ops).
import { setBasis } from './basis.ts';
import type { ArchitectureModel, PropertyDef, Relation, TypeRegistry } from './architecture-types';
import {
  componentTextError, CREDENTIALS, DATA_CLASSES, ON_FAILURE, parsePropertyInput, PROTOCOLS, RELATION_MODES, relationAttrError, relationFieldError, RETRY_BACKOFFS,
  setRequirementLink, updateComponentProperty, updateComponentText, updateRelationAttr, updateRelationField, type RelationAttr, type RequirementTarget,
} from './model-ops.ts';
import { RELATION_PURPOSES } from './relation-purpose.ts';

export type BulkTarget = { componentIds: string[]; /** 호출(calls) 관계만 */ relationIds: string[] };
type RelationKey = 'protocol' | 'mode' | RelationAttr;
/** 적은 칸만 들어 있다. 빈 글자는 값을 비운다는 뜻이다 */
export type BulkChanges = { technology?: string; /** 컴포넌트의 근거 */ basis?: string; /** 관계의 근거 */ relationBasis?: string; properties?: Record<string, string>; relation?: Partial<Record<RelationKey, string>> };

const plain = (values: readonly string[]) => values.map((value) => ({ value, label: value }));
// 재시도 방식은 횟수가 있어야 저장되므로 횟수 뒤에 둔다
export const RELATION_FIELDS: { key: RelationKey; label: string; options?: { value: string; label: string }[]; hint?: string }[] = [
  { key: 'protocol', label: '프로토콜', options: plain(PROTOCOLS) },
  { key: 'mode', label: '호출 방식', options: plain(RELATION_MODES) },
  { key: 'purpose', label: '용도', options: RELATION_PURPOSES.map((p) => ({ value: p.key, label: p.label })) },
  { key: 'cycle', label: '주기' },
  { key: 'timeoutMs', label: 'Timeout (ms)' },
  { key: 'retryMax', label: '재시도 횟수' },
  { key: 'retryBackoff', label: '재시도 방식', options: plain(RETRY_BACKOFFS), hint: '재시도 횟수가 있는 연결만 바뀝니다' },
  { key: 'onFailure', label: '실패 시 동작', options: plain(ON_FAILURE) },
  { key: 'credential', label: '자격증명 유형', options: plain(CREDENTIALS) },
  { key: 'dataClass', label: '데이터 등급', options: plain(DATA_CLASSES) },
];

export const relationValue = (r: Relation, key: RelationKey): string => {
  if (key === 'retryMax') return r.retry ? String(r.retry.max) : '';
  if (key === 'retryBackoff') return r.retry?.backoff ?? '';
  return String(r[key] ?? '');
};
export const propertyValue = (value: unknown): string => (Array.isArray(value) ? value.join('\n') : String(value ?? ''));

const relationError = (key: RelationKey, raw: string) => (key === 'protocol' || key === 'mode' ? relationFieldError(key, raw) : relationAttrError(key, raw));

/** 지금 View에서 고른 노드·선 → 컴포넌트와 호출 관계 (같은 컴포넌트는 한 번) */
export function bulkTarget(model: ArchitectureModel, viewId: string, nodeIds: string[], edgeIds: string[]): BulkTarget {
  const view = model.views.find((v) => v.id === viewId), nodes = new Set(nodeIds), edges = new Set(edgeIds);
  return {
    componentIds: [...new Set((view?.nodes ?? []).flatMap((n) => (nodes.has(n.id) && n.componentId && model.components[n.componentId] ? [n.componentId] : [])))],
    relationIds: [...new Set((view?.edges ?? []).flatMap((e) => (edges.has(e.id) && model.relations[e.relationId]?.type === 'calls' ? [e.relationId] : [])))],
  };
}

/** 고른 컴포넌트의 유형이 모두 가진 속성. 키가 같아도 값의 규칙이 다르면 뺀다 */
export function sharedProperties(model: ArchitectureModel, registry: TypeRegistry | null, componentIds: string[]): PropertyDef[] {
  const types = [...new Set(componentIds.map((id) => model.components[id]?.type))];
  const [first, ...rest] = types.map((type) => (type ? registry?.types[type]?.properties : undefined) ?? []);
  const rule = (d: PropertyDef) => JSON.stringify([d.type, d.options, d.min, d.max, d.integer, d.pattern]);
  return (first ?? []).filter((def) => rest.every((defs) => defs.some((d) => d.key === def.key && rule(d) === rule(def))));
}

/** 지금 값: 모두 같으면 그 값, 다르면 mixed */
export function sharedValue(values: string[]): { value: string } | { mixed: number } {
  const kinds = new Set(values);
  return kinds.size <= 1 ? { value: values[0] ?? '' } : { mixed: kinds.size };
}

/** 칸마다의 오류. 하나라도 있으면 적용하지 않는다 */
export function bulkErrors(definitions: PropertyDef[], changes: BulkChanges): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (key: string, error?: string) => { if (error) out[key] = error; };
  if (changes.technology !== undefined) add('technology', componentTextError('technology', changes.technology));
  for (const [key, raw] of Object.entries(changes.properties ?? {})) {
    const def = definitions.find((d) => d.key === key);
    if (def) add(`property:${key}`, parsePropertyInput(def, raw).error);
  }
  for (const [key, raw] of Object.entries(changes.relation ?? {})) add(`relation:${key}`, relationError(key as RelationKey, raw!));
  return out;
}

export function applyBulk(model: ArchitectureModel, registry: TypeRegistry | null, target: BulkTarget, changes: BulkChanges): ArchitectureModel {
  const definitions = sharedProperties(model, registry, target.componentIds);
  if (Object.keys(bulkErrors(definitions, changes)).length) return model;
  let next = model;
  for (const id of target.componentIds) {
    if (changes.technology !== undefined) next = updateComponentText(next, id, 'technology', changes.technology);
    if (changes.basis !== undefined) next = setBasis(next, 'components', id, changes.basis);
    for (const def of definitions) {
      const raw = changes.properties?.[def.key];
      if (raw !== undefined) next = updateComponentProperty(next, registry, id, def.key, raw);
    }
  }
  for (const id of target.relationIds) {
    if (changes.relationBasis !== undefined) next = setBasis(next, 'relations', id, changes.relationBasis);
    for (const { key } of RELATION_FIELDS) {
      const raw = changes.relation?.[key];
      if (raw === undefined) continue;
      next = key === 'protocol' || key === 'mode' ? updateRelationField(next, id, key, raw) : updateRelationAttr(next, id, key, raw);
    }
  }
  return next;
}

export const linkRequirements = (model: ArchitectureModel, target: RequirementTarget, ids: string[], requirementId: string, on: boolean): ArchitectureModel =>
  ids.reduce((m, id) => setRequirementLink(m, target, id, requirementId, on), model);

/** 실제로 달라진 컴포넌트와 관계의 수 */
export const changedCount = (before: ArchitectureModel, after: ArchitectureModel): number =>
  Object.keys(after.components).filter((id) => after.components[id] !== before.components[id]).length
  + Object.keys(after.relations).filter((id) => after.relations[id] !== before.relations[id]).length;
