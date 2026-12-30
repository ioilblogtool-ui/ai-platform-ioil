'use client';

// 배치안의 컨테이너 컴포넌트 노드 (Sprint 7 · 04 §6.10): 환경·구역·플랫폼·VM.
// 그룹처럼 자식을 담고 크기를 바꾸지만, 속성이 있는 컴포넌트다(Inspector에서 편집). 구역은 신뢰 구역 색.
// 테두리는 longhand로만 (Sprint 1 Step 0 발견 1)
import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react';
import type { AaContainerFlowNode } from '@/lib/aa/graph-mapper';
import { textWidth } from '@/lib/aa/diagram-geometry';
import { GROUP_MIN_SIZE } from '@/lib/aa/model-ops';
import Icon from '@/components/Icon';
import BasisChip from './BasisChip';
import ImpactChip from './ImpactChip';
import { useStudio } from '@/lib/aa/studio-store';
import { useViewer } from './viewer-context';
import { containerKind, containerLook, typeMeta } from './palette-meta';

export default function ContainerNode({ data, selected, width }: NodeProps<AaContainerFlowNode>) {
  const viewer = useViewer();
  const registry = useStudio((s) => s.registry);
  const meta = typeMeta(data.type, viewer?.registry ?? registry);
  const { color, border: tone, dashed, borderWidth, fill } = containerLook(data, meta.category);
  const border = selected ? 'var(--text)' : tone;
  const isZone = data.type === 'dep.zone' || data.type === 'dep.environment';
  const handle: React.CSSProperties = { width: 8, height: 8, background: 'var(--action)', borderStyle: 'solid', borderWidth: 2, borderColor: 'var(--border)' };

  const kind = data.brief ? '' : containerKind(data);
  // 합계는 제목줄 오른쪽에. 이름과 함께 들어갈 자리가 없으면 상자 아래쪽에 둔다
  const totalOnTop = Boolean(data.summary) && textWidth(`${data.name}${kind}${data.summary}`, 12) + 70 <= (width ?? 0);
  const total = data.summary && <span data-testid="aa-container-total" title={data.summary} style={{
    fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-secondary)',
    ...(totalOnTop ? { marginLeft: 'auto', flexShrink: 0 } : { position: 'absolute', left: 10, right: 10, bottom: 4 }),
  }}>{data.summary}</span>;

  return (
    <div data-testid="aa-container" data-type={data.type} style={{
      width: '100%', height: '100%', boxSizing: 'border-box', borderRadius: 8,
      background: `color-mix(in srgb, ${fill.color} ${fill.percent}%, transparent)`,
      borderStyle: dashed ? 'dashed' : 'solid', borderWidth,
      borderTopColor: border, borderRightColor: border, borderBottomColor: border, borderLeftColor: border,
    }}>
      <NodeResizer isVisible={selected && !viewer} minWidth={GROUP_MIN_SIZE} minHeight={GROUP_MIN_SIZE} color="var(--text)"
        handleStyle={{ width: 8, height: 8, borderRadius: 2 }} />
      {/* 플랫폼·VM은 LB 등과 연결될 수 있다 */}
      {!isZone && <Handle type="target" position={Position.Left} style={handle} />}
      <div style={{ position: 'absolute', top: 6, left: 10, right: 10, display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden' }}>
        <Icon name={meta.icon} color={color} />
        <b title={data.name} style={{ color: 'var(--text)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{data.name}</b>
        <span style={{ color: 'var(--text-muted)', flexShrink: 100, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {kind}
        </span>
        {totalOnTop && total}
      </div>
      {!totalOnTop && total}
      {data.basis && <BasisChip basis={data.basis} />}
      {data.impact && <ImpactChip level={data.impact} />}
      {!isZone && <Handle type="source" position={Position.Right} style={handle} />}
      {data.sharedViews && <span data-testid="aa-node-shared" title={`다른 View에도 있는 컴포넌트 (${data.sharedViews}곳)`} aria-label={`참조 노드 · ${data.sharedViews}개 View`}
        style={{ position: 'absolute', right: 8, bottom: 6, fontSize: 12, color: 'var(--text)' }}><Icon name="copy" size={12} /></span>}
    </div>
  );
}
