'use client';

// 나만의 AI 홈의 추이 차트: 순자산(선), 월별 수입·지출(막대)과 저축 가능액(선)
import Link from 'next/link';
import { useWidth } from '@/hooks/useWidth';
import { shortWon, type MyHome } from '@/lib/my-ai/home';

const HEIGHT = 190;
const PAD = { left: 62, right: 12, top: 12, bottom: 26 };
const monthLabel = (month: string) => `${Number(month.slice(5))}월`;
const monthName = (month: string) => `${month.slice(0, 4)}년 ${monthLabel(month)}`;
const axisWon = (n: number) => (n ? shortWon(n).replace(/ ?원$/, '') : '0');
const card: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 20, minWidth: 0 };

function ChartCard({ title, href, legend, empty, children }: { title: string; href: string; legend?: React.ReactNode; empty?: string | false; children: React.ReactNode }) {
  return (
    <section aria-label={title} style={card}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 }}>{title}</h3>
        <Link href={href} className="ui-link">자세히</Link>
      </div>
      {empty ? <div style={{ padding: '56px 0', textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>{empty}</div> : children}
      {!empty && legend}
    </section>
  );
}

function Axis({ ticks, y, width }: { ticks: number[]; y: (v: number) => number; width: number }) {
  return <>{ticks.map((v) => (
    <g key={v}>
      <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--border-strong)' : 'var(--border)'} />
      <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--text-muted)">{axisWon(v)}</text>
    </g>
  ))}</>;
}

const scale = (min: number, max: number) => (v: number) => PAD.top + (1 - (v - min) / (max - min || 1)) * (HEIGHT - PAD.top - PAD.bottom);

/** 선의 높낮이가 보이도록 0이 아니라 가장 작은 값에서 시작한다. 스냅샷이 없는 달은 점 없이 이어 그린다 */
export function AssetTrend({ rows }: { rows: MyHome['trends']['assets'] }) {
  const { ref, width } = useWidth();
  const known = rows.flatMap((r, i) => (r.value === null ? [] : [{ i, month: r.month, value: r.value }]));
  const values = known.map((k) => k.value);
  const min = Math.min(...values), max = Math.max(...values);
  const y = scale(min, max);
  const slot = (width - PAD.left - PAD.right) / rows.length;
  const x = (i: number) => PAD.left + slot * (i + 0.5);
  const step = Math.max(1, Math.ceil(44 / slot));
  return (
    <ChartCard title="순자산 추이" href="/my-ai/assets" empty={known.length < 2 && '두 달 이상 스냅샷을 넣으면 추이가 나옵니다.'}>
      <div ref={ref} style={{ minHeight: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={`순자산 추이. ${known.map((k) => `${monthName(k.month)} ${shortWon(k.value)}`).join(', ')}`} style={{ display: 'block' }}>
            <Axis ticks={min === max ? [min] : [min, (min + max) / 2, max]} y={y} width={width} />
            <path d={known.map((k, n) => `${n ? 'L' : 'M'}${x(k.i)},${y(k.value)}`).join('')} fill="none" stroke="var(--text)" strokeWidth={2} strokeLinejoin="round" />
            {known.map((k) => (
              <g key={k.month}>
                <title>{`${monthName(k.month)}\n${shortWon(k.value)}`}</title>
                <rect x={x(k.i) - slot / 2} y={PAD.top} width={slot} height={HEIGHT - PAD.top} fill="transparent" />
                <circle cx={x(k.i)} cy={y(k.value)} r={3} fill="var(--surface)" stroke="var(--text)" strokeWidth={2} />
              </g>
            ))}
            {rows.map((r, i) => (rows.length - 1 - i) % step === 0 && (
              <text key={r.month} x={x(i)} y={HEIGHT - 8} textAnchor="middle" fontSize={12} fill="var(--text-muted)">{monthLabel(r.month)}</text>
            ))}
          </svg>
        )}
      </div>
    </ChartCard>
  );
}

const SERIES = [{ label: '수입', color: 'var(--success)' }, { label: '지출', color: 'var(--danger)' }, { label: '저축 가능액', color: 'var(--text)', line: true }];

/** 내역이 없는 달에서는 저축 선을 끊는다 */
export function BudgetTrend({ rows }: { rows: MyHome['trends']['budget'] }) {
  const { ref, width } = useWidth();
  const has = (r?: MyHome['trends']['budget'][number]) => !!r && (r.income > 0 || r.expense > 0);
  const values = rows.flatMap((r) => [r.income, r.expense, r.balance]);
  const min = Math.min(0, ...values), max = Math.max(1, ...values);
  const y = scale(min, max);
  const slot = (width - PAD.left - PAD.right) / rows.length;
  const x = (i: number) => PAD.left + slot * (i + 0.5);
  const bar = Math.min(16, slot / 3);
  const legend = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 8, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>
      {SERIES.map((s) => (
        <span key={s.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={s.line ? { width: 14, borderTop: `2px solid ${s.color}` } : { width: 10, height: 10, borderRadius: 2, background: s.color }} />{s.label}
        </span>
      ))}
    </div>
  );
  return (
    <ChartCard title="수입·지출·저축 추이" href="/my-ai/budget" legend={legend} empty={!rows.some(has) && '최근 여섯 달 동안 적은 내역이 없습니다.'}>
      <div ref={ref} style={{ minHeight: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" style={{ display: 'block' }}
            aria-label={`수입·지출·저축 추이. ${rows.filter(has).map((r) => `${monthName(r.month)} 수입 ${shortWon(r.income)}, 지출 ${shortWon(r.expense)}`).join('. ')}`}>
            <Axis ticks={[...new Set([min, 0, max / 2, max])]} y={y} width={width} />
            {rows.map((r, i) => (
              <g key={r.month}>
                <title>{`${monthName(r.month)}\n수입 ${shortWon(r.income)}\n지출 ${shortWon(r.expense)}\n저축 가능액 ${shortWon(r.balance)}`}</title>
                <rect x={x(i) - slot / 2} y={PAD.top} width={slot} height={HEIGHT - PAD.top} fill="transparent" />
                <rect x={x(i) - bar - 1} y={y(r.income)} width={bar} height={y(0) - y(r.income)} rx={2} fill="var(--success)" />
                <rect x={x(i) + 1} y={y(r.expense)} width={bar} height={y(0) - y(r.expense)} rx={2} fill="var(--danger)" />
                <text x={x(i)} y={HEIGHT - 8} textAnchor="middle" fontSize={12} fill="var(--text-muted)">{monthLabel(r.month)}</text>
              </g>
            ))}
            <g pointerEvents="none">
              <path d={rows.map((r, i) => (has(r) ? `${has(rows[i - 1]) ? 'L' : 'M'}${x(i)},${y(r.balance)}` : '')).join('')} fill="none" stroke="var(--text)" strokeWidth={2} />
              {rows.map((r, i) => has(r) && <circle key={r.month} cx={x(i)} cy={y(r.balance)} r={3} fill="var(--surface)" stroke="var(--text)" strokeWidth={2} />)}
            </g>
          </svg>
        )}
      </div>
    </ChartCard>
  );
}
