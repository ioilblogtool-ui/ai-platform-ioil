// 표현 수준(개요·상세·기술)에 따라 노드에 보이는 줄. 화면 설정일 뿐이고 모델에는 저장하지 않는다.
import type { Component, TypeRegistry } from './architecture-types';
import { isAiSuggested } from './ai-suggestion.ts';
import { specLines } from './aws-capacity.ts';
import { componentSize, subLines } from './diagram-geometry.ts';

export type DetailLevel = 'overview' | 'detail' | 'technical';
export const DETAIL_LEVELS: { key: DetailLevel; label: string; hint: string }[] = [
  { key: 'overview', label: '개요', hint: '이름과 연결 방향만' },
  { key: 'detail', label: '상세', hint: '기술·사양과 관계 이름·프로토콜' },
  { key: 'technical', label: '기술', hint: '속성과 timeout·재시도·인증까지' },
];
const MAX_TECH_LINES = 4;

const shown = (value: unknown) => (typeof value === 'boolean' ? (value ? '예' : '아니요') : Array.isArray(value) ? value.join(', ') : String(value));

/** 노드 안에 한 줄씩 보일 글자 */
export function detailLines(c: Component, level: DetailLevel, registry?: TypeRegistry | null): string[] {
  if (level === 'overview') return [];
  const specs = specLines(c);
  if (level === 'detail') return specs;
  // 사양 줄에 이미 쓰인 속성(빼면 사양 줄이 달라지는 속성)은 되풀이하지 않는다
  const said = specs.join('\n');
  const used = (key: string) => specLines({ type: c.type, properties: { ...c.properties, [key]: undefined } }).join('\n') !== said;
  const lines = (registry?.types[c.type]?.properties ?? []).flatMap((def) => {
    const value = c.properties?.[def.key];
    if (value === undefined || value === null || value === '' || (typeof value === 'object' && !Array.isArray(value)) || (Array.isArray(value) && !value.length)) return [];
    if (used(def.key)) return [];
    const text = shown(value);
    return [`${def.label}: ${text.length > 40 ? `${text.slice(0, 39)}…` : text}`];
  });
  return [...specs, ...(lines.length > MAX_TECH_LINES ? [...lines.slice(0, MAX_TECH_LINES - 1), `외 ${lines.length - MAX_TECH_LINES + 1}개`] : lines)];
}

export function nodeSize(c: Component, level: DetailLevel, registry?: TypeRegistry | null): { width: number; height: number } {
  const extra = (isAiSuggested(c) ? 1 : 0) + detailLines(c, level, registry).reduce((sum, line) => sum + subLines(line).length, 0);
  return componentSize(c.name, level === 'overview' ? '' : c.technology || c.type, extra);
}
