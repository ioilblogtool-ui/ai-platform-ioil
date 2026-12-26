'use client';

import { useEffect, useState } from 'react';
import {
  getKeywords, createKeyword, deleteKeyword,
  generateMyAiReport, getMyAiReports, getMyAiReport,
  UserKeyword, AiReport,
} from '@/lib/api';
import Icon from '@/components/Icon';
import ReportBasis from '@/components/my-ai/ReportBasis';
import { clickable } from '@/lib/clickable';

const CATEGORIES = ['경제', '부동산', '주식', 'AI·기술', '정치', '사회', '육아', '건강', '기타'];

export default function NewsPage() {
  const [keywords, setKeywords]   = useState<UserKeyword[]>([]);
  const [report, setReport]       = useState<AiReport | null>(null);
  const [reportContent, setReportContent] = useState('');
  const [loading, setLoading]     = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError]         = useState('');

  const [addOpen, setAddOpen]     = useState(false);
  const [newKw, setNewKw]         = useState('');
  const [newCat, setNewCat]       = useState('');
  const [saving, setSaving]       = useState(false);
  const [formError, setFormError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [kwRes, rptRes] = await Promise.all([
        getKeywords(),
        getMyAiReports({ module_key: 'news', limit: 1 }),
      ]);
      setKeywords(kwRes.data ?? []);
      const latest: AiReport | undefined = rptRes.data?.[0];
      if (latest) {
        setReport(latest);
        const full = await getMyAiReport(latest.id);
        setReportContent(full.data?.content ?? '');
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleAdd() {
    if (!newKw.trim()) { setFormError('키워드를 입력해주세요.'); return; }
    setSaving(true);
    setFormError('');
    try {
      await createKeyword({ keyword: newKw.trim(), category: newCat || undefined });
      setNewKw('');
      setNewCat('');
      setAddOpen(false);
      load();
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, keyword: string) {
    if (!confirm(`"${keyword}" 키워드를 삭제하시겠습니까?`)) return;
    try {
      await deleteKeyword(id);
      load();
    } catch (e: any) {
      alert(e.message);
    }
  }

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await generateMyAiReport('news');
      setReport(res.data);
      setReportContent(res.data.content ?? '');
    } catch (e: any) {
      alert('리포트 생성 실패: ' + e.message);
    } finally {
      setGenerating(false);
    }
  }

  if (loading) return <div style={s.center}>불러오는 중...</div>;
  if (error)   return <div style={s.center} onClick={load} role="button"><Icon name="alert" /> {error} — 다시 시도</div>;

  return (
    <div>
      <div className="ui-head" style={s.pageHeader}>
        <div>
          <div style={s.breadcrumb}>나만의 AI › 뉴스 브리핑</div>
          <div style={s.title}><Icon name="news" /> 뉴스 브리핑</div>
          <div style={s.sub}>관심 키워드 {keywords.length}개 · 만들 때마다 웹을 최대 5번 검색합니다 (검색 요금 최대 약 $0.05 별도)</div>
        </div>
        <button
          style={{ ...s.btnPrimary, opacity: generating ? 0.7 : 1 }}
          onClick={handleGenerate}
          disabled={generating}
        >
          {generating ? '생성 중...' : 'AI 브리핑 생성'}
        </button>
      </div>

      {/* 키워드 관리 */}
      <div style={s.card}>
        <div style={s.cardTitle}>
          관심 키워드
          <span style={s.cardAction} {...clickable(() => { setAddOpen(true); setFormError(''); })}>+ 추가</span>
        </div>
        {keywords.length === 0 ? (
          <div style={s.empty}>등록된 키워드가 없습니다.<br />"+ 추가"로 관심 키워드를 등록해보세요.</div>
        ) : (
          <div style={s.keywordRow}>
            {keywords.map(kw => (
              <div key={kw.id} style={s.kwChip}>
                {kw.category && <span style={s.kwCat}>{kw.category}</span>}
                {kw.keyword}
                <span style={s.kwRemove} {...clickable(() => handleDelete(kw.id, kw.keyword))}>×</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 최신 리포트 */}
      {report ? (
        <div style={s.card}>
          <div style={s.cardTitle}>
            최신 브리핑 — {report.title}
            <span style={s.reportDate}>{new Date(report.generated_at).toLocaleDateString('ko-KR')}</span>
          </div>
          <ReportBasis report={report} />
          <div style={s.reportPreview}>{reportContent}</div>
        </div>
      ) : (
        <div style={{ ...s.card, ...s.emptyReport }}>
          <div style={s.emptyReportIcon}><Icon name="news" /></div>
          <div style={s.emptyReportText}>아직 생성된 브리핑이 없습니다</div>
          <div style={s.emptyReportSub}>키워드를 등록한 뒤 "AI 브리핑 생성"을 눌러보세요.</div>
          <button
            style={{ ...s.btnPrimary, marginTop: 14, opacity: generating ? 0.7 : 1 }}
            onClick={handleGenerate}
            disabled={generating}
          >
            {generating ? '생성 중...' : '지금 생성하기'}
          </button>
        </div>
      )}

      {/* 키워드 추가 모달 */}
      {addOpen && (
        <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) setAddOpen(false); }}>
          <div className="ui-dialog" style={s.modal}>
            <div style={s.modalHeader}>
              <span style={s.modalTitle}>키워드 추가</span>
              <span style={s.modalClose} {...clickable(() => setAddOpen(false))}>×</span>
            </div>

            <div style={s.field}>
              <label style={s.label}>키워드</label>
              <input
                style={s.input}
                placeholder="예: 반도체, 금리인하, 부동산"
                value={newKw}
                onChange={e => setNewKw(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleAdd(); }}
                autoFocus
              />
            </div>

            <div style={s.field}>
              <label style={s.label}>카테고리 (선택)</label>
              <div style={s.catGrid}>
                {CATEGORIES.map(cat => (
                  <div
                    key={cat}
                    className="ui-chip" style={{ ...s.catChip, ...(newCat === cat ? s.catChipActive : {}) }}
                    {...clickable(() => setNewCat(prev => prev === cat ? '' : cat))}
                  >
                    {cat}
                  </div>
                ))}
              </div>
            </div>

            {formError && <div style={s.formError}>{formError}</div>}

            <div style={s.modalFooter}>
              <button style={s.btnSecondary} onClick={() => setAddOpen(false)}>취소</button>
              <button style={{ ...s.btnPrimary, opacity: saving ? 0.7 : 1 }} onClick={handleAdd} disabled={saving}>
                {saving ? '추가 중...' : '추가'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  center:         { display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200, color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer' },
  pageHeader:     { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  breadcrumb:     { fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 },
  title:          { fontSize: 20, fontWeight: 600, color: 'var(--text)' },
  sub:            { fontSize: 12, color: 'var(--text-muted)', marginTop: 2 },
  btnPrimary:     { fontSize: 12, padding: '7px 14px', borderRadius: 8, border: 'none', background: 'var(--action)', color: 'var(--on-action)', cursor: 'pointer' },
  btnSecondary:   { fontSize: 12, padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' },
  card:           { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px', marginBottom: 14 },
  cardTitle:      { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  cardAction:     { fontSize: 12, color: 'var(--text)', cursor: 'pointer', fontWeight: 400 },
  empty:          { fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' as const, padding: '16px 0', lineHeight: 1.8 },
  emptyReport:    { textAlign: 'center' as const, padding: '32px 16px' },
  emptyReportIcon:{ fontSize: 32, marginBottom: 10 },
  emptyReportText:{ fontSize: 14, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 },
  emptyReportSub: { fontSize: 12, color: 'var(--text-muted)' },
  keywordRow:     { display: 'flex', gap: 8, flexWrap: 'wrap' as const },
  kwChip:         { display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid var(--border)', borderRadius: 999, fontSize: 12, color: 'var(--text-secondary)', background: 'var(--bg)' },
  kwCat:          { fontSize: 12, color: 'var(--text)', background: 'var(--surface-raised)', padding: '1px 5px', borderRadius: 4, marginRight: 2 },
  kwRemove:       { fontSize: 14, color: 'var(--text-muted)', cursor: 'pointer', lineHeight: 1, marginLeft: 2 },
  reportDate:     { fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 },
  reportPreview:  { background: 'var(--bg)', borderRadius: 8, padding: '14px', fontSize: 13, lineHeight: 1.85, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' as const },
  overlay:        { position: 'fixed' as const, inset: 0, background: 'var(--overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 },
  modal:          { background: 'var(--surface)', borderRadius: 12, padding: '24px', width: 400, boxShadow: 'var(--shadow)' },
  modalHeader:    { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle:     { fontSize: 16, fontWeight: 600, color: 'var(--text)' },
  modalClose:     { fontSize: 20, color: 'var(--text-muted)', cursor: 'pointer', lineHeight: 1 },
  field:          { marginBottom: 14 },
  label:          { display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 500 },
  input:          { width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 13, color: 'var(--text)', boxSizing: 'border-box' as const, background: 'var(--surface)' },
  catGrid:        { display: 'flex', flexWrap: 'wrap' as const, gap: 6 },
  catChip:        { padding: '5px 11px', borderRadius: 12, fontSize: 12, border: '1px solid var(--border)', color: 'var(--text-secondary)', cursor: 'pointer', background: 'var(--bg)' },
  catChipActive:  { background: 'var(--surface-raised)', borderColor: 'var(--text)', color: 'var(--text)', fontWeight: 600 },
  formError:      { fontSize: 12, color: 'var(--danger)', marginBottom: 12, background: 'color-mix(in srgb, var(--danger) 12%, transparent)', padding: '8px 12px', borderRadius: 8 },
  modalFooter:    { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 },
};
