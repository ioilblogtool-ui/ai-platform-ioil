/**
 * 가계부 지출 카테고리의 색. 금액 순위가 아니라 이름으로 정하므로 달이 바뀌어도 같은 카테고리는 같은 색이다.
 * 구분되는 색은 8개까지만 쓰고(globals.css의 --cat-*), 나머지는 회색 농도로 나눈다. 색 옆에는 항상 이름을 적는다.
 */
const HUES: [RegExp, string][] = [
  [/주거|월세|관리비/, 'housing'],
  [/식비|외식|식료품/, 'food'],
  [/보험/, 'insurance'],
  [/생활/, 'living'],
  [/개인|용돈/, 'personal'],
  [/교통|주유|차량/, 'transport'],
  [/문화|여가|여행/, 'leisure'],
  [/통신/, 'telecom'],
];
const GRAYS: [RegExp, number][] = [[/의료|병원/, 72], [/교육|학원/, 54], [/쇼핑/, 40]];

export function categoryColor(category: string | null | undefined): string {
  const name = category?.trim() ?? '';
  const hue = HUES.find(([pattern]) => pattern.test(name));
  if (hue) return `var(--cat-${hue[1]})`;
  const gray = GRAYS.find(([pattern]) => pattern.test(name));
  return `color-mix(in srgb, var(--text) ${gray ? gray[1] : 26}%, var(--surface))`;
}
