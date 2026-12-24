'use client';

// 연간 자산 요약 카드 (자산 관리 화면). 저장된 스냅샷만으로 계산한다 (AI 호출 없음).
import { useEffect, useState } from 'react';
import { getSnapshots } from '@/lib/api';
import { yearSummary, type SnapshotLike } from '@/lib/my-ai/year-summary';

type Milestone = { id: string; label: string; achieved_at: string };
type Loaded = { year: number; rows: SnapshotLike[] } | { year: number; error: string };

function compact(n: number) {
  const abs = Math.abs(n);
  if (abs >= 100_000_000) return `${(n / 100_000_000).toFixed(2)}억`;
  if (abs >= 10_000) return `${Math.round(n / 10_000).toLocaleString()}만`;
  return Math.round(n).toLocaleString();
}

const signed = (n: number | null) => (n === null ? '—' : n > 0 ? `+${compact(n)}` : n < 0 ? `−${compact(-n)}` : '0');
const changeColor = (n: number | null) => (n === null || n === 0 ? 'var(--text-muted)' : n > 0 ? 'var(--gain)' : 'var(--loss)');

/** firstDate·lastDate: 첫 스냅샷과 마지막 스냅샷의 날짜. 고를 수 있는 연도를 정한다 */
export default function YearSummaryCard({ firstDate, lastDate, milestones }: {
  firstDate: string; lastDate: string; milestones: Milestone[];
}) {
  const lastYear = Number(lastDate.slice(0, 4));
  const years = Array.from({ length: lastYear - Number(firstDate.slice(0, 4)) + 1 }, (_, i) => lastYear - i);
  const [year, setYear] = useState(lastYear);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let stale = false;
    // 최신순 400건이면 매일 기록해도 그 해 전체와 직전 기록 1건이 들어온다
    getSnapshots({ to: `${year}-12-31`, limit: 400 })
      .then(res => { if (!stale) setLoaded({ year, rows: res?.data ?? [] }); })
      .catch((e: Error) => { if (!stale) setLoaded({ year, error: e.message }); });
    return () => { stale = true; };
  }, [year]);

  const current = loaded?.year === year ? loaded : null;
  const summary = current && 'rows' in current ? yearSummary(current.rows, year) : null;
  const reached = milestones.filter(m => m.achieved_at?.startsWith(`${year}-`));

  return (
    <div style={st.card}>
      <div style={st.head}>
        <span style={st.title}>연간 요약</span>
        <select className="ui-input" aria-label="요약할 연도" value={year} onChange={e => setYear(Number(e.target.value))} style={{ width: 110 }}>
          {years.map(y => <option key={y} value={y}>{y}년</option>)}
        </select>
      </div>

      {!current ? <div style={st.empty}>불러오는 중...</div>
        : 'error' in current ? <div role="alert" style={{ ...st.empty, color: 'var(--danger)' }}>연간 요약을 불러오지 못했습니다. {current.error}</div>
        : !summary ? <div style={st.empty}>{year}년에는 저장한 스냅샷이 없습니다.</div>
        : (
          <>
            <div style={st.stats}>
              {[
                { label: '순자산 변화', value: signed(summary.change), color: changeColor(summary.change), sub: summary.changePct === null ? null : `${summary.changePct > 0 ? '+' : ''}${summary.changePct.toFixed(1)}%` },
                { label: '자산 변화', value: signed(summary.assetChange) },
                { label: '부채 변화', value: signed(summary.debtChange) },
                { label: '달성한 마일스톤', value: `${reached.length}개`, sub: reached.map(m => m.label).join(', ') || null },
              ].map(item => (
                <div key={item.label}>
                  <div style={st.label}>{item.label}</div>
                  <div style={{ ...st.value, color: item.color ?? 'var(--text)' }}>{item.value}</div>
                  {item.sub && <div style={st.label}>{item.sub}</div>}
                </div>
              ))}
            </div>
            <table style={st.table}>
              <thead>
                <tr>
                  <th style={st.th}>월</th>
                  <th style={st.th}>기준일</th>
                  <th style={st.thNum}>순자산</th>
                  <th style={st.thNum}>앞 기록보다</th>
                </tr>
              </thead>
              <tbody>
                {summary.months.map(m => (
                  <tr key={m.month}>
                    <td style={st.td}>{m.month}월</td>
                    <td style={{ ...st.td, color: 'var(--text-muted)' }}>{m.date}</td>
                    <td style={st.tdNum}>{compact(m.netWorth)}</td>
                    <td style={{ ...st.tdNum, color: changeColor(m.change) }}>
                      {signed(m.change)}{m.change !== null && m.gapMonths > 1 ? ` (${m.gapMonths}개월 만)` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={st.note}>
              {summary.change === null
                ? '비교할 기록이 하나 더 있으면 변화를 계산합니다.'
                : `${summary.base.date} ${compact(summary.base.netWorth)}에서 ${summary.end.date} ${compact(summary.end.netWorth)}까지의 변화입니다.${summary.baseIsPriorYear ? '' : ' 이전 해 기록이 없어 그해 첫 기록과 비교했습니다.'}`}
              {' '}한 달에 여러 번 저장했으면 그달의 마지막 기록을 씁니다.
            </div>
          </>
        )}
    </div>
  );
}

const cell: React.CSSProperties = { padding: '8px 10px', borderBottom: '1px solid var(--border)' };
const st: Record<string, React.CSSProperties> = {
  card:  { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px', marginBottom: 16 },
  head:  { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title: { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' },
  stats: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 14 },
  label: { fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 },
  value: { fontSize: 20, fontWeight: 600, fontFamily: 'var(--font-mono)', margin: '2px 0' },
  empty: { fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th:    { ...cell, textAlign: 'left', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' },
  thNum: { ...cell, textAlign: 'right', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' },
  td:    { ...cell, color: 'var(--text)' },
  tdNum: { ...cell, color: 'var(--text)', textAlign: 'right', fontFamily: 'var(--font-mono)' },
  note:  { fontSize: 12, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.7 },
};
