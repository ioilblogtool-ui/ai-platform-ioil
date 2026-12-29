'use client';

import { useEffect, useState } from 'react';
import { localDateString } from '@/lib/date';
import { getModuleRecords, createModuleRecord, deleteModuleRecord, generateMyAiReport, getMyAiReports, getMyAiReport, ModuleRecord, AiReport } from '@/lib/api';
import Icon from '@/components/Icon';
import ReportBasis from '@/components/my-ai/ReportBasis';
import { clickable } from '@/lib/clickable';
import { countDays, withinDays } from '@/lib/my-ai/recent-days';

const EXERCISE_TYPES = ['달리기', '걷기', '헬스', '수영', '자전거', '요가', '필라테스', '기타'];
const emptyForm = () => ({ weight: '', sleep: '', exercise_type: '', exercise_min: '', memo: '', recorded_at: localDateString() });

const PAGE = 14; // 처음에 보이는 기록 수, '더 보기'로 늘어나는 수

export default function HealthPage() {
  const [records, setRecords]     = useState<ModuleRecord[]>([]);
  const [shown, setShown]         = useState(PAGE);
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
        getModuleRecords('health'),
        getMyAiReports({ module_key: 'health', limit: 1 }),
      ]);
      setRecords(rec.data ?? []);
      const latest: AiReport | undefined = rpt.data?.[0];
      if (latest) { setReport(latest); const full = await getMyAiReport(latest.id); setReportContent(full.data?.content ?? ''); }
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, []);

  // 최근 7일 평균
  const recent7 = withinDays(records, localDateString());
  const avgWeight = recent7.filter(r => r.data.weight).reduce((s, r, _, a) => s + Number(r.data.weight) / a.length, 0);
  const avgSleep  = recent7.filter(r => r.data.sleep ).reduce((s, r, _, a) => s + Number(r.data.sleep)  / a.length, 0);
  const exerciseDays = countDays(recent7.filter(r => Number(r.data.exercise_min) > 0));

  async function handleSave() {
    if (!form.weight && !form.sleep && !form.exercise_min) { setFormError('체중, 수면, 운동 중 하나 이상을 입력해주세요.'); return; }
    setSaving(true); setFormError('');
    try {
      await createModuleRecord({ module_key: 'health', data: { weight: form.weight ? Number(form.weight) : null, sleep: form.sleep ? Number(form.sleep) : null, exercise_type: form.exercise_type || null, exercise_min: form.exercise_min ? Number(form.exercise_min) : null, memo: form.memo.trim() || null }, recorded_at: form.recorded_at });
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
    try { const res = await generateMyAiReport('health'); setReport(res.data); setReportContent(res.data.content ?? ''); }
    catch (e: any) { alert('리포트 생성 실패: ' + e.message); }
    finally { setGenerating(false); }
  }

  if (loading) return <div style={s.center}>불러오는 중...</div>;
  if (error)   return <div style={s.center} {...clickable(load)}><Icon name="alert" /> {error} — 다시 시도</div>;

  return (
    <div>
      <div className="ui-head" style={s.pageHeader}>
        <div>
          <div style={s.breadcrumb}>나만의 AI › 건강</div>
          <div style={s.title}><Icon name="dumbbell" /> 건강</div>
          <div style={s.sub}>기록 {records.length}개 · 주간 AI 리포트</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={s.btnSecondary} onClick={() => { setForm(emptyForm()); setFormError(''); setModalOpen(true); }}>+ 오늘 기록</button>
          <button style={{ ...s.btnPrimary, opacity: generating ? 0.7 : 1 }} onClick={handleGenerate} disabled={generating}>{generating ? '생성 중...' : 'AI 리포트 생성'}</button>
        </div>
      </div>

      {/* 최근 7일 통계 */}
      <div className="ui-cols-3" style={s.threeCol}>
        {[
          { label: '평균 체중 (7일)', value: avgWeight ? `${avgWeight.toFixed(1)} kg` : '—', sub: '최근 7일 평균' },
          { label: '평균 수면 (7일)', value: avgSleep  ? `${avgSleep.toFixed(1)} h`  : '—', sub: '권장 7-9h' },
          { label: '운동 일수 (7일)', value: `${exerciseDays}일`, sub: exerciseDays >= 3 ? '목표 달성' : '목표 3일 이상' },
        ].map((st, i) => (
          <div key={i} style={s.statCard}>
            <div style={s.statLabel}>{st.label}</div>
            <div style={s.statValue}>{st.value}</div>
            <div style={s.statSub}>{st.sub}</div>
          </div>
        ))}
      </div>

      <div className="ui-cols-2" style={s.twoCol}>
        {/* 기록 목록 */}
        <div style={s.card}>
          <div style={s.cardTitle}>건강 기록<span style={s.cardAction} {...clickable(() => { setForm(emptyForm()); setFormError(''); setModalOpen(true); })}>+ 추가</span></div>
          {records.length === 0 ? <div style={s.empty}>오늘의 건강 기록을 시작해보세요.</div> : records.slice(0, shown).map(rec => {
            const d = rec.data;
            return (
              <div key={rec.id} style={s.row}>
                <div style={s.rowDate}>{rec.recorded_at}</div>
                <div style={s.rowInfo}>
                  <div style={s.rowChips}>
                    {d.weight    && <span style={{ ...s.chip, color: 'var(--text)', background: 'var(--surface-raised)' }}><Icon name="scale" /> {d.weight}kg</span>}
                    {d.sleep     && <span style={{ ...s.chip, color: 'var(--info)', background: 'color-mix(in srgb, var(--info) 12%, transparent)' }}><Icon name="moon" /> {d.sleep}h</span>}
                    {d.exercise_min && <span style={{ ...s.chip, color: 'var(--success)', background: 'color-mix(in srgb, var(--success) 12%, transparent)' }}><Icon name="activity" /> {d.exercise_type || '운동'} {d.exercise_min}분</span>}
                  </div>
                  {d.memo && <div style={s.rowMemo}>{d.memo}</div>}
                </div>
                <span style={s.delBtn} {...clickable(() => handleDelete(rec.id))}>×</span>
              </div>
            );
          })}
          {records.length > shown && <div style={s.more}><button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setShown(shown + PAGE)}>이전 기록 더 보기 ({records.length - shown}개 남음)</button></div>}
        </div>

        {/* AI 리포트 */}
        <div style={s.card}>
          <div style={s.cardTitle}>AI 주간 리포트{report && <span style={s.reportDate}>{new Date(report.generated_at).toLocaleDateString('ko-KR')}</span>}</div>
          {reportContent ? <><ReportBasis report={report} /><div style={s.reportPreview}>{reportContent}</div></> : <div style={s.emptyReport}><div style={s.emptyIcon}><Icon name="dumbbell" /></div><div style={s.emptyText}>기록을 쌓은 후 AI 리포트를 생성해보세요.</div></div>}
        </div>
      </div>

      {modalOpen && (
        <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <div className="ui-dialog" style={s.modal}>
            <div style={s.modalHeader}><span style={s.modalTitle}>오늘의 건강 기록</span><span style={s.modalClose} {...clickable(() => setModalOpen(false))}>×</span></div>
            <div className="ui-cols-2" style={s.twoField}>
              <div><label style={s.label}>체중 (kg)</label><input style={s.input} type="number" step="0.1" placeholder="68.5" value={form.weight} onChange={e => setForm(f => ({ ...f, weight: e.target.value }))} /></div>
              <div><label style={s.label}>수면 (시간)</label><input style={s.input} type="number" step="0.5" placeholder="7.5" value={form.sleep} onChange={e => setForm(f => ({ ...f, sleep: e.target.value }))} /></div>
            </div>
            <div className="ui-cols-2" style={s.twoField}>
              <div><label style={s.label}>운동 종류</label><select style={s.input} value={form.exercise_type} onChange={e => setForm(f => ({ ...f, exercise_type: e.target.value }))}><option value="">선택 안 함</option>{EXERCISE_TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
              <div><label style={s.label}>운동 시간 (분)</label><input style={s.input} type="number" placeholder="30" value={form.exercise_min} onChange={e => setForm(f => ({ ...f, exercise_min: e.target.value }))} /></div>
            </div>
            <div style={s.field}><label style={s.label}>메모</label><input style={s.input} placeholder="오늘 컨디션, 특이사항..." value={form.memo} onChange={e => setForm(f => ({ ...f, memo: e.target.value }))} /></div>
            <div style={s.field}><label style={s.label}>날짜</label><input style={s.input} type="date" value={form.recorded_at} onChange={e => setForm(f => ({ ...f, recorded_at: e.target.value }))} /></div>
            {formError && <div style={s.formError}>{formError}</div>}
            <div style={s.modalFooter}><button style={s.btnSecondary} onClick={() => setModalOpen(false)}>취소</button><button style={{ ...s.btnPrimary, opacity: saving ? 0.7 : 1 }} onClick={handleSave} disabled={saving}>{saving ? '저장 중...' : '저장'}</button></div>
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
  row: { display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid var(--border)' },
  rowDate: { fontSize: 12, color: 'var(--text-muted)', flexShrink: 0, width: 68 },
  rowInfo: { flex: 1, minWidth: 0 },
  rowChips: { display: 'flex', gap: 5, flexWrap: 'wrap' as const },
  chip: { fontSize: 12, padding: '2px 7px', borderRadius: 4, fontWeight: 500 },
  rowMemo: { fontSize: 12, color: 'var(--text-muted)', marginTop: 3 },
  more: { paddingTop: 12, textAlign: 'center' },
  delBtn: { fontSize: 16, color: 'var(--text-muted)', cursor: 'pointer', flexShrink: 0 },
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
