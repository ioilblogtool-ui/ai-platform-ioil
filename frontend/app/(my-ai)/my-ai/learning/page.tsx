'use client';

import { useEffect, useState } from 'react';
import { localDateString } from '@/lib/date';
import { getModuleRecords, createModuleRecord, deleteModuleRecord, generateMyAiReport, getMyAiReports, getMyAiReport, ModuleRecord, AiReport } from '@/lib/api';
import Icon from '@/components/Icon';
import ReportBasis from '@/components/my-ai/ReportBasis';
import { clickable } from '@/lib/clickable';
import { countDays, withinDays } from '@/lib/my-ai/recent-days';
import { ofSubject, sameSubject, studySubjects, studyTime } from '@/lib/my-ai/study-subjects';

const emptyForm = () => ({ subject: '', goal: '', study_min: '', progress: '', memo: '', recorded_at: localDateString() });

const PAGE = 14; // 처음에 보이는 기록 수, '더 보기'로 늘어나는 수
const SUBJECTS = 8; // 처음에 보이는 과목 수

export default function LearningPage() {
  const [records, setRecords]     = useState<ModuleRecord[]>([]);
  const [shown, setShown]         = useState(PAGE);
  const [picked, setPicked]       = useState<string | null>(null); // 모아 볼 과목. null이면 전체
  const [allSubjects, setAllSubjects] = useState(false);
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
        getModuleRecords('learning'),
        getMyAiReports({ module_key: 'learning', limit: 1 }),
      ]);
      setRecords(rec.data ?? []);
      const latest: AiReport | undefined = rpt.data?.[0];
      if (latest) { setReport(latest); const full = await getMyAiReport(latest.id); setReportContent(full.data?.content ?? ''); }
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, []);

  // 최근 7일 통계
  const recent7 = withinDays(records, localDateString());
  const totalMins = recent7.reduce((s, r) => s + (Number(r.data.study_min) || 0), 0);
  const subjectTimes = studySubjects(records, localDateString());
  const subjects = subjectTimes.map(t => t.subject);
  const studyDays = countDays(recent7.filter(r => Number(r.data.study_min) > 0));

  // 고른 과목의 기록을 모두 지웠으면 전체로 돌아간다
  const active = subjectTimes.find(t => picked && sameSubject(t.subject, picked))?.subject ?? null;
  const listed = active ? ofSubject(records, active) : records;

  function pick(subject: string | null) { setPicked(subject); setShown(PAGE); }

  async function handleSave() {
    if (!form.subject.trim()) { setFormError('과목/목표를 입력해주세요.'); return; }
    if (!form.study_min) { setFormError('공부 시간을 입력해주세요.'); return; }
    setSaving(true); setFormError('');
    try {
      await createModuleRecord({ module_key: 'learning', record_type: form.subject.trim(), data: { subject: form.subject.trim(), goal: form.goal.trim() || null, study_min: Number(form.study_min), progress: form.progress.trim() || null, memo: form.memo.trim() || null }, recorded_at: form.recorded_at });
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
    try { const res = await generateMyAiReport('learning'); setReport(res.data); setReportContent(res.data.content ?? ''); }
    catch (e: any) { alert('리포트 생성 실패: ' + e.message); }
    finally { setGenerating(false); }
  }

  if (loading) return <div style={s.center}>불러오는 중...</div>;
  if (error)   return <div style={s.center} {...clickable(load)}><Icon name="alert" /> {error} — 다시 시도</div>;

  return (
    <div>
      <div className="ui-head" style={s.pageHeader}>
        <div>
          <div style={s.breadcrumb}>나만의 AI › 학습</div>
          <div style={s.title}><Icon name="book" /> 학습</div>
          <div style={s.sub}>기록 {records.length}개 · 과목 {subjects.length}개 · 주간 AI 리포트</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={s.btnSecondary} onClick={() => { setForm(emptyForm()); setFormError(''); setModalOpen(true); }}>+ 학습 기록</button>
          <button style={{ ...s.btnPrimary, opacity: generating ? 0.7 : 1 }} onClick={handleGenerate} disabled={generating}>{generating ? '생성 중...' : 'AI 리포트 생성'}</button>
        </div>
      </div>

      {/* 통계 */}
      <div className="ui-cols-3" style={s.threeCol}>
        {[
          { label: '학습 시간 (7일)', value: totalMins > 0 ? `${Math.floor(totalMins / 60)}h ${totalMins % 60}m` : '—', sub: `${studyDays}일 학습` },
          { label: '일평균 학습 시간 (7일)', value: studyDays > 0 ? `${Math.round(totalMins / studyDays)}분`  : '—', sub: '학습일 기준' },
          { label: '진행 중 과목',      value: `${subjects.length}개`, sub: subjects.slice(0, 2).join(', ') || '—' },
        ].map((st, i) => (
          <div key={i} style={s.statCard}>
            <div style={s.statLabel}>{st.label}</div>
            <div style={s.statValue}>{st.value}</div>
            <div style={s.statSub}>{st.sub}</div>
          </div>
        ))}
      </div>

      {/* 과목별 시간. 누르면 아래 기록을 그 과목만 보인다 */}
      {subjectTimes.length > 0 && (
        <div style={{ ...s.card, marginBottom: 16 }}>
          <div style={s.cardTitle}>과목별 학습 시간</div>
          <div role="group" aria-label="과목별로 보기" style={s.subjects}>
            <button type="button" className={`ui-btn ui-btn-sm ${active ? '' : 'ui-btn-primary'}`} aria-pressed={!active} onClick={() => pick(null)}>전체</button>
            {(allSubjects ? subjectTimes : subjectTimes.slice(0, SUBJECTS)).map(t => (
              <button key={t.subject} type="button" className={`ui-btn ui-btn-sm ${active === t.subject ? 'ui-btn-primary' : ''}`} aria-pressed={active === t.subject} onClick={() => pick(t.subject)} style={s.subject}>
                <span style={s.subjectName}>{t.subject}</span>
                <span style={{ flexShrink: 0, fontWeight: 400 }}>30일 {studyTime(t.recent)} · 전체 {studyTime(t.minutes)}</span>
              </button>
            ))}
            {subjectTimes.length > SUBJECTS && <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setAllSubjects(!allSubjects)}>{allSubjects ? '접기' : `과목 ${subjectTimes.length - SUBJECTS}개 더`}</button>}
          </div>
        </div>
      )}

      <div className="ui-cols-2" style={s.twoCol}>
        {/* 학습 기록 */}
        <div style={s.card}>
          <div style={s.cardTitle}><span style={s.subjectName}>학습 기록{active && ` · ${active} ${listed.length}개`}</span><span style={s.cardAction} {...clickable(() => { setForm(emptyForm()); setFormError(''); setModalOpen(true); })}>+ 추가</span></div>
          {records.length === 0 ? <div style={s.empty}>오늘의 학습을 기록해보세요.</div> : listed.slice(0, shown).map(rec => {
            const d = rec.data;
            return (
              <div key={rec.id} style={s.row}>
                <div style={s.rowDate}>{rec.recorded_at}</div>
                <div style={s.rowInfo}>
                  <div style={s.rowTitle}>{d.subject}</div>
                  <div style={s.rowMeta}>
                    <span style={s.timeChip}><Icon name="timer" /> {studyTime(Number(d.study_min) || 0)}</span>
                    {d.goal     && <span>목표: {d.goal}</span>}
                    {d.progress && <span>진도: {d.progress}</span>}
                  </div>
                  {d.memo && <div style={s.rowDetail}>{d.memo}</div>}
                </div>
                <span style={s.delBtn} {...clickable(() => handleDelete(rec.id))}>×</span>
              </div>
            );
          })}
          {listed.length > shown && <div style={s.more}><button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setShown(shown + PAGE)}>이전 기록 더 보기 ({listed.length - shown}개 남음)</button></div>}
        </div>

        {/* AI 리포트 */}
        <div style={s.card}>
          <div style={s.cardTitle}>AI 주간 리포트{report && <span style={s.reportDate}>{new Date(report.generated_at).toLocaleDateString('ko-KR')}</span>}</div>
          {reportContent ? <><ReportBasis report={report} /><div style={s.reportPreview}>{reportContent}</div></> : <div style={s.emptyReport}><div style={s.emptyIcon}><Icon name="book" /></div><div style={s.emptyText}>학습 기록 후 AI 분석을 받아보세요.</div></div>}
        </div>
      </div>

      {modalOpen && (
        <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <div className="ui-dialog" style={s.modal}>
            <div style={s.modalHeader}><span style={s.modalTitle}>학습 기록 추가</span><span style={s.modalClose} {...clickable(() => setModalOpen(false))}>×</span></div>
            <div className="ui-cols-2" style={s.twoField}>
              <div><label style={s.label}>과목 / 목표 *</label><input style={s.input} placeholder="예: 영어, 자격증, Next.js" value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} list="subject-list" />{subjects.length > 0 && <datalist id="subject-list">{subjects.map(s => <option key={s} value={s} />)}</datalist>}</div>
              <div><label style={s.label}>날짜</label><input style={s.input} type="date" value={form.recorded_at} onChange={e => setForm(f => ({ ...f, recorded_at: e.target.value }))} /></div>
            </div>
            <div className="ui-cols-2" style={s.twoField}>
              <div><label style={s.label}>공부 시간 (분) *</label><input style={s.input} type="number" placeholder="90" value={form.study_min} onChange={e => setForm(f => ({ ...f, study_min: e.target.value }))} /></div>
              <div><label style={s.label}>오늘의 진도</label><input style={s.input} placeholder="예: 3장 완독, p.120~150" value={form.progress} onChange={e => setForm(f => ({ ...f, progress: e.target.value }))} /></div>
            </div>
            <div style={s.field}><label style={s.label}>학습 목표 (이번 달)</label><input style={s.input} placeholder="예: TOEIC 900점, AWS SAA 취득" value={form.goal} onChange={e => setForm(f => ({ ...f, goal: e.target.value }))} /></div>
            <div style={s.field}><label style={s.label}>메모</label><input style={s.input} placeholder="오늘 배운 것, 느낀 점..." value={form.memo} onChange={e => setForm(f => ({ ...f, memo: e.target.value }))} /></div>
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
  subjects: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  subject: { maxWidth: '100%', gap: 8 },
  subjectName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  card: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px' },
  cardTitle: { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  cardAction: { fontSize: 12, color: 'var(--text)', cursor: 'pointer', fontWeight: 400 },
  empty: { fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' as const, padding: '20px 0' },
  emptyReport: { textAlign: 'center' as const, padding: '24px 0' },
  emptyIcon: { fontSize: 24, marginBottom: 8 },
  emptyText: { fontSize: 12, color: 'var(--text-muted)' },
  row: { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '9px 0', borderBottom: '1px solid var(--border)' },
  rowDate: { fontSize: 12, color: 'var(--text-muted)', flexShrink: 0, width: 68, paddingTop: 1 },
  rowInfo: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 13, fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  rowMeta: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', marginTop: 3, flexWrap: 'wrap' as const },
  timeChip: { color: 'var(--text)', background: 'var(--surface-raised)', padding: '1px 6px', borderRadius: 4, fontWeight: 600, fontSize: 12 },
  rowDetail: { fontSize: 12, color: 'var(--text-muted)', marginTop: 3 },
  more: { paddingTop: 12, textAlign: 'center' },
  delBtn: { fontSize: 16, color: 'var(--text-muted)', cursor: 'pointer', flexShrink: 0 },
  reportDate: { fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 },
  reportPreview: { background: 'var(--bg)', borderRadius: 8, padding: '14px', fontSize: 13, lineHeight: 1.85, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' as const },
  overlay: { position: 'fixed' as const, inset: 0, background: 'var(--overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 },
  modal: { background: 'var(--surface)', borderRadius: 12, padding: '24px', width: 440, boxShadow: 'var(--shadow)' },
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
