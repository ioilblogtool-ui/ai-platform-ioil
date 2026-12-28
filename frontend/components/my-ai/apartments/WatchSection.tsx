'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { CardTitle, EmptyState, LoadError } from '@/components/Card';
import { collectApartments, getApartments } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { AptWatchItem, formatPercent, formatWon, shortDate, targetGap } from '@/lib/my-ai/apartments';
import AddDialog from './AddDialog';

const POLL_MS = 5000;

/** 부동산 첫 화면의 관심 단지 표 */
export default function WatchSection() {
  const [data, setData] = useState<{ enabled: boolean; watches: AptWatchItem[] } | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [adding, setAdding] = useState(false);
  const begin = useLatest();

  const load = useCallback(async () => {
    const isLatest = begin();
    try {
      const res = await getApartments();
      if (isLatest()) { setData(res.data); setError(''); }
    } catch (e) {
      if (isLatest()) setError((e as Error).message);
    }
  }, [begin]);
  useEffect(() => { load(); }, [load]);

  const running = !!data?.watches.some((w) => w.complex.running);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [running, load]);

  async function collect() {
    setMessage('');
    try { await collectApartments(); await load(); }
    catch (e) { setMessage((e as Error).message); }
  }

  const problems = [...new Set(data?.watches.filter((w) => w.complex.error && !w.complex.running).map((w) => w.complex.error))];
  return (
    <section aria-label="관심 단지" style={{ marginBottom: 14, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 }}>
      <div className="ui-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16 }}>
        <div>
          <CardTitle>관심 단지</CardTitle>
          <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>국토교통부 실거래가 · 매일 08:30 갱신 · 신고가 계약보다 최대 30일 늦습니다</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {!!data?.watches.length && <button type="button" className="ui-btn" onClick={collect} disabled={running || !data.enabled}><Icon name="refresh" /> {running ? '수집 중' : '지금 수집'}</button>}
          <button type="button" className="ui-btn ui-btn-primary" onClick={() => setAdding(true)} disabled={!data?.enabled}><Icon name="plus" /> 단지 추가</button>
        </div>
      </div>
      <div aria-live="polite">
        {message && <div style={s.notice}>{message}</div>}
        {data && !data.enabled && <div style={s.notice}>서버에 실거래가 API 인증키(MOLIT_API_KEY)가 없어 수집이 꺼져 있습니다.</div>}
        {problems.map((p) => <div key={p} style={{ ...s.notice, color: 'var(--danger)' }}><Icon name="alert" /> {p}</div>)}
      </div>

      {error ? <LoadError what="관심 단지를" message={error} onRetry={load} />
        : !data ? <div className="ui-skeleton" style={{ height: 96, margin: '0 16px 16px', borderRadius: 8 }} />
        : !data.watches.length ? <EmptyState icon="building" text="등록한 관심 단지가 없습니다. 단지를 추가하면 최근 3년 실거래를 모읍니다." />
        : (
          <div style={{ overflowX: 'auto' }}>
            <table className="ui-stack-table" style={{ width: '100%', minWidth: 820, borderCollapse: 'collapse', fontSize: 13, lineHeight: '20px' }}>
              <thead>
                <tr>{['단지', '최근 매매', '최근 전세', '전세가율', '매매 3개월 변화', '목표가까지'].map((h, i) => <th key={h} scope="col" style={{ ...s.th, textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr>
              </thead>
              <tbody>{data.watches.map((w) => <Row key={w.id} w={w} />)}</tbody>
            </table>
          </div>
        )}
      {adding && <AddDialog onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
    </section>
  );
}

function Row({ w }: { w: AptWatchItem }) {
  const { summary: sum, complex: c } = w;
  const gap = targetGap(w);
  const last = (t: typeof sum.lastSale) => (t ? <>{formatWon(t.price)}<span style={s.sub}> {shortDate(t.date)}</span></> : <span style={s.sub}>1년 안에 없음</span>);
  return (
    <tr>
      <td className="ui-cell-main" style={{ ...s.td, textAlign: 'left' }}>
        <Link href={`/my-ai/realestate/${w.id}`} style={{ fontWeight: 600, color: 'var(--text)' }}>{c.name}</Link>
        <span> 전용 {w.area_group}㎡</span>
        <div style={{ ...s.sub, whiteSpace: 'normal' }}>
          {w.role === 'own' ? '보유' : '관심'} · {c.district} {c.umd}
          {!c.ready && ` · ${c.running ? '과거 거래를 모으는 중' : '아직 다 모으지 못함'}`}
          {sum.newTrades > 0 && <strong style={{ color: 'var(--text)' }}> · 새 거래 {sum.newTrades}건</strong>}
        </div>
      </td>
      <td style={s.td} data-label="매매">{last(sum.lastSale)}</td>
      <td style={s.td} data-label="전세">{last(sum.lastJeonse)}</td>
      <td style={s.td} data-label="전세가율">{sum.jeonseRatio ? `${sum.jeonseRatio.percent.toFixed(0)}%` : <span style={s.sub}>거래 부족</span>}</td>
      <td style={s.td} data-label="3개월 변화">
        {sum.saleChange ? <span style={{ color: sum.saleChange.percent > 0 ? 'var(--gain)' : sum.saleChange.percent < 0 ? 'var(--loss)' : undefined }}>{formatPercent(sum.saleChange.percent)}</span> : <span style={s.sub}>거래 부족</span>}
      </td>
      <td style={s.td} data-label="목표가">
        {gap === null ? <span style={s.sub}>{w.target_price ? '거래 없음' : '미설정'}</span> : gap <= 0 ? <strong>목표가 이하</strong> : `${formatWon(gap)} 높음`}
      </td>
    </tr>
  );
}

const s: Record<string, React.CSSProperties> = {
  notice: { padding: '0 16px 12px', fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' },
  th: { padding: '8px 16px', fontSize: 12, lineHeight: '16px', fontWeight: 500, color: 'var(--text-muted)', whiteSpace: 'nowrap' },
  td: { padding: '10px 16px', borderTop: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  sub: { fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' },
};
