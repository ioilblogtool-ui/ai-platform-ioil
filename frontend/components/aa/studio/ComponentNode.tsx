'use client';

// 캔버스 컴포넌트 노드 (04 §6.4). 테두리는 네 면 longhand로만 — 혼용 시 React 재렌더 경고 (Step 0 스파이크 발견 1)
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { AaComponentFlowNode } from '@/lib/aa/graph-mapper';
import { NODE_LINE, NODE_WIDTH } from '@/lib/aa/diagram-geometry';
import { useStudio } from '@/lib/aa/studio-store';
import { CATEGORY_COLOR, typeMeta } from './palette-meta';
import { useComponentNoteCounts } from './StudioNotes';
import { useViewer } from './viewer-context';
import Icon from '@/components/Icon';
import BasisChip from './BasisChip';
import ImpactChip from './ImpactChip';

const chip: React.CSSProperties = { position: 'absolute', left: 10, bottom: -15, height: 20, padding: '0 8px', fontSize: 12, zIndex: 1 };

export default function ComponentNode({ data, selected }: NodeProps<AaComponentFlowNode>) {
  const notes = useComponentNoteCounts(data.componentId);
  const viewer = useViewer();
  const registry = useStudio((s) => s.registry);
  const meta = typeMeta(data.type, viewer?.registry ?? registry);
  const color = CATEGORY_COLOR[meta.category] ?? 'var(--text-muted)';
  const edge = selected ? 'var(--text)' : data.warning ? 'var(--warning)' : 'var(--border-strong)';
  const handle: React.CSSProperties = { width: 8, height: 8, background: 'var(--action)', borderStyle: 'solid', borderWidth: 2, borderColor: 'var(--border)' };

  return (
    <div data-testid="aa-node" data-dimmed={data.dimmed ? 'true' : undefined} title={data.warning} data-warning={data.warning ? 'V11' : undefined} style={{
      width: NODE_WIDTH, minHeight: 56, boxSizing: 'border-box', padding: '10px 12px', borderRadius: 8, background: 'var(--surface)',
      borderStyle: data.outside ? 'dashed' : 'solid', borderWidth: 1,
      borderTopColor: edge, borderRightColor: edge, borderBottomColor: edge, borderLeftColor: edge,
      boxShadow: selected ? '0 0 0 1px var(--text)' : 'none',
      color: 'var(--text)', fontSize: 13, position: 'relative', opacity: data.dimmed ? 0.28 : 1,
    }}>
      <Handle type="target" position={Position.Left} style={handle} />
      {data.basis && <BasisChip basis={data.basis} />}
      {data.impact && <ImpactChip level={data.impact} />}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontWeight: 600, lineHeight: `${NODE_LINE.name}px` }}>
        <Icon name={meta.icon} color={color} style={{ flexShrink: 0, marginTop: 1 }} />
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{data.name}</span>
      </div>
      {!data.brief && <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: NODE_LINE.gap, lineHeight: `${NODE_LINE.sub}px`, overflowWrap: 'anywhere' }}>{data.technology || data.type}</div>}
      {data.aiSuggested && <div data-testid="aa-node-ai" title="AI가 제안한 구성요소입니다" style={{ color: 'var(--warning)', fontSize: 12, marginTop: NODE_LINE.gap, lineHeight: `${NODE_LINE.sub}px` }}><Icon name="sparkles" size={12} /> AI 제안</div>}
      {data.specs?.map((line) => <div key={line} data-testid="aa-node-spec" style={{ color: 'var(--text)', fontSize: 12, marginTop: NODE_LINE.gap, lineHeight: `${NODE_LINE.sub}px`, overflowWrap: 'anywhere' }}>{line}</div>)}
      {data.warning && <div style={{ color: 'var(--warning)', fontSize: 12, marginTop: 3 }}><Icon name="alert" /> {data.warning}</div>}
      {data.sharedViews && <span data-testid="aa-node-shared" title={`다른 View에도 있는 컴포넌트 (${data.sharedViews}곳)`} aria-label={`참조 노드 · ${data.sharedViews}개 View`}
        style={{ position: 'absolute', right: 6, bottom: 4, fontSize: 12, color: 'var(--text)' }}><Icon name="copy" size={12} /></span>}
      {notes && <div data-testid="aa-node-notes" style={{ fontSize: 12, marginTop: 3, color: 'var(--text)' }}>
        <span aria-label={`노트 ${notes.total}개`}><Icon name="note" /> {notes.total}</span>
        {notes.openQuestions > 0 && <span aria-label={`열린 질문 ${notes.openQuestions}개`}> · ?{notes.openQuestions}</span>}
      </div>}
      {/* 아래 테두리에 걸쳐 두어 노드 크기와 글자 자리가 바뀌지 않는다 */}
      {data.innerCount !== undefined && <button className="ui-btn ui-btn-sm nodrag" data-testid="aa-node-detail" style={viewer ? { ...chip, pointerEvents: 'none' } : chip} tabIndex={viewer ? -1 : undefined} aria-label={`${data.name} 내부 구성 열기`}
        onClick={(e) => { e.stopPropagation(); useStudio.getState().openDetail(data.componentId); }}><Icon name="layers" size={12} /> 내부 {data.innerCount}</button>}
      {data.outside && <span data-testid="aa-node-outside" title="Logical에 있는 컴포넌트입니다. 이 내부 구성의 바깥입니다"
        style={{ ...chip, lineHeight: '18px', background: 'var(--surface)', borderStyle: 'dashed', borderWidth: 1, borderColor: 'var(--border-strong)', borderRadius: 8, color: 'var(--text-secondary)' }}>바깥</span>}
      <Handle type="source" position={Position.Right} style={handle} />
    </div>
  );
}
