// 관계 선의 색·굵기·점선. 캔버스(RelationEdge)와 이미지 내보내기가 같은 값을 쓴다.
import { DATA_CLASS_COLOR } from './boundary.ts';
import type { RelationEdgeData } from './graph-mapper';
import { LAYER_STYLE, isOpsRelationType } from './ops-relations.ts';

export type EdgeLook = { color: string; width: number; dash?: string; dataColor?: string };

export function edgeLook(data: RelationEdgeData | undefined): EdgeLook {
  const mark = data?.mark;
  const dataColor = mark?.dataClass ? DATA_CLASS_COLOR[mark.dataClass] : undefined;
  if (isOpsRelationType(data?.relation?.type)) return { ...LAYER_STYLE[data?.layer ?? 'api'], dataColor };
  const boundary = mark?.boundary;
  return {
    color: dataColor ?? (boundary ? 'var(--text)' : 'var(--text-muted)'),
    width: dataColor || boundary ? 2 : 1.25,
    dash: boundary === 'inferred' || boundary === 'possible' ? '2 3' : data?.mode === 'async' ? '6 4' : undefined,
    dataColor,
  };
}
