// 육아 화면의 아이별 나이. 날짜는 모두 "YYYY-MM-DD" (런타임 import 없음, Node 테스트 대상)

interface ChildRecord { child_name: string | null; birth_date: string | null }

/** 만 개월 수. 태어난 날짜(일)가 없는 달은 말일에 한 달이 찬 것으로 본다. 태어나기 전이거나 날짜가 아니면 null */
export function monthsOld(birth: string, on: string): number | null {
  const [by, bm, bd] = birth.split('-').map(Number);
  const [y, m, d] = on.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const months = (y - by) * 12 + (m - bm) - (d < Math.min(bd, lastDay) ? 1 : 0);
  return months >= 0 ? months : null; // NaN도 null
}

/** "14개월", 24개월부터 "2세 3개월". 알 수 없으면 빈 문자열 */
export function ageLabel(birth: string | null | undefined, on: string): string {
  const months = birth ? monthsOld(birth, on) : null;
  if (months === null) return '';
  if (months < 24) return `${months}개월`;
  return months % 12 ? `${Math.floor(months / 12)}세 ${months % 12}개월` : `${months / 12}세`;
}

/** 기록에 나온 아이 이름 (중복 없이) */
export function childNames(records: ChildRecord[]): string[] {
  return [...new Set(records.map(r => r.child_name).filter((n): n is string => Boolean(n)))];
}

/** 아이의 생년월일. 생년월일은 처음 한 번만 입력하므로 그 아이의 모든 기록에서 찾는다 */
export function birthDateOf(records: ChildRecord[], name: string): string | null {
  return records.find(r => r.child_name === name && r.birth_date)?.birth_date ?? null;
}
