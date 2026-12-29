'use client';

import { useEffect, useState } from 'react';
import { localDateString } from '@/lib/date';
import { getModuleRecords, createModuleRecord, deleteModuleRecord, generateMyAiReport, getMyAiReports, getMyAiReport, ModuleRecord, AiReport } from '@/lib/api';
import Icon from '@/components/Icon';
import ReportBasis from '@/components/my-ai/ReportBasis';
import { clickable } from '@/lib/clickable';

const ASSET_TYPES = ['주식', 'ETF', '펀드', '채권', '기타'];
const emptyForm = () => ({ name: '', asset_type: '주식', qty: '', avg_price: '', cur_price: '', recorded_at: localDateString() });

function pct(avg: number, cur: number) {
  if (!avg) return null;
  const v = ((cur - avg) / avg) * 100;
  return { value: v, label: `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`, color: v >= 0 ? 'var(--success)' : 'var(--danger)' };
}

export default function PortfolioPage() {
  const [records, setRecords]     = useState<ModuleRecord[]>([]);
  const [report, setReport]       = useState<AiReport | null>(null);
  const [reportContent, setReportContent] = useState('');
  const [loading, setLoading]     = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError]         = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm]           = useState(emptyForm);
  const [saving, setSaving]       = useState(false);
  const [formError, setFormError] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const [rec, rpt] = await Promise.all([
        getModuleRecords('portfolio'),
        getMyAiReports({ module_key: 'portfolio', limit: 1 }),
      ]);
      setRecords(rec.data ?? []);
      const latest: AiReport | undefined = rpt.data?.[0];
      if (latest) { setReport(latest); const full = await getMyAiReport(latest.id); setReportContent(full.data?.content ?? ''); }
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, []);

  // 총 평가금액, 총 투자금액, 수익률
  const totalInvest = records.reduce((s, r) => s + (Number(r.data.qty) * Number(r.data.avg_price) || 0), 0);
  const totalCur    = records.reduce((s, r) => s + (Number(r.data.qty) * Number(r.data.cur_price) || 0), 0);
  const totalPnl    = totalCur - totalInvest;
  const totalPct    = totalInvest > 0 ? ((totalPnl / totalInvest) * 100).toFixed(2) : null;

  async function handleSave() {
    if (!form.name.trim()) { setFormError('종목명을 입력해주세요.'); return; }
    if (!form.qty || !form.avg_price) { setFormError('수량과 평균단가를 입력해주세요.'); return; }
    setSaving(true); setFormError('');
    try {
      await createModuleRecord({ module_key: 'portfolio', record_type: form.asset_type, data: { name: form.name.trim(), asset_type: form.asset_type, qty: Number(form.qty), avg_price: Number(form.avg_price), cur_price: Number(form.cur_price) || Number(form.avg_price) }, recorded_at: form.recorded_at });
      setModalOpen(false); load();
    } catch (e: any) { setFormError(e.message); }
    finally { setSaving(false); }
  }

  async function handleDelete(id: string) {
    if (!confirm('삭제?')) return;
    try { await deleteModuleRecord(id); }
    catch (e: any) { alert('삭제하지 못했습니다: ' + e.message); return; }
    load();
  }

  async function handleGenerate() {
    setGenerating(true);
    try { const res = await generateMyAiReport('portfolio'); setReport(res.data); setReportContent(res.data.content ?? ''); }
    catch (e: any) { alert('리포트 생성 실패: ' + e.message); }
    finally { setGenerating(false); }
  }

  if (loading) return <div style={s.center}>불러오는 중...</div>;
  if (error)   return <div style={s.center} {...clickable(load)}><Icon name="alert" /> {error} — 다시 시도</div>;

  return (
    <div>
      <div className="ui-head" style={s.pageHeader}>
        <div>
          <div style={s.breadcrumb}>나만의 AI › 투자 포트폴리오</div>
          <div style={s.title}><Icon name="trend-up" /> 투자 포트폴리오</div>
          <div style={s.sub}>종목 {records.length}개 · 주간 AI 분석</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={s.btnSecondary} onClick={() => { setForm(emptyForm()); setFormError(''); setModalOpen(true); }}>+ 종목 추가</button>
          <button style={{ ...s.btnPrimary, opacity: generating ? 0.7 : 1 }} onClick={handleGenerate} disabled={generating}>{generating ? '생성 중...' : 'AI 분석 생성'}</button>
        </div>
      </div>

      {/* 통계 */}
      <div className="ui-cols-3" style={s.threeCol}>
        {[
          { label: '총 투자금액', value: totalInvest > 0 ? `${Math.round(totalInvest / 10000).toLocaleString()}만` : '—', sub: '평균단가 기준' },
          { label: '총 평가금액', value: totalCur > 0    ? `${Math.round(totalCur    / 10000).toLocaleString()}만` : '—', sub: '현재가 기준' },
          { label: '평가손익',    value: totalPct ? `${Number(totalPct) >= 0 ? '+' : ''}${totalPct}%` : '—', sub: totalPnl !== 0 ? `${totalPnl >= 0 ? '+' : ''}${Math.round(totalPnl / 10000).toLocaleString()}만원` : '' },
        ].map((st, i) => (
          <div key={i} style={s.statCard}>
            <div style={s.statLabel}>{st.label}</div>
            <div style={s.statValue}>{st.value}</div>
            <div style={s.statSub}>{st.sub}</div>
          </div>
        ))}
      </div>

      <div className="ui-cols-2" style={s.twoCol}>
        {/* 종목 리스트 */}
        <div style={s.card}>
          <div style={s.cardTitle}>보유 종목<span style={s.cardAction} {...clickable(() => { setForm(emptyForm()); setFormError(''); setModalOpen(true); })}>+ 추가</span></div>
          {records.length === 0 ? <div style={s.empty}>보유 종목을 추가해보세요.</div> : records.map(rec => {
            const d = rec.data;
            const p = pct(Number(d.avg_price), Number(d.cur_price));
            return (
              <div key={rec.id} style={s.row}>
                <div style={s.rowIcon}><Icon name="trend-up" /></div>
                <div style={s.rowInfo}>
                  <div style={s.rowTitle}>{d.name}</div>
                  <div style={s.rowMeta}>{d.asset_type} · {d.qty}주 · 평균 {Number(d.avg_price).toLocaleString()}원</div>
                </div>
                <div style={{ textAlign: 'right' as const }}>
                  {p && <div style={{ fontSize: 12, fontWeight: 600, color: p.color }}>{p.label}</div>}
                  <div style={s.rowActions}><span style={s.delBtn} {...clickable(() => handleDelete(rec.id))}>×</span></div>
                </div>
              </div>
            );
          })}
        </div>

        {/* AI 리포트 */}
        <div style={s.card}>
          <div style={s.cardTitle}>AI 주간 분석{report && <span style={s.reportDate}>{new Date(report.generated_at).toLocaleDateString('ko-KR')}</span>}</div>
          {reportContent ? <><ReportBasis report={report} /><div style={s.reportPreview}>{reportContent}</div></> : <div style={s.emptyReport}><div style={s.emptyIcon}><Icon name="trend-up" /></div><div style={s.emptyText}>종목 추가 후 AI 분석을 생성해보세요.</div></div>}
        </div>
      </div>

      {modalOpen && (
        <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <div className="ui-dialog" style={s.modal}>
            <div style={s.modalHeader}><span style={s.modalTitle}>종목 추가</span><span style={s.modalClose} {...clickable(() => setModalOpen(false))}>×</span></div>
            <div style={s.field}><label style={s.label}>종목명 *</label><input style={s.input} placeholder="예: 삼성전자, KODEX 200" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
            <div className="ui-cols-2" style={s.twoField}>
              <div><label style={s.label}>유형</label><select style={s.input} value={form.asset_type} onChange={e => setForm(f => ({ ...f, asset_type: e.target.value }))}>{ASSET_TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
              <div><label style={s.label}>수량</label><input style={s.input} type="number" placeholder="100" value={form.qty} onChange={e => setForm(f => ({ ...f, qty: e.target.value }))} /></div>
            </div>
            <div className="ui-cols-2" style={s.twoField}>
              <div><label style={s.label}>평균단가 (원) *</label><input style={s.input} type="number" placeholder="75000" value={form.avg_price} onChange={e => setForm(f => ({ ...f, avg_price: e.target.value }))} /></div>
              <div><label style={s.label}>현재가 (원)</label><input style={s.input} type="number" placeholder="현재가 입력" value={form.cur_price} onChange={e => setForm(f => ({ ...f, cur_price: e.target.value }))} /></div>
            </div>
            {formError && <div style={s.formError}>{formError}</div>}
            <div style={s.modalFooter}><button style={s.btnSecondary} onClick={() => setModalOpen(false)}>취소</button><button style={{ ...s.btnPrimary, opacity: saving ? 0.7 : 1 }} onClick={handleSave} disabled={saving}>{saving ? '저장 중...' : '추가'}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  center: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200, color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer' },
  pageHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  breadcrumb: { fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 },
  title: { fontSize: 20, fontWeight: 600, color: 'var(--text)' },
  sub: { fontSize: 12, color: 'var(--text-muted)', marginTop: 2 },
  btnPrimary: { fontSize: 12, padding: '7px 14px', borderRadius: 8, border: 'none', background: 'var(--action)', color: 'var(--on-action)', cursor: 'pointer' },
  btnSecondary: { fontSize: 12, padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' },
  threeCol: { gap: 12, marginBottom: 16 },
  statCard: { background: 'var(--surface)', borderRadius: 12, padding: '14px 16px', border: '1px solid var(--border)' },
  statLabel: { fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 },
  statValue: { fontSize: 20, fontWeight: 600, color: 'var(--text)' },
  statSub: { fontSize: 12, color: 'var(--text-muted)', marginTop: 3 },
  twoCol: { gap: 14 },
  card: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px' },
  cardTitle: { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  cardAction: { fontSize: 12, color: 'var(--text)', cursor: 'pointer', fontWeight: 400 },
  empty: { fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' as const, padding: '20px 0' },
  emptyReport: { textAlign: 'center' as const, padding: '24px 0' },
  emptyIcon: { fontSize: 24, marginBottom: 8 },
  emptyText: { fontSize: 12, color: 'var(--text-muted)' },
  row: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)' },
  rowIcon: { width: 30, height: 30, borderRadius: 8, background: 'color-mix(in srgb, var(--success) 12%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 },
  rowInfo: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 13, fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  rowMeta: { fontSize: 12, color: 'var(--text-muted)', marginTop: 2 },
  rowActions: { marginTop: 3 },
  delBtn: { fontSize: 16, color: 'var(--text-muted)', cursor: 'pointer' },
  reportDate: { fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 },
  reportPreview: { background: 'var(--bg)', borderRadius: 8, padding: '14px', fontSize: 13, lineHeight: 1.85, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' as const },
  overlay: { position: 'fixed' as const, inset: 0, background: 'var(--overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 },
  modal: { background: 'var(--surface)', borderRadius: 12, padding: '24px', width: 420, boxShadow: 'var(--shadow)' },
  modalHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 16, fontWeight: 600, color: 'var(--text)' },
  modalClose: { fontSize: 20, color: 'var(--text-muted)', cursor: 'pointer', lineHeight: 1 },
  twoField: { gap: 12, marginBottom: 14 },
  field: { marginBottom: 14 },
  label: { display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 500 },
  input: { width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 13, color: 'var(--text)', boxSizing: 'border-box' as const, background: 'var(--surface)' },
  formError: { fontSize: 12, color: 'var(--danger)', marginBottom: 12, background: 'color-mix(in srgb, var(--danger) 12%, transparent)', padding: '8px 12px', borderRadius: 8 },
  modalFooter: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 },
};
