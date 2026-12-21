// 확인 화면에서 고친 내용을 이 탭에만 잠시 둔다 (새로고침·구성도 재시도 뒤에도 남게). 탭을 닫으면 사라진다.
import type { Review } from '@/lib/aa/intake-model';

const keyOf = (id: string) => `aa-intake-review:${id}`;

export function loadReview(id: string): Review | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(keyOf(id)) ?? 'null');
    return value && Array.isArray(value.requirements) && Array.isArray(value.notes) && Array.isArray(value.excluded) ? value : null;
  } catch { return null; }
}
export function saveReview(id: string, review: Review) {
  try { sessionStorage.setItem(keyOf(id), JSON.stringify(review)); } catch { /* 저장 공간이 없으면 이 화면에서만 유지 */ }
}
export function clearReview(id: string) {
  try { sessionStorage.removeItem(keyOf(id)); } catch { /* 무시 */ }
}
