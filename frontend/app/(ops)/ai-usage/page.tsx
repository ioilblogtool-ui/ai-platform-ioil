'use client';

// AI 사용량: 고른 달의 기능별·모델별 토큰과 예상 비용, 월별 합계
import { useCallback, useEffect, useState } from 'react';
import PageHeader from '@/components/PageHeader';
import Card, { CardHeader, CardTitle, EmptyState } from '@/components/Card';
import Button from '@/components/Button';
import { SkeletonRows } from '@/components/Skeleton';
import { getAiUsage } from '@/lib/api';
import { formatCount, formatMonth, formatUsd, type AiUsage, type UsageTotal } from '@/lib/ai-usage';

export default function AiUsagePage() {
  const [usage, setUsage] = useState<AiUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [month, setMonth] = useState('');

  const load = useCallback(() => {
    setError(null);
    getAiUsage().then(
      (res) => { setUsage(res.data); setMonth(res.data.months[0]?.month ?? ''); },
      (e: unknown) => setError(e instanceof Error ? e.message : 'AI 사용량을 불러오지 못했습니다.'),
    );
  }, []);
  useEffect(load, [load]);

  const selected = usage?.months.find((m) => m.month === month);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader
        title="AI 사용량"
        badge="모든 서비스의 Claude 호출"
        actions={selected && (
          <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="조회할 달" style={selectStyle}>
            {usage?.months.map((m) => <option key={m.month} value={m.month}>{formatMonth(m.month)}</option>)}
          </select>
        )}
      />

      <div style={{ flex: 1, overflow: 'auto', padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {error && (
          <Card>
            <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, fontSize: 13, color: 'var(--danger)' }}>
              {error}
              <Button variant="secondary" size="sm" onClick={load}>다시 시도</Button>
            </div>
          </Card>
        )}
        {!usage && !error && <SkeletonRows rows={6} cols={5} />}
        {usage && !selected && <Card><EmptyState icon="chart" text="아직 기록이 없습니다. AI 기능을 쓰면 여기에 쌓입니다." /></Card>}

        {selected && (
          <>
            <div className="ui-grid ui-grid-2" style={{ '--cols': 'repeat(4, 1fr)', gap: 10 }}>
              <Stat label="예상 비용" value={formatUsd(selected.cost_usd)} />
              <Stat label="호출" value={`${formatCount(selected.calls)}회`} />
              <Stat label="입력 토큰" value={formatCount(selected.input_tokens)} />
              <Stat label="출력 토큰" value={formatCount(selected.output_tokens)} />
            </div>
            {selected.unpriced_calls > 0 && (
              <div style={noteStyle}>단가를 모르는 모델의 호출 {formatCount(selected.unpriced_calls)}회는 예상 비용에 들어 있지 않습니다.</div>
            )}
            <UsageTable title="기능별" name="기능" rows={selected.features.map((f) => ({ ...f, key: f.feature, name: f.label }))} />
            <UsageTable title="모델별" name="모델" rows={selected.models.map((m) => ({ ...m, key: m.model, name: m.model }))} />
            <UsageTable title="월별 (최근 12개월)" name="달" rows={usage!.months.map((m) => ({ ...m, key: m.month, name: formatMonth(m.month) }))} />
          </>
        )}

        {usage && (
          <div style={noteStyle}>
            예상 비용은 {usage.prices_checked_at}에 확인한 공식 단가로 계산한 값이라 실제 청구액과 다를 수 있습니다. 달은 한국 시간으로 나눕니다.
            뉴스·부동산 리포트의 웹 검색 요금(1,000번에 $10)은 들어 있지 않습니다.
            이 화면이 생기기 전의 사용량은 입력과 출력이 나뉘어 있지 않아 포함하지 않습니다.
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ padding: '14px 18px', borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)' }}>
      <div style={{ fontSize: 24, lineHeight: '32px', fontWeight: 600, color: 'var(--text)', fontFamily: 'var(--font-mono)' }}>{value}</div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{label}</div>
    </div>
  );
}

function UsageTable({ title, name, rows }: { title: string; name: string; rows: (UsageTotal & { key: string; name: string })[] }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      {/* 표마다 열 너비가 같아야 위아래로 비교하기 쉽다 */}
      <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <thead>
          <tr>
            <th style={{ ...thStyle, textAlign: 'left', width: '36%' }}>{name}</th>
            {['호출', '입력 토큰', '출력 토큰', '예상 비용'].map((h) => <th key={h} style={thStyle}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="ui-cell-main" style={{ ...tdStyle, textAlign: 'left', fontFamily: 'inherit' }}>{r.name}</td>
              <td data-label="호출" style={tdStyle}>{formatCount(r.calls)}회</td>
              <td data-label="입력" style={tdStyle}>{formatCount(r.input_tokens)}</td>
              <td data-label="출력" style={tdStyle}>{formatCount(r.output_tokens)}</td>
              <td data-label="비용" style={{ ...tdStyle, fontWeight: 600 }}>{formatUsd(r.cost_usd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

const noteStyle: React.CSSProperties = { fontSize: 12, lineHeight: 1.6, color: 'var(--text-muted)' };
const selectStyle: React.CSSProperties = {
  background: 'var(--surface-raised)', border: '1px solid var(--border-strong)', borderRadius: 8,
  color: 'var(--text)', fontSize: 13, padding: '7px 10px', fontFamily: 'inherit',
};
const thStyle: React.CSSProperties = {
  textAlign: 'right', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', padding: '8px 10px', borderBottom: '1px solid var(--border)',
};
const tdStyle: React.CSSProperties = {
  textAlign: 'right', fontSize: 13, color: 'var(--text)', padding: '9px 10px', borderBottom: '1px solid var(--border)', fontFamily: 'var(--font-mono)',
};
