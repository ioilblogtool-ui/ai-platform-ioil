'use client';

import { useCallback, useEffect, useState } from 'react';
import { generateMyAiReport, getMyAiReport, getMyAiReports, type AiReport } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { factRows, reportMonths, showMonth } from '@/lib/my-ai/career-report';
import { localDateString } from '@/lib/date';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import MarkdownPreview from '@/components/MarkdownPreview';
import ReportBasis from '@/components/my-ai/ReportBasis';
import { sub } from './shared';

/** 달마다의 AI 리포트. 숫자는 기록에서 계산한 것이고 글만 AI가 쓴다. dates는 업무 기록의 날짜들이다 */
export default function MonthlyReport({ dates }: { dates: string[] }) {
  const [reports, setReports] = useState<AiReport[] | null>(null);   // 목록에는 글이 없다
  const [report, setReport] = useState<AiReport | null>(null);
  const [picked, setPicked] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [generating, setGenerating] = useState(false);
  const beginList = useLatest();
  const beginOne = useLatest();

  const load = useCallback(async () => {
    const isLatest = beginList();
    try {
      const { data } = await getMyAiReports({ module_key: 'career', limit: 100 });
      if (isLatest()) { setReports(data ?? []); setError(''); }
    } catch (e) { if (isLatest()) setError((e as Error).message); }
  }, [beginList]);
  useEffect(() => { load(); }, [load]);

  const months = reportMonths(dates, (reports ?? []).map((r) => r.period), localDateString());
  const month = months.includes(picked) ? picked : months[0] ?? '';
  const id = reports?.find((r) => r.period === month)?.id;   // 최근에 만든 것부터 온다
  const loadOne = useCallback(async () => {
    const isLatest = beginOne();
    setReport(null);
    if (!id) return;
    try {
      const { data } = await getMyAiReport(id);
      if (isLatest()) setReport(data);
    } catch (e) { if (isLatest()) setError((e as Error).message); }
  }, [beginOne, id]);
  useEffect(() => { loadOne(); }, [loadOne]);

  async function generate() {
    setGenerating(true); setMessage('');
    try {
      const { data } = await generateMyAiReport('career', { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) });
      setPicked(month);
      setReports((old) => [data, ...(old ?? [])]);
    } catch (e) { setMessage(`리포트를 만들지 못했습니다: ${(e as Error).message}`); }
    setGenerating(false);
  }

  const facts = report?.metadata?.facts;
  const written = dates.some((d) => d.startsWith(month));
  return (
    <Card>
      <CardHeader><CardTitle>AI 월간 리포트</CardTitle>{report && <span style={sub}>{new Date(report.generated_at).toLocaleDateString('ko-KR')}에 만듦</span>}</CardHeader>
      {error ? <LoadError what="리포트를" message={error} onRetry={() => { setError(''); load(); loadOne(); }} /> : !reports ? <div role="status" style={sub}>불러오는 중</div> : !month ? <EmptyState icon="file" text="업무 기록을 남기면 그 달의 리포트를 만들 수 있습니다." /> : (
        <>
          <div className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
            <select className="ui-input" style={{ width: 'auto' }} aria-label="리포트 달" value={month} disabled={generating} onChange={(e) => { setPicked(e.target.value); setMessage(''); }}>
              {months.map((m) => <option key={m} value={m}>{showMonth(m)}</option>)}
            </select>
            <Button disabled={generating || !written} onClick={generate}>{generating ? '만드는 중' : id ? '다시 만들기' : 'AI 리포트 만들기'}</Button>
          </div>
          <div style={{ margin: '4px 0 12px', ...sub }}>그달의 업무 기록과 공부 시간, 진행 중인 목표, 역량 수준, 공고 비교 결과를 AI로 보냅니다. 연봉은 보내지 않고, 이력에 적은 회사와 프로젝트의 본래 이름은 바꿔 보냅니다. 기록에 직접 적은 다른 이름은 가리지 못합니다.</div>
          <div role="status" style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>{message}</div>
          {id && !report && <div role="status" style={sub}>불러오는 중</div>}
          {!id && <EmptyState icon="file" text={`${showMonth(month)} 리포트를 아직 만들지 않았습니다.`} />}
          {report && (
            <>
              <ReportBasis report={report} />
              {facts && (
                <section aria-label="기록에서 계산한 숫자" style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>기록에서 계산한 숫자</div>
                  <dl style={{ margin: 0 }}>
                    {factRows(facts).map(([name, text], i) => (
                      <div key={i} style={{ display: 'flex', gap: 12, padding: '4px 0', borderBottom: '1px solid var(--border)', fontSize: 12, lineHeight: '18px' }}>
                        <dt style={{ flex: '0 0 96px', color: 'var(--text-muted)' }}>{name}</dt>
                        <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere', color: 'var(--text-secondary)' }}>{text}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
              <MarkdownPreview content={report.content ?? ''} style={{ fontSize: 13 }} />
            </>
          )}
        </>
      )}
    </Card>
  );
}
