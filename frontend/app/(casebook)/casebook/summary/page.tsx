'use client';

// 전체 요약: 스텝별 평균 시간과 월별 건수
import { useEffect, useState } from 'react';
import PageHeader from '@/components/PageHeader';
import Card, { CardHeader, CardTitle, EmptyState } from '@/components/Card';
import { getCbSummary } from '@/lib/api';
import { formatMinutes, inStepOrder, KIND_LABEL, type CaseKind, type CbSummary } from '@/lib/casebook/format';
import { CodeText, ErrorLine, selectStyle, tdStyle, thStyle, useCodeLists } from '@/components/casebook/ui';

const KINDS: CaseKind[] = ['real', 'pilot', 'test'];
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse' };
const thNum: React.CSSProperties = { ...thStyle, textAlign: 'right' };
const tdNum: React.CSSProperties = { ...tdStyle, textAlign: 'right', fontFamily: 'var(--font-mono)' };

export default function CasebookSummaryPage() {
  const { lists } = useCodeLists();
  const [kind, setKind] = useState('');
  const [summary, setSummary] = useState<CbSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    getCbSummary({ kind: kind || undefined })
      .then(res => { if (!stale) { setSummary(res.data); setError(null); } })
      .catch((e: unknown) => { if (!stale) { setSummary(null); setError(e instanceof Error ? e.message : '요약을 불러오지 못했습니다.'); } });
    return () => { stale = true; };
  }, [kind]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="전체 요약" badge={summary ? `케이스 ${summary.case_count}건` : undefined} />
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 28px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <select value={kind} onChange={(e) => setKind(e.target.value)} style={selectStyle} aria-label="종류">
            <option value="">모든 종류</option>
            {KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </div>
        <ErrorLine message={error} />

        {summary && (
          <>
            <Card>
              <CardHeader><CardTitle>스텝별 평균 시간</CardTitle></CardHeader>
              {summary.steps.length === 0 ? <EmptyState icon="clock" text="소요 시간을 적은 기록이 없습니다" /> : (
                <>
                  <table style={tableStyle}>
                    <thead>
                      <tr>
                        <th style={thStyle}>스텝</th>
                        {['케이스당 평균', '케이스', '기록', '합계'].map(h => <th key={h} style={thNum}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {inStepOrder(summary.steps, lists.step, s => s.step_code).map(s => (
                        <tr key={s.step_code}>
                          <td style={tdStyle}><CodeText lists={lists} listKey="step" code={s.step_code} /></td>
                          <td style={{ ...tdNum, fontWeight: 600 }}>{formatMinutes(s.avg_minutes)}</td>
                          <td style={tdNum}>{s.case_count}건</td>
                          <td style={tdNum}>{s.event_count}회</td>
                          <td style={tdNum}>{formatMinutes(s.total_minutes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>소요 시간을 적은 기록만 셉니다. 한 케이스에서 같은 스텝을 여러 번 했으면 합쳐서 평균을 냅니다.</div>
                </>
              )}
            </Card>

            <Card>
              <CardHeader><CardTitle>월별 건수</CardTitle></CardHeader>
              {summary.months.length === 0 ? <EmptyState icon="list" text="케이스가 없습니다" /> : (
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>시작 월</th>
                      {['전체', ...KINDS.map(k => KIND_LABEL[k]), '총 소요'].map(h => <th key={h} style={thNum}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.months.map(m => (
                      <tr key={m.month}>
                        <td style={tdStyle}>{m.month}</td>
                        <td style={{ ...tdNum, fontWeight: 600 }}>{m.total}건</td>
                        {KINDS.map(k => <td key={k} style={tdNum}>{m[k]}건</td>)}
                        <td style={tdNum}>{formatMinutes(m.total_minutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
