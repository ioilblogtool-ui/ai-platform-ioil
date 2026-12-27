'use client';

// 가계부 차트: 월별 수입·지출·저축, 연간 누적 저축과 목표선
import { chartRange, compactWon, cumulative, signedWon } from '@/lib/my-ai/budget-plan';
import { st } from './style';

const W = 720, H = 170, LEFT = 64, RIGHT = 12, TOP = 10, BOTTOM = 26;
const axisWon = (n: number) => (n < 0 ? `−${compactWon(n)}` : compactWon(n)).replace('원', '');

function scaleOf(values: number[]) {
  const { min, max } = chartRange(values);
  return { min, max, y: (v: number) => TOP + (1 - (v - min) / (max - min)) * H };
}

function Axis({ min, max, y }: ReturnType<typeof scaleOf>) {
  const ticks = [...new Set([min, 0, max / 2, max])];
  return <>{ticks.map((v) => (
    <g key={v}>
      <line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--border-strong)' : 'var(--border)'} />
      <text x={LEFT - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--text-muted)">{axisWon(v)}</text>
    </g>
  ))}</>;
}

function Legend({ items }: { items: { label: string; color: string; line?: boolean; dashed?: boolean }[] }) {
  return (
    <div style={st.legend}>
      {items.map(({ label, color, line, dashed }) => (
        <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={line ? { width: 14, borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}` } : { width: 10, height: 10, borderRadius: 2, background: color }} />
          {label}
        </span>
      ))}
    </div>
  );
}

export type TrendRow = { label: string; name: string; income: number; expense: number; balance: number };

/** 월별 수입·지출 막대와 저축 선. 내역이 없는 달에서는 선을 끊는다 */
export function TrendCard({ title, rows }: { title: string; rows: TrendRow[] }) {
  const scale = scaleOf(rows.flatMap((r) => [r.income, r.expense, r.balance]));
  const { y } = scale;
  const step = (W - LEFT - RIGHT) / rows.length;
  const bar = Math.min(14, step / 3);
  const x = (i: number) => LEFT + step * i + step / 2;
  const has = (r: TrendRow) => r.income > 0 || r.expense > 0;
  const path = rows.map((r, i) => (has(r) ? `${i && has(rows[i - 1]) ? 'L' : 'M'}${x(i)},${y(r.balance)}` : '')).join('');
  return (
    <div style={st.card}>
      <div style={st.head}>{title}<Legend items={[{ label: '수입', color: 'var(--success)' }, { label: '지출', color: 'var(--danger)' }, { label: '저축(수입−지출)', color: 'var(--text)', line: true }]} /></div>
      <div style={st.scroll}>
        <svg role="img" aria-label={title} viewBox={`0 0 ${W} ${TOP + H + BOTTOM}`} style={{ display: 'block', width: '100%', minWidth: 560 }}>
          <Axis {...scale} />
          {rows.map((r, i) => (
            <g key={r.name}>
              <title>{`${r.name}\n수입 ${compactWon(r.income)}\n지출 ${compactWon(r.expense)}\n저축 ${signedWon(r.balance)}`}</title>
              <rect x={LEFT + step * i} y={TOP} width={step} height={H + BOTTOM} fill="transparent" />
              <rect x={x(i) - bar - 1} y={y(r.income)} width={bar} height={y(0) - y(r.income)} rx={2} fill="var(--success)" />
              <rect x={x(i) + 1} y={y(r.expense)} width={bar} height={y(0) - y(r.expense)} rx={2} fill="var(--danger)" />
              <text x={x(i)} y={TOP + H + 18} textAnchor="middle" fontSize={12} fill="var(--text-muted)">{r.label}</text>
            </g>
          ))}
          <g pointerEvents="none">
            <path d={path} fill="none" stroke="var(--text)" strokeWidth={2} />
            {rows.map((r, i) => has(r) && <circle key={r.name} cx={x(i)} cy={y(r.balance)} r={3} fill="var(--surface)" stroke="var(--text)" strokeWidth={2} />)}
          </g>
        </svg>
      </div>
    </div>
  );
}

/** 누적 저축 실적선과 목표선. 실적은 through월까지만 그린다 */
export function CumulativeChart({ year, balances, targets, through }: { year: number; balances: number[]; targets: number[] | null; through: number }) {
  const actual = cumulative(balances.slice(0, through));
  const plan = targets ? cumulative(targets) : [];
  const scale = scaleOf([...actual, ...plan]);
  const { y } = scale;
  const step = (W - LEFT - RIGHT) / 12;
  const x = (i: number) => LEFT + step * i + step / 2;
  const line = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  return (
    <>
      <div style={{ ...st.head, marginBottom: 8 }}>
        누적 저축 추이
        <Legend items={[{ label: '실적', color: 'var(--text)', line: true }, ...(targets ? [{ label: '목표', color: 'var(--text-muted)', line: true, dashed: true }] : [])]} />
      </div>
      <div style={st.scroll}>
        <svg role="img" aria-label={`${year}년 누적 저축 추이`} viewBox={`0 0 ${W} ${TOP + H + BOTTOM}`} style={{ display: 'block', width: '100%', minWidth: 560 }}>
          <Axis {...scale} />
          {plan.length > 0 && <path d={line(plan)} fill="none" stroke="var(--text-muted)" strokeWidth={2} strokeDasharray="6 4" />}
          <path d={line(actual)} fill="none" stroke="var(--text)" strokeWidth={2.5} />
          {actual.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3} fill="var(--surface)" stroke="var(--text)" strokeWidth={2} />)}
          {Array.from({ length: 12 }, (_, i) => (
            <g key={i}>
              <title>{[`${year}년 ${i + 1}월까지`, i < through && `실적 ${signedWon(actual[i])}`, targets && `목표 ${compactWon(plan[i])}`, targets && i < through && `차이 ${signedWon(actual[i] - plan[i])}`].filter(Boolean).join('\n')}</title>
              <rect x={LEFT + step * i} y={TOP} width={step} height={H + BOTTOM} fill="transparent" />
              <text x={x(i)} y={TOP + H + 18} textAnchor="middle" fontSize={12} fill="var(--text-muted)">{i + 1}월</text>
            </g>
          ))}
        </svg>
      </div>
    </>
  );
}
