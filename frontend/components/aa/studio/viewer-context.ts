import { createContext, useContext } from 'react';
import type { TypeRegistry } from '@/lib/aa/architecture-types';

/** 휴대폰 보기 화면(StudioViewer)이 채운다. 값이 있으면 노드는 편집 스토어를 부르지 않는다 */
export const ViewerContext = createContext<{ registry: TypeRegistry } | null>(null);
export const useViewer = () => useContext(ViewerContext);
