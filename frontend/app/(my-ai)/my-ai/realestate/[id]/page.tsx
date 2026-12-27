'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import Icon from '@/components/Icon';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import { PriceChart, VolumeCharts } from '@/components/my-ai/apartments/Charts';
import Dialog from '@/components/my-ai/apartments/Dialog';
import WatchFields, { fromFieldsForm, toFieldsForm } from '@/components/my-ai/apartments/WatchFields';
import { deleteApartment, getApartment, updateApartment } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { AptDetail, KIND_LABEL, TradeKind, formatPercent, formatPrice, formatWon, shortDate, targetGap } from '@/lib/my-ai/apartments';

const PERIODS = [[12, '1년'], [36, '3년']] as const;
const KINDS = ['all', 'sale', 'jeonse', 'wolse'] as const;
const PAGE = 30;

export default function ApartmentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<AptDetail | null>(null);
  const [error, setError] = useState('');
  const [months, setMonths] = useState<number>(36);
  const [kind, setKind] = useState<'all' | TradeKind>('all');
  const [shown, setShown] = useState(PAGE);
  const [form, setForm] = useState<ReturnType<typeof toFieldsForm> | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const begin = useLatest();

  const load = useCallback(async () => {
    const isLatest = begin();
    try {
      const res = await getApartment(id);
      if (isLatest()) { setData(res.data); setError(''); }
    } catch (e) {
      if (isLatest()) setError((e as Error).message);
    }
  }, [id, begin]);
  useEffect(() => { load(); }, [load]);
  const running = !!data?.complex.running;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [running, load]);

  const back = <Link href="/my-ai/realestate" className="ui-link"><Icon name="arrow-left" /> 부동산</Link>;
  if (error && !data) return <div>{back}<LoadError what="단지를" message={error} onRetry={load} /></div>;
  if (!data) return <div>{back}<div className="ui-skeleton" style={{ height: 320, marginTop: 16, borderRadius: 12 }} /></div>;

  const { complex: c, summary: sum } = data;
  const monthly = data.monthly.slice(-months);
  const trades = data.trades.filter((t) => kind === 'all' || t.kind === kind);
  const gap = targetGap(data);
  const values = form && fromFieldsForm(form);

  async function save() {
    if (!values) return;
    setSaving(true); setFormError('');
    try { await updateApartment(id, values); setForm(null); await load(); }
    catch (e) { setFormError((e as Error).message); }
    finally { setSaving(false); }
  }
  async function remove() {
    if (!window.confirm(`"${c.name}" 전용 ${data!.area_group}㎡를 관심 단지에서 뺄까요?`)) return;
    try { await deleteApartment(id); router.push('/my-ai/realestate'); }
    catch (e) { window.alert((e as Error).message); }
  }

  const stats: [string, string, string][] = [
    ['최근 매매', sum.lastSale ? formatWon(sum.lastSale.price) : '없음', sum.lastSale ? `${shortDate(sum.lastSale.date)}${sum.lastSale.floor ? ` · ${sum.lastSale.floor}층` : ''}` : '최근 3년'],
    ['최근 전세 (새 계약)', sum.lastJeonse ? formatWon(sum.lastJeonse.price) : '없음', sum.lastJeonse ? `${shortDate(sum.lastJeonse.date)}${sum.lastJeonse.floor ? ` · ${sum.lastJeonse.floor}층` : ''}` : '최근 3년'],
    ['전세가율', sum.jeonseRatio ? `${sum.jeonseRatio.percent.toFixed(1)}%` : '거래 부족', sum.jeonseRatio ? `6개월 중간값 · 매매 ${sum.jeonseRatio.sales}건, 전세 ${sum.jeonseRatio.jeonses}건` : '최근 6개월 거래로 계산'],
    ['매매 3개월 변화', sum.saleChange ? formatPercent(sum.saleChange.percent) : '거래 부족', sum.saleChange ? `앞 3개월 ${sum.saleChange.before}건과 비교 (${sum.saleChange.after}건)` : '기간마다 2건 이상 필요'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="ui-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
        <div>
          {back}
          <h1 style={{ margin: '4px 0 0', fontSize: 20, lineHeight: '28px', fontWeight: 600 }}>{c.name} 전용 {data.area_group}㎡</h1>
          <div style={s.sub}>{data.role === 'own' ? '보유' : '관심'} · {c.district} {c.umd} {c.jibun}{c.build_year ? ` · ${c.build_year}년 준공` : ''}</div>
          {data.target_price && <div style={s.sub}>목표 {KIND_LABEL[data.target_kind]} {formatWon(data.target_price)}{gap !== null && ` · 최근 거래가 ${gap > 0 ? `${formatWon(gap)} 높음` : '목표가 이하'}`}</div>}
          {data.note && <div style={{ ...s.sub, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{data.note}</div>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="ui-btn" onClick={() => { setFormError(''); setForm(toFieldsForm(data)); }}><Icon name="pencil" /> 편집</button>
          <button type="button" className="ui-btn ui-btn-danger" onClick={remove}>빼기</button>
        </div>
      </div>

      <div aria-live="polite" style={{ fontSize: 13 }}>
        {running && <div>실거래를 모으는 중입니다. 끝나면 숫자와 그래프가 바뀝니다.</div>}
        {!running && c.error && <div style={{ color: 'var(--danger)' }}><Icon name="alert" /> {c.error}</div>}
        {error && <div style={{ color: 'var(--danger)' }}>새로 불러오지 못했습니다: {error}</div>}
      </div>

      <div className="ui-cols-4" style={{ gap: 12 }}>
        {stats.map(([label, value, help]) => (
          <Card key={label} style={{ padding: 16 }}>
            <div style={s.sub}>{label}</div>
            <div style={{ margin: '4px 0', fontSize: 18, lineHeight: '26px', fontWeight: 600 }}>{value}</div>
            <div style={s.sub}>{help}</div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>실거래가 추이</CardTitle>
          <div role="group" aria-label="기간" style={{ display: 'flex', gap: 4 }}>
            {PERIODS.map(([n, label]) => <button key={n} type="button" className={`ui-btn ui-btn-sm ${months === n ? 'ui-btn-primary' : ''}`} aria-pressed={months === n} onClick={() => setMonths(n)}>{label}</button>)}
          </div>
        </CardHeader>
        <PriceChart monthly={monthly} trades={data.trades} />
        <p style={{ ...s.sub, margin: '8px 0 16px' }}>점은 거래 하나, 선은 월별 중간값입니다. 해제된 거래와 갱신 전세 계약은 뺐습니다. 최근 한두 달은 신고가 덜 들어와 바뀔 수 있습니다.</p>
        <CardTitle>월별 계약 건수</CardTitle>
        <div style={{ marginTop: 8 }}><VolumeCharts monthly={monthly} /></div>
      </Card>

      <Card style={{ padding: 0 }}>
        <div className="ui-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16 }}>
          <CardTitle>거래 목록 {trades.length}건</CardTitle>
          <div role="group" aria-label="거래 종류" style={{ display: 'flex', gap: 4 }}>
            {KINDS.map((k) => <button key={k} type="button" className={`ui-btn ui-btn-sm ${kind === k ? 'ui-btn-primary' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); setShown(PAGE); }}>{k === 'all' ? '전체' : KIND_LABEL[k]}</button>)}
          </div>
        </div>
        {!trades.length ? <EmptyState icon="list" text={c.ready ? '최근 3년 거래가 없습니다.' : '아직 모은 거래가 없습니다.'} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, lineHeight: '20px' }}>
              <thead><tr>{['계약일', '종류', '금액', '층', '전용면적', '비고'].map((h) => <th key={h} scope="col" style={s.th}>{h}</th>)}</tr></thead>
              <tbody>
                {trades.slice(0, shown).map((t) => (
                  <tr key={t.id} style={t.canceled ? { color: 'var(--text-muted)' } : undefined}>
                    <td style={s.td}>{shortDate(t.deal_date)}</td>
                    <td style={s.td}>{KIND_LABEL[t.kind]}</td>
                    <td style={{ ...s.td, fontWeight: 600, textDecoration: t.canceled ? 'line-through' : undefined }}>{formatPrice(t)}</td>
                    <td style={s.td}>{t.floor ? `${t.floor}층` : '—'}</td>
                    <td style={s.td}>{t.area}㎡</td>
                    <td style={s.td}>{[t.canceled && '해제', t.dealing === '직거래' && '직거래', t.contract, t.renewal_right && '갱신요구권'].filter(Boolean).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {trades.length > shown && <div style={{ padding: 12, textAlign: 'center' }}><button type="button" className="ui-btn" onClick={() => setShown(shown + PAGE)}>더 보기</button></div>}
      </Card>

      {form && (
        <Dialog title="관심 단지 편집" onClose={() => setForm(null)} footer={<>
          <button type="button" className="ui-btn" onClick={() => setForm(null)}>취소</button>
          <button type="button" className="ui-btn ui-btn-primary" onClick={save} disabled={saving || !values} aria-busy={saving}>{saving ? '저장 중' : '저장'}</button>
        </>}>
          <WatchFields value={form} onChange={setForm} />
          {formError && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{formError}</div>}
        </Dialog>
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  sub: { fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' },
  th: { padding: '8px 16px', borderBottom: '1px solid var(--border)', textAlign: 'left', fontSize: 12, lineHeight: '16px', fontWeight: 500, color: 'var(--text-muted)', whiteSpace: 'nowrap' },
  td: { padding: '8px 16px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
};
