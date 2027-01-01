// 호출의 용도(업무·데이터·인증)와 용도별 선 켜고 끄기. 적은 값이 있으면 그 값을 쓰고, 비어 있으면 양 끝에서 어림한다.
// 어림한 값은 모델에 저장하지 않는다. 런타임 import 없음 — Node 테스트에서 바로 불러온다.
import type { ArchitectureModel, Relation, RelationPurpose } from './architecture-types';
import type { RelationLayer } from './ops-relations';

export const RELATION_PURPOSES: { key: RelationPurpose; label: string }[] = [
  { key: 'business', label: '업무' }, { key: 'data', label: '데이터' }, { key: 'auth', label: '인증' },
];
export const PURPOSE_LABEL = Object.fromEntries(RELATION_PURPOSES.map((p) => [p.key, p.label])) as Record<RelationPurpose, string>;

/** 화면에서 켜고 끄는 선의 단위: 운영 레이어 또는 호출의 용도 (이름이 서로 겹치지 않는다) */
export type LineKey = RelationLayer | RelationPurpose;
export const isPurpose = (key: LineKey): key is RelationPurpose => key in PURPOSE_LABEL;

const DATA_TYPES = new Set(['database', 'cache', 'storage', 'ai.vector_db', 'data.cdc', 'data.etl', 'dep.managed_db', 'dep.database', 'dep.storage', 'k8s.pvc', 'aws.rds', 'aws.elasticache', 'aws.s3', 'aws.efs', 'aws.backup']);
const AUTH_TYPES = new Set(['dep.managed_auth']);
const AUTH_NAME = /인증(?!서)|로그인|(^|[^a-z])(auth|sso|oauth2?|oidc|iam|idp)([^a-z]|$)|keycloak|cognito/i;

/** 관계 → 용도. 호출이 아니면 undefined */
export function purposeReader(model: ArchitectureModel): (r: Relation) => RelationPurpose | undefined {
  // 배치안의 구현체는 구현 대상(Logical)의 성격을 따른다
  const targets = new Map<string, string[]>();
  for (const r of Object.values(model.relations)) if (r.type === 'realizes') targets.set(r.from, [...(targets.get(r.from) ?? []), r.to]);
  const some = (id: string, test: (c: ArchitectureModel['components'][string]) => boolean) =>
    [id, ...(targets.get(id) ?? [])].some((x) => Boolean(model.components[x]) && test(model.components[x]));
  const isAuth = (id: string) => some(id, (c) => AUTH_TYPES.has(c.type) || (!DATA_TYPES.has(c.type) && AUTH_NAME.test(`${c.name} ${c.technology ?? ''}`)));
  const isData = (id: string) => some(id, (c) => DATA_TYPES.has(c.type));
  return (r) => {
    if (r.type !== 'calls') return undefined;
    if (r.purpose) return r.purpose;
    if (isAuth(r.to)) return 'auth';
    return isData(r.to) || isData(r.from) ? 'data' : 'business';
  };
}

/** 이 View에 그려진 호출의 용도별 개수 */
export function purposeCounts(model: ArchitectureModel, viewId: string): Map<RelationPurpose, number> {
  const view = model.views.find((v) => v.id === viewId), read = purposeReader(model), out = new Map<RelationPurpose, number>();
  const drawn = new Set(view?.nodes.map((n) => n.componentId));
  for (const e of view?.edges ?? []) {
    const r = model.relations[e.relationId], purpose = r && drawn.has(r.from) && drawn.has(r.to) ? read(r) : undefined;
    if (purpose) out.set(purpose, (out.get(purpose) ?? 0) + 1);
  }
  return out;
}

/** 고를 것이 있을 때만 토글을 보인다. 다른 View에서 끈 용도가 여기 있으면 하나뿐이어도 보인다 */
export const showsPurposes = (counts: ReadonlyMap<RelationPurpose, number>, hidden: ReadonlySet<LineKey>): boolean =>
  counts.size > 1 || [...counts.keys()].some((key) => hidden.has(key));
