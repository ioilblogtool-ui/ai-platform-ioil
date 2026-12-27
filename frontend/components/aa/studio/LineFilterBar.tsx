'use client';

// 연결선 켜고 끄기: 호출의 용도(업무·데이터·인증)와 운영 설계 레이어 (Sprint 11 · OPS-02·06 · 04 §6.10.1).
// 고를 것이 있는 View에서만 보인다. 토글 상태는 저장하지 않는다(화면 상태).
import type { ArchitectureModel, RelationPurpose } from '@/lib/aa/architecture-types';
import { LAYER_STYLE, RELATION_LAYERS, isOpsRelationType } from '@/lib/aa/ops-relations';
import { RELATION_PURPOSES, type LineKey } from '@/lib/aa/relation-purpose';

export function hasOpsContent(model: ArchitectureModel, viewId: string): boolean {
  const view = model.views.find((v) => v.id === viewId);
  if (view?.kind !== 'deployment') return false;
  return view.nodes.some((n) => n.componentId && model.components[n.componentId]?.layer === 'ops')
    || view.edges.some((e) => isOpsRelationType(model.relations[e.relationId]?.type));
}

const label = { display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' } as const;

/** 용도별 체크 상자. 내보내기 창에서도 쓴다 */
export function PurposeToggles({ counts, hidden, onToggle, testId }: {
  counts: ReadonlyMap<RelationPurpose, number>; hidden: ReadonlySet<LineKey>; onToggle: (key: LineKey) => void; testId: string;
}) {
  return RELATION_PURPOSES.filter(({ key }) => counts.has(key)).map(({ key, label: name }) => (
    <label key={key} style={label}>
      <input type="checkbox" checked={!hidden.has(key)} onChange={() => onToggle(key)} data-testid={`${testId}-${key}`} />
      {name} {counts.get(key)}
    </label>
  ));
}

export default function LineFilterBar({ layers, purposes, hidden, hiddenCount, onToggle }: {
  layers: boolean; purposes: ReadonlyMap<RelationPurpose, number> | null; hidden: ReadonlySet<LineKey>; hiddenCount: number; onToggle: (key: LineKey) => void;
}) {
  return (
    <div data-testid="aa-line-filter" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '4px 14px', fontSize: 12, color: 'var(--text-secondary)', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
      {purposes && <div role="group" aria-label="연결선 용도" data-testid="aa-purpose-filter" style={{ display: 'flex', gap: 14 }}>
        <span title="관계에 용도를 적지 않았으면 양 끝의 유형과 이름으로 정합니다. 관계를 고르면 바꿀 수 있습니다.">연결선</span>
        <PurposeToggles counts={purposes} hidden={hidden} onToggle={onToggle} testId="aa-purpose" />
      </div>}
      {layers && <div role="group" aria-label="운영 설계 레이어" data-testid="aa-ops-layers" style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        <span>레이어</span>
        {RELATION_LAYERS.map(({ key, label: name }) => {
          const st = LAYER_STYLE[key];
          return (
            <label key={key} style={label}>
              <input type="checkbox" checked={!hidden.has(key)} onChange={() => onToggle(key)} data-testid={`aa-ops-layer-${key}`} />
              <svg width="22" height="6" aria-hidden="true">
                <line x1="0" y1="3" x2="22" y2="3" stroke={st.color} strokeWidth={st.width} strokeDasharray={st.dash} />
              </svg>
              {name}
            </label>
          );
        })}
      </div>}
      {hiddenCount > 0 && <span role="status" data-testid="aa-hidden-lines" style={{ color: 'var(--warning)' }}>연결선 {hiddenCount}개를 숨겼습니다</span>}
    </div>
  );
}
