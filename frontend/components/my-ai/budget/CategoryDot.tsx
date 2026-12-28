import { categoryColor } from '@/lib/my-ai/category-color';

/** 카테고리 이름 앞에 붙이는 색 점. 이름을 대신하지 않는다 */
export default function CategoryDot({ category }: { category: string | null | undefined }) {
  return <span aria-hidden="true" style={{ display: 'inline-block', flex: 'none', width: 10, height: 10, marginRight: 6, borderRadius: '50%', background: categoryColor(category) }} />;
}
