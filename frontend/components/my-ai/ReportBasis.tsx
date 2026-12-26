import type { AiReport } from '@/lib/api';
import { StatusText } from '@/components/StatusBadge';
import { formatPeriod } from '@/lib/my-ai/report-basis';

const line: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 };

/** 리포트가 무엇을 바탕으로 만들어졌는지: 기간, 잠정 여부, 주의할 점, 웹 검색 출처 */
export default function ReportBasis({ report }: { report: AiReport | null }) {
  if (!report) return null;
  const { basis } = report;
  if (!basis) {
    return <div style={{ ...line, color: 'var(--text-muted)', marginBottom: 10 }}>자료의 기간과 출처를 기록하기 전에 만든 리포트입니다.</div>;
  }
  return (
    <div style={{ marginBottom: 12, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
        <span>자료 기간 {formatPeriod(basis)}</span>
        {basis.provisional && <StatusText label="잠정" color="var(--warning)" />}
      </div>
      {basis.notes.map((note) => <div key={note} style={line}>{note}</div>)}
      {basis.sources.length > 0 && (
        <details style={{ marginTop: 6 }} open>
          <summary style={{ ...line, cursor: 'pointer', fontWeight: 600 }}>출처 {basis.sources.length}개</summary>
          <ol style={{ margin: '4px 0 0', padding: 0, listStyle: 'none' }}>
            {basis.sources.map((source, i) => (
              <li key={source.url} style={line}>
                [{i + 1}] <a href={source.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--text)', textDecoration: 'underline' }}>{source.title}</a>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
