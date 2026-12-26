// 기술 현황의 표시 규칙: 지원 상태, 거르기, 날짜 후보 고르기 (순수 함수)
import type { TechNeighborKind, TechRelease, TechRow, TechStatus } from './architecture-types';

type Meta = { label: string; color: string };

export const TECH_STATUS: Record<TechStatus, Meta> = {
  check: { label: '확인 필요', color: 'var(--text-muted)' },
  review: { label: '전환 검토', color: 'var(--warning)' },
  done: { label: '완료', color: 'var(--success)' },
};

export type SupportKey = 'unversioned' | 'unknown' | 'ended' | 'extended' | 'soon' | 'open' | 'active';
export const SUPPORT: Record<SupportKey, Meta> = {
  unversioned: { label: '버전 없음', color: 'var(--text-muted)' },
  unknown: { label: '확인 필요', color: 'var(--text-muted)' },
  ended: { label: '지원 끝남', color: 'var(--danger)' },
  extended: { label: '연장 지원만 남음', color: 'var(--danger)' },
  soon: { label: '1년 안에 끝남', color: 'var(--warning)' },
  open: { label: '종료일 미정', color: 'var(--text-secondary)' },
  active: { label: '지원 중', color: 'var(--success)' },
};

/** 이 기기의 오늘 날짜 (YYYY-MM-DD) */
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const nextYear = (day: string) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;

/** 출처와 확인한 날이 모두 있어야 날짜를 믿는다. 종료일 당일까지는 지원 중이다 */
export function supportOf(row: Pick<TechRow, 'version' | 'lifecycle'>, day: string): SupportKey {
  if (!row.version) return 'unversioned';
  const l = row.lifecycle;
  if (!l?.sourceUrl || !l.checkedAt) return 'unknown';
  if (!l.supportEnd) return l.extendedEnd && l.extendedEnd < day ? 'ended' : 'open';
  if (l.supportEnd < day) return l.extendedEnd && l.extendedEnd >= day ? 'extended' : 'ended';
  return l.supportEnd <= nextYear(day) ? 'soon' : 'active';
}

export const FILTERS = {
  all: { label: '전체', test: () => true },
  ending: { label: '끝났거나 1년 안', test: (s: SupportKey) => s === 'ended' || s === 'extended' || s === 'soon' },
  unknown: { label: '확인 필요', test: (s: SupportKey) => s === 'unknown' },
  review: { label: '전환 검토', test: (_: SupportKey, row: TechRow) => row.lifecycle?.status === 'review' },
  unversioned: { label: '버전 없음', test: (s: SupportKey) => s === 'unversioned' },
} satisfies Record<string, { label: string; test: (s: SupportKey, row: TechRow) => boolean }>;
export type FilterKey = keyof typeof FILTERS;

/** 프로젝트와 검색어로 거른다. 프로젝트를 고르면 쓰는 곳도 그 프로젝트 것만 남긴다 */
export function narrowRows(rows: TechRow[], projectId: string, query: string): TechRow[] {
  const q = query.trim().toLowerCase();
  return rows
    .map((r) => (projectId ? { ...r, uses: r.uses.filter((u) => u.projectId === projectId) } : r))
    .filter((r) => (!projectId || r.uses.length > 0)
      && (!q || [`${r.product} ${r.version}`, ...r.uses.flatMap((u) => [u.name, u.text])].some((t) => t.toLowerCase().includes(q))));
}

/** 설계의 버전과 맞는 후보. "3"처럼 덜 적힌 버전은 여러 개가 나온다 */
export function matchReleases(releases: TechRelease[], version: string): TechRelease[] {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '-'), v = norm(version);
  const fits = (s: string) => s === v || s.startsWith(`${v}.`) || (s.startsWith(`${v}-`) && !s.startsWith(`${v}-r2`));
  const exact = releases.filter((r) => norm(r.name) === v);
  return exact.length ? exact : releases.filter((r) => fits(norm(r.name)) || fits(norm(r.label)));
}

export const NEIGHBOR_LABEL: Record<TechNeighborKind, string> = {
  caller: '이것을 부르는 쪽', callee: '이것이 부르는 쪽', realizes: '구현 대상', realizedBy: '이것을 구현한 것', host: '올라간 곳', hosted: '위에 올라간 것',
};
export function neighborGroups(neighbors: TechRow['uses'][number]['neighbors']) {
  return (Object.keys(NEIGHBOR_LABEL) as TechNeighborKind[])
    .map((how) => ({ how, label: NEIGHBOR_LABEL[how], names: [...new Set(neighbors.filter((n) => n.how === how).map((n) => n.name))] }))
    .filter((g) => g.names.length);
}
