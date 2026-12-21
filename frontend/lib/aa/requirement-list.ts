// 요구사항 목록 표시 규칙: 원문 제목으로 묶기, 하위 번호에 상위 번호 붙이기. 런타임 import 없음 — node --test로 검증한다.
import type { Requirement } from './architecture-types';

type Row = Pick<Requirement, 'id' | 'source'>;
export interface RequirementGroup<T> { key: string; /** null이면 제목 줄을 그리지 않는다 */ title: string | null; items: T[] }

export const NO_SECTION = '제목 없음';

/** 이어지는 같은 제목끼리 묶는다. 원문 순서를 지키려고 떨어져 있는 같은 제목은 합치지 않는다. 제목이 하나도 없으면 한 묶음 */
export function groupBySection<T extends Row>(rows: T[]): RequirementGroup<T>[] {
  const titled = rows.some((r) => r.source?.section);
  const groups: RequirementGroup<T>[] = [];
  for (const row of rows) {
    const title = titled ? row.source?.section || NO_SECTION : null;
    const last = groups.at(-1);
    if (last && last.title === title) last.items.push(row);
    else groups.push({ key: row.id, title, items: [row] });
  }
  return groups;
}

/**
 * 원문 번호 표시. "1-1"은 같은 제목 안에서 앞에 나온 "…1"번(ADM-01)의 하위 번호이므로 "ADM-01 › 1-1"로 적는다.
 * 상위 번호를 찾지 못하면(다른 쪽·필터·삭제) 원래 번호만 적는다.
 */
export function sourceNumbers(rows: Row[]): Map<string, string> {
  const out = new Map<string, string>();
  let section: string | undefined, parents: { id: string; no: number }[] = [];
  for (const row of rows) {
    if (row.source?.section !== section) { section = row.source?.section; parents = []; }
    const ids = row.source?.externalIds ?? [];
    if (!ids.length) continue;
    out.set(row.id, ids.map((id) => {
      const sub = id.match(/^(\d+)-\d+/);
      const parent = sub && parents.findLast((p) => p.no === Number(sub[1]));
      return parent ? `${parent.id} › ${id}` : id;
    }).join(', '));
    for (const id of ids) {
      const no = id.match(/^\p{L}.*?(\d+)$/u);
      if (no) parents.push({ id, no: Number(no[1]) });
    }
  }
  return out;
}
