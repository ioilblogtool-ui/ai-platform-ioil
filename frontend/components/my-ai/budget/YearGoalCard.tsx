'use client';

// 연간 요약 탭: 누적 저축과 목표 대비 실적, 누적 추이
import type { SavingsProgress } from '@/lib/api';
import { compactWon, signedWon } from '@/lib/my-ai/budget-plan';
import { CumulativeChart } from './Charts';
import { st } from './style';

export default function YearGoalCard({ year, progress: p, balances, onSetGoal }: { year: number; progress: SavingsProgress; balances: number[]; onSetGoal: () => void }) {
  const left = 12 - p.through;
  const items: { label: string; value: string; sub?: string; color?: string }[] = [
    { label: '연간 저축 목표', value: p.annual_amount === null ? '정하지 않음' : compactWon(p.annual_amount) },
    { label: '누적 저축액', value: p.through ? signedWon(p.saved) : '—', sub: p.through ? `1~${p.through}월${p.provisional ? ` · ${p.through}월은 잠정` : ''}` : '아직 내역이 없습니다' },
    { label: '목표 달성률', value: p.achieved_rate === null || !p.through ? '—' : `${p.achieved_rate.toFixed(1)}%`, sub: p.annual_amount === null || !p.through ? undefined : p.saved >= p.annual_amount ? '목표를 채웠습니다' : `남은 금액 ${compactWon(p.annual_amount - p.saved)}` },
    { label: '계획 대비 실적', value: p.gap === null ? '—' : signedWon(p.gap), sub: p.planned === null || !p.through ? undefined : `${p.through}월까지 계획 ${compactWon(p.planned)}`, color: p.gap === null ? undefined : p.gap >= 0 ? 'var(--success)' : 'var(--danger)' },
    { label: '남은 월평균 필요 저축액', value: p.needed_per_month === null ? '—' : p.needed_per_month === 0 ? '목표 달성' : compactWon(p.needed_per_month), sub: p.needed_per_month === null ? undefined : `남은 ${left}개월` },
    { label: left ? '연말 예상 저축액' : '연간 저축액', value: p.forecast === null ? '—' : signedWon(p.forecast), sub: p.forecast === null || !left ? undefined : '지금까지의 월평균이 이어질 때' },
  ];
  return (
    <section style={st.card} aria-label="연간 저축 목표">
      <div style={st.head}>{year}년 저축 목표<button className="ui-btn ui-btn-sm" onClick={onSetGoal}>{p.annual_amount === null ? '목표 정하기' : '목표 바꾸기'}</button></div>
      <div className="ui-cols-3" style={{ gap: 16, marginBottom: 20 }}>
        {items.map((i) => (
          <div key={i.label} style={{ minWidth: 0 }}>
            <div style={st.label}>{i.label}</div>
            <div style={{ ...st.value, color: i.color ?? 'var(--text)' }}>{i.value}</div>
            {i.sub && <div style={st.note}>{i.sub}</div>}
          </div>
        ))}
      </div>
      {(p.through > 0 || p.targets) && <CumulativeChart year={year} balances={balances} targets={p.targets} through={p.through} />}
      <div style={{ ...st.note, marginTop: 10 }}>저축은 수입에서 지출을 뺀 저축 가능액입니다. 앞날로 적은 내역은 실적에 넣지 않습니다.</div>
    </section>
  );
}
