'use client';

// 월별 탭 위쪽: 이 달의 저축 목표와 핵심 분석, 카테고리 예산. 숫자는 서버가 계산한다 (AI 호출 없음)
import Icon from '@/components/Icon';
import type { BudgetInsight, BudgetOverview, CategoryBudgetStatus } from '@/lib/api';
import { compactWon } from '@/lib/my-ai/budget-plan';
import CategoryDot from './CategoryDot';
import { st } from './style';

const TONE: Record<BudgetInsight['tone'], { icon: string; color: string }> = {
  good:  { icon: 'check', color: 'var(--success)' },
  bad:   { icon: 'alert', color: 'var(--danger)' },
  check: { icon: 'alert', color: 'var(--warning)' },
  same:  { icon: 'check', color: 'var(--text-muted)' },
};

export function MonthGoal({ month, overview, onSetGoal, onOpenReport }: { month: number; overview: BudgetOverview; onSetGoal: () => void; onOpenReport: () => void }) {
  const { target, composition, insights, provisional } = overview;
  const { income, expense, saving, fixed, variable } = composition;
  const empty = !income && !expense;
  const rate = target ? (saving / target) * 100 : null;
  // 지출이 수입보다 많으면 지출을 100%로 본다
  const whole = Math.max(income, expense, 1);
  const parts = [
    { label: '저축', amount: Math.max(saving, 0), color: 'var(--text)' },
    { label: '고정비', amount: fixed, color: 'color-mix(in srgb, var(--text) 45%, var(--surface))' },
    { label: '변동비', amount: variable, color: 'color-mix(in srgb, var(--text) 18%, var(--surface))' },
  ];

  return (
    <div className="ui-cols-2" style={{ gap: 14 }}>
      <section style={st.card} aria-label="월간 저축 목표">
        <div style={st.head}>
          <span>{month}월 저축 목표{provisional && !empty ? ' (잠정)' : ''}</span>
          <button className="ui-btn ui-btn-sm" onClick={onSetGoal}>{target === null ? '목표 정하기' : '목표 바꾸기'}</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 28, fontWeight: 600, color: saving < 0 ? 'var(--danger)' : 'var(--text)' }}>{saving < 0 ? '−' : ''}{compactWon(saving)}</span>
          {target !== null && <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>/ {compactWon(target)}</span>}
          {rate !== null && <span style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 600, color: rate >= 100 ? 'var(--success)' : 'var(--text)' }}>{rate.toFixed(1)}% 달성</span>}
        </div>
        {target !== null && (
          <>
            <div style={{ ...st.track, margin: '10px 0 6px' }}><div style={{ height: '100%', width: `${Math.min(Math.max(rate ?? 0, 0), 100)}%`, background: rate !== null && rate >= 100 ? 'var(--success)' : 'var(--text)' }} /></div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{saving >= target ? (saving === target ? '목표를 채웠습니다' : `목표보다 ${compactWon(saving - target)} 더 모았습니다`) : `목표까지 ${compactWon(target - saving)} 남음`}</div>
          </>
        )}
        {!empty && (
          <div style={{ marginTop: 16 }}>
            <div style={st.label}>수입·지출 구성</div>
            <div style={{ display: 'flex', height: 12, borderRadius: 4, overflow: 'hidden', background: 'var(--surface-raised)' }}>
              {parts.map((p) => <div key={p.label} style={{ width: `${(p.amount / whole) * 100}%`, background: p.color }} />)}
            </div>
            <div style={{ ...st.legend, marginTop: 8 }}>
              {parts.map((p) => (
                <span key={p.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: p.color, border: '1px solid var(--border)' }} />
                  {p.label} {Math.round((p.amount / whole) * 100)}% · {compactWon(p.amount)}
                </span>
              ))}
            </div>
          </div>
        )}
        <div style={{ ...st.note, marginTop: 12 }}>저축은 수입에서 지출을 뺀 저축 가능액이며, 실제로 적립한 금액은 아닙니다. 고정비는 직전 두 달에도 있던 지출과 고정비 적용으로 넣은 지출입니다.</div>
      </section>

      <section style={st.card} aria-label="핵심 분석">
        <div style={st.head}>핵심 분석<button className="ui-btn ui-btn-sm" onClick={onOpenReport}>AI 리포트 보기</button></div>
        {insights.length === 0
          ? <div style={{ ...st.note, padding: '16px 0' }}>{empty ? '내역을 입력하면 전월 대비 변화, 예산 초과, 빠진 지출을 알려 드립니다.' : '전월과 견줄 내역이 없습니다.'}</div>
          : <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {insights.map((item) => (
                <li key={item.kind} style={{ display: 'flex', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)', fontSize: 14, lineHeight: 1.6, color: 'var(--text)' }}>
                  <span style={{ color: TONE[item.tone].color, flex: 'none' }}><Icon name={TONE[item.tone].icon} /></span>{item.text}
                </li>
              ))}
            </ul>}
      </section>
    </div>
  );
}

export function CategoryBudgets({ categories, onSetBudget }: { categories: CategoryBudgetStatus[]; onSetBudget: () => void }) {
  const rows = categories.filter((c) => c.spent > 0 || c.budget);
  return (
    <section style={st.card} aria-label="예산 대비 지출">
      <div style={st.head}>예산 대비 지출<button className="ui-btn ui-btn-sm" onClick={onSetBudget}>예산 정하기</button></div>
      {rows.length === 0 ? <div style={{ ...st.note, textAlign: 'center', padding: '16px 0' }}>지출과 예산이 없습니다.</div> : rows.map((c) => {
        const rate = c.budget ? (c.spent / c.budget) * 100 : null;
        const over = c.budget !== null && c.spent > c.budget;
        return (
          <div key={c.category} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12, marginBottom: 4 }}>
              <span style={{ color: 'var(--text)' }}><CategoryDot category={c.category} />{c.category}{c.source === 'fixed' && <span style={{ color: 'var(--text-muted)' }}> · 고정비 기준</span>}</span>
              <span style={{ color: over ? 'var(--danger)' : 'var(--text-muted)', fontWeight: over ? 600 : 400 }}>
                {compactWon(c.spent)}{c.budget === null ? ' · 예산 없음' : ` / ${compactWon(c.budget)}${rate === null ? '' : ` · ${Math.round(rate)}%`}${over ? ` · ${compactWon(c.spent - c.budget)} 초과` : ''}`}
              </span>
            </div>
            {c.budget !== null && <div style={{ ...st.track, height: 6 }}><div style={{ height: '100%', width: `${over ? 100 : Math.min(rate ?? 0, 100)}%`, background: over ? 'var(--danger)' : 'var(--text)' }} /></div>}
          </div>
        );
      })}
    </section>
  );
}
