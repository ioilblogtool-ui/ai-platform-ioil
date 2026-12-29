import { BASES } from '@/lib/aa/basis';
import type { Basis } from '@/lib/aa/architecture-types';

/** 추정·확인 필요 표시. 위 테두리에 걸쳐 두어 노드 크기와 글자 자리가 바뀌지 않는다 (장애 영향 표시는 오른쪽) */
export default function BasisChip({ basis }: { basis: Basis }) {
  const { label, hint } = BASES.find((b) => b.key === basis)!;
  return <span data-testid="aa-node-basis" data-basis={basis} title={hint} style={{
    position: 'absolute', left: 10, top: -11, zIndex: 1, padding: '0 8px', fontSize: 12, lineHeight: '18px', whiteSpace: 'nowrap',
    color: basis === 'check' ? 'var(--warning)' : 'var(--text-secondary)', background: 'var(--surface)', borderStyle: 'solid', borderWidth: 1, borderColor: 'var(--border-strong)', borderRadius: 8,
  }}>{label}</span>;
}
