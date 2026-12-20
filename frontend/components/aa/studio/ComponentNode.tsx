'use client';

// 캔버스 컴포넌트 노드 (04 §6.4). 테두리는 네 면 longhand로만 — 혼용 시 React 재렌더 경고 (Step 0 스파이크 발견 1)
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { AaComponentFlowNode } from '@/lib/aa/graph-mapper';
import { CATEGORY_COLOR, TYPE_FALLBACK } from './palette-meta';
import { useComponentNoteCounts } from './StudioNotes';
import Icon from '@/components/Icon';

export default function ComponentNode({ data, selected }: NodeProps<AaComponentFlowNode>) {
  const notes = useComponentNoteCounts(data.componentId);
  const meta = TYPE_FALLBACK[data.type] ?? { icon: 'component', category: 'application' };
  const color = CATEGORY_COLOR[meta.category] ?? 'var(--text-muted)';
  const edge = selected ? 'var(--text)' : data.warning ? 'var(--warning)' : 'var(--border-strong)';
  const handle: React.CSSProperties = { width: 8, height: 8, background: 'var(--action)', borderStyle: 'solid', borderWidth: 2, borderColor: 'var(--border)' };

  return (
    <div data-testid="aa-node" data-dimmed={data.dimmed ? 'true' : undefined} title={data.warning} data-warning={data.warning ? 'V11' : undefined} style={{
      width: 168, minHeight: 56, boxSizing: 'border-box', padding: '10px 12px', borderRadius: 8, background: 'var(--surface)',
      borderStyle: 'solid', borderWidth: 1,
      borderTopColor: edge, borderRightColor: edge, borderBottomColor: edge, borderLeftColor: edge,
      boxShadow: selected ? '0 0 0 1px var(--text)' : 'none',
      color: 'var(--text)', fontSize: 13, position: 'relative', opacity: data.dimmed ? 0.28 : 1,
    }}>
      <Handle type="target" position={Position.Left} style={handle} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        <Icon name={meta.icon} color={color} />{data.name}
      </div>
      <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 3 }}>{data.technology || data.type}</div>
      {data.multiAz && <div style={{ color: 'var(--info)', fontSize: 12, marginTop: 3 }}>Multi-AZ</div>}
      {data.warning && <div style={{ color: 'var(--warning)', fontSize: 12, marginTop: 3 }}><Icon name="alert" /> {data.warning}</div>}
      {data.sharedViews && <span data-testid="aa-node-shared" title={`다른 View에도 있는 컴포넌트 (${data.sharedViews}곳)`} aria-label={`참조 노드 · ${data.sharedViews}개 View`}
        style={{ position: 'absolute', right: 6, bottom: 4, fontSize: 12, color: 'var(--text)' }}><Icon name="copy" size={12} /></span>}
      {notes && <div data-testid="aa-node-notes" style={{ fontSize: 12, marginTop: 3, color: 'var(--text)' }}>
        <span aria-label={`노트 ${notes.total}개`}><Icon name="note" /> {notes.total}</span>
        {notes.openQuestions > 0 && <span aria-label={`열린 질문 ${notes.openQuestions}개`}> · ?{notes.openQuestions}</span>}
      </div>}
      <Handle type="source" position={Position.Right} style={handle} />
    </div>
  );
}
