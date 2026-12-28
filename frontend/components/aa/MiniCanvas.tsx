'use client';

// 읽기 전용 미니 캔버스 (Overview, Mermaid 가져오기 미리보기). 모델을 바꾸지 않는다.
// 좌표 계산은 lib/aa/overview.ts miniCanvasLayout.
import { NODE_LINE, nameLines, subLines, textWidth } from '@/lib/aa/diagram-geometry';
import type { MiniCanvas as Layout, MiniBox } from '@/lib/aa/overview';

export default function MiniCanvas({ layout, height = 300, highlight, modified, removed, label = 'Logical View 미리보기', testId = 'aa-mini-canvas' }: {
  layout: Layout;
  height?: number;
  /** 강조할 노드 ID (가져오기로 새로 생길 노드·그룹) */
  highlight?: Set<string>;
  /** 바뀐 노드 ID (Version Compare, 주황) */
  modified?: Set<string>;
  /** 지운 상자와 선 ID (Version Compare, 빨간 점선) */
  removed?: Set<string>;
  label?: string;
  testId?: string;
}) {
  const { x, y, w, h } = layout.viewBox;
  const isNew = (id: string) => Boolean(highlight?.has(id));
  const isGone = (id: string) => Boolean(removed?.has(id));
  const isMod = (id: string) => !isNew(id) && Boolean(modified?.has(id));
  return (
    <svg role="img" aria-label={label} data-testid={testId} viewBox={`${x} ${y} ${w} ${h}`}
      style={{ width: '100%', height, background: 'var(--bg)', borderRadius: 8, border: '1px solid var(--border)' }}
      preserveAspectRatio="xMidYMid meet">
      <defs>
        <marker id="aa-mini-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-secondary)" />
        </marker>
      </defs>
      {layout.boxes.filter((b) => b.kind === 'group').map((b) => (
        <g key={b.id}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={8} fill="color-mix(in srgb, var(--text) 4%, transparent)"
            stroke={isGone(b.id) ? 'var(--danger)' : isNew(b.id) ? 'var(--success)' : isMod(b.id) ? 'var(--warning)' : 'var(--border-strong)'} strokeDasharray="6 4"
            data-tone={isGone(b.id) ? 'removed' : isNew(b.id) ? 'added' : isMod(b.id) ? 'modified' : undefined} />
          <text x={b.x + 10} y={b.y + 18} fontSize={12} fill="var(--text)">{b.label}</text>
        </g>
      ))}
      {layout.lines.map((l) => (
        <g key={l.id}>
          <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={isGone(l.id) ? 'var(--danger)' : 'var(--text-secondary)'} strokeDasharray={isGone(l.id) ? '6 4' : undefined} strokeWidth={1.5} markerEnd="url(#aa-mini-arrow)" data-tone={isGone(l.id) ? 'removed' : undefined} />
        </g>
      ))}
      {layout.boxes.filter((b) => b.kind !== 'group').map((b) => (
        <g key={b.id}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={8}
            fill={b.kind === 'note' ? 'color-mix(in srgb, var(--warning) 12%, var(--surface))' : 'var(--surface)'}
            strokeDasharray={isGone(b.id) ? '6 4' : undefined}
            stroke={isGone(b.id) ? 'var(--danger)' : isNew(b.id) ? 'var(--success)' : isMod(b.id) ? 'var(--warning)' : b.kind === 'note' ? 'var(--warning)' : 'var(--border-strong)'}
            strokeWidth={isGone(b.id) || isNew(b.id) || isMod(b.id) ? 2 : 1} data-tone={isGone(b.id) ? 'removed' : isNew(b.id) ? 'added' : isMod(b.id) ? 'modified' : undefined} />
          <BoxText box={b} />
        </g>
      ))}
      {layout.lines.map((l) => l.label && l.labelX !== undefined && l.labelY !== undefined && (
        <g key={l.id}>
          <rect x={l.labelX - textWidth(l.label, 10) / 2 - 4} y={l.labelY - 7} width={textWidth(l.label, 10) + 8} height={14} rx={3} fill="var(--bg)" />
          <text x={l.labelX} y={l.labelY + 3.5} fontSize={10} textAnchor="middle" fill="var(--text-secondary)">{l.label}</text>
        </g>
      ))}
    </svg>
  );
}

function BoxText({ box: b }: { box: MiniBox }) {
  if (b.kind === 'note') return <text x={b.x + 12} y={b.y + 24} fontSize={13} fontWeight={600} fill="var(--text)">{clip(b.label, 20)}</text>;
  const names = nameLines(b.label), subs = b.sub ? subLines(b.sub) : [];
  const subTop = b.y + 11 + names.length * NODE_LINE.name + NODE_LINE.gap;
  return (
    <>
      <text fontSize={13} fontWeight={600} fill="var(--text)">{names.map((line, i) => <tspan key={i} x={b.x + 12} y={b.y + 24 + i * NODE_LINE.name}>{line}{i < names.length - 1 ? ' ' : ''}</tspan>)}</text>
      <text fontSize={12} fill="var(--text-secondary)">{subs.map((line, i) => <tspan key={i} x={b.x + 12} y={subTop + 12 + i * NODE_LINE.sub}>{line}</tspan>)}</text>
      {b.aiSuggested && <text x={b.x + 12} y={subTop + subs.length * NODE_LINE.sub + NODE_LINE.gap + 12} fontSize={12} fill="var(--warning)">AI 제안</text>}
    </>
  );
}

function clip(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
