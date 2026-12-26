import { IMPACT_LEVELS, type ImpactLevel } from '@/lib/aa/failure-impact';

/** 장애 영향 표시. 위 테두리에 걸쳐 두어 노드 크기와 글자 자리가 바뀌지 않는다 */
export default function ImpactChip({ level }: { level: ImpactLevel }) {
  const { label, color } = IMPACT_LEVELS.find((l) => l.key === level)!;
  return <span data-testid="aa-node-impact" data-level={level} style={{
    position: 'absolute', right: 10, top: -11, zIndex: 1, padding: '0 8px', fontSize: 12, lineHeight: '18px', fontWeight: 600, whiteSpace: 'nowrap',
    color, background: 'var(--surface)', borderStyle: 'solid', borderWidth: 1, borderColor: color, borderRadius: 8,
  }}>{label}</span>;
}
