'use client';

// 관계 엣지 (04 §6.7). protocol(+label·timeout) 라벨, async면 점선(6 4), 선택 시 본문색 2px.
// Sprint 8 (REL-07): personal 주황·sensitive 빨강 2px, 경계 통과 방패 — 확정 실선 / 추론 점선(2 3) / 가능 방패+?.
// 툴팁 = 운영·보안 속성 요약 + 경계 근거.
import { BaseEdge, EdgeLabelRenderer, useInternalNode, type EdgeProps } from '@xyflow/react';
import Icon from '@/components/Icon';
import { BOUNDARY_LABEL, DATA_CLASS_COLOR } from '@/lib/aa/boundary';
import { LABEL_BOX } from '@/lib/aa/diagram-geometry';
import { fitEnds, pointOnPath, roundedPath } from '@/lib/aa/edge-routes';
import type { AaFlowEdge } from '@/lib/aa/graph-mapper';
import { relationSummary } from '@/lib/aa/model-ops';
import { LAYER_STYLE, isOpsRelationType } from '@/lib/aa/ops-relations';

const bottomOf = (n: ReturnType<typeof useInternalNode>) => (n?.measured.height ? n.internals.positionAbsolute.y + n.measured.height : undefined);

export default function RelationEdge(props: EdgeProps<AaFlowEdge>) {
  const { id, source, target, sourceX, sourceY, targetX, targetY, data, selected, markerEnd } = props;
  // 상자 높이는 어림값이라 노트·경고 줄이 붙으면 실제와 조금 다르다. 위·아래로 드나드는 끝만 실제 테두리에 맞춘다
  const from = useInternalNode(source), to = useInternalNode(target);
  const points = data?.path ? fitEnds(data.path, bottomOf(from), bottomOf(to)) : [{ x: sourceX, y: sourceY }, { x: targetX, y: targetY }];
  const path = roundedPath(points);
  const r = data?.relation;
  const spot = data?.spot ?? { t: 0.5, dy: 0 };   // 상자와 다른 이름을 피한 자리 (graph-mapper)
  const at = pointOnPath(points, spot.t);
  // Sprint 11: 운영 설계 관계는 유형 이름을 라벨로, 레이어별 선 스타일 (04 §6.10.1)
  const opsType = isOpsRelationType(r?.type);
  const layerStyle = LAYER_STYLE[data?.layer ?? 'api'];
  const label = data?.text;
  const async = data?.mode === 'async';
  const mark = data?.mark;
  const dataColor = mark?.dataClass ? DATA_CLASS_COLOR[mark.dataClass] : undefined;
  const boundary = mark?.boundary;
  const shield = Boolean(boundary);
  const dash = opsType ? layerStyle.dash : boundary === 'inferred' || boundary === 'possible' ? '2 3' : async ? '6 4' : undefined;
  const emphasized = Boolean(dataColor || boundary);
  const tooltip = [r ? relationSummary(r) : '', boundary ? `${BOUNDARY_LABEL[boundary]}${mark?.reason ? ` (${mark.reason})` : ''}` : ''].filter(Boolean).join('\n');
  const showLabel = Boolean(label || shield || mark?.dataClass);

  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{
        stroke: selected ? 'var(--text)' : opsType ? layerStyle.color : dataColor ?? (boundary ? 'var(--text)' : 'var(--text-muted)'),
        strokeWidth: opsType ? (selected ? Math.max(2, layerStyle.width) : layerStyle.width) : selected || emphasized ? 2 : 1.25,
        strokeDasharray: dash,
        opacity: data?.dimmed ? 0.18 : 1,
      }} />
      {showLabel && (
        <EdgeLabelRenderer>
          <div className="nodrag nopan" data-testid="aa-edge-label" data-relation-type={r?.type} title={tooltip || undefined}
            data-boundary={boundary} data-data-class={mark?.dataClass} data-dimmed={data?.dimmed ? 'true' : undefined}
            style={{
              position: 'absolute', transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y + spot.dy}px)`, pointerEvents: 'all',
              padding: `${LABEL_BOX.padY}px ${LABEL_BOX.padX}px`, boxSizing: 'border-box', width: 'max-content', maxWidth: LABEL_BOX.maxWidth, lineHeight: `${LABEL_BOX.line}px`, textAlign: 'center', overflowWrap: 'anywhere', borderRadius: 4, fontSize: 12, fontFamily: 'var(--font-mono)',
              background: 'var(--surface)', color: selected ? 'var(--text)' : 'var(--text-secondary)',
              borderStyle: 'solid', borderWidth: 1, borderColor: selected ? 'var(--border-strong)' : dataColor ?? 'var(--border)',
              display: 'flex', gap: 4, alignItems: 'center', opacity: data?.dimmed ? 0.25 : 1,
            }}>
            {shield && <span aria-label={BOUNDARY_LABEL[boundary!]}><Icon name="shield" size={12} />{boundary === 'possible' ? '?' : ''}</span>}
            {label && <span>{label}</span>}
            {mark?.dataClass && dataColor && <span style={{ color: dataColor }}>{mark.dataClass}</span>}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
