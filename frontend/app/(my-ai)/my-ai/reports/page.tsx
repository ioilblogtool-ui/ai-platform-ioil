'use client';

import { useEffect, useState } from 'react';
import { getMyAiReports, getMyAiReport, AiReport } from '@/lib/api';
import Icon from '@/components/Icon';
import ReportBasis from '@/components/my-ai/ReportBasis';
import { usePhoneDetail } from '@/hooks/usePhoneDetail';
import { clickable } from '@/lib/clickable';

function MdView({ content }: { content: string }) {
  if (!content) return <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '20px 0', textAlign: 'center' as const }}>내용이 없습니다.</div>;

  const bold = (t: string): React.ReactNode[] =>
    t.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
      p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p
    );

  const lines = content.split('\n');
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (/^---+$/.test(line.trim())) {
      nodes.push(<hr key={i} style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '14px 0' }} />);
      i++; continue;
    }
    if (line.startsWith('# ')) {
      nodes.push(<div key={i} style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)', margin: '0 0 10px', lineHeight: 1.4 }}>{bold(line.slice(2))}</div>);
      i++; continue;
    }
    if (line.startsWith('## ')) {
      nodes.push(<div key={i} style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', margin: '16px 0 6px', lineHeight: 1.4 }}>{bold(line.slice(3))}</div>);
      i++; continue;
    }
    if (line.startsWith('### ')) {
      nodes.push(<div key={i} style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', margin: '12px 0 4px' }}>{bold(line.slice(4))}</div>);
      i++; continue;
    }
    if (line.startsWith('> ')) {
      nodes.push(
        <div key={i} style={{ borderLeft: '3px solid var(--text)', paddingLeft: 10, margin: '6px 0', color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.65 }}>
          {bold(line.slice(2))}
        </div>
      );
      i++; continue;
    }
    if (line.startsWith('- ')) {
      nodes.push(
        <div key={i} style={{ display: 'flex', gap: 7, margin: '3px 0', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
          <span style={{ color: 'var(--text)', flexShrink: 0 }}>•</span>
          <span>{bold(line.slice(2))}</span>
        </div>
      );
      i++; continue;
    }
    if (line.startsWith('|')) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith('|')) { rows.push(lines[i]); i++; }
      const parsed = rows.filter(r => !/^[\s|:-]+$/.test(r)).map(r => r.split('|').filter((_, j) => j > 0 && j < r.split('|').length - 1).map(c => c.trim()));
      nodes.push(
        <div key={`t${i}`} style={{ overflowX: 'auto', margin: '8px 0' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            {parsed.map((row, ri) => (
              <tr key={ri} style={{ background: ri === 0 ? 'var(--surface-raised)' : ri % 2 === 0 ? 'var(--surface)' : 'var(--surface)' }}>
                {row.map((cell, ci) => (
                  <td key={ci} style={{ padding: '5px 8px', border: '1px solid var(--border)', color: ri === 0 ? 'var(--text)' : 'var(--text-secondary)', fontWeight: ri === 0 ? 700 : 400 }}>
                    {bold(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </table>
        </div>
      );
      continue;
    }
    if (line.trim() === '') {
      nodes.push(<div key={i} style={{ height: 6 }} />);
    } else {
      nodes.push(<div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.75, marginBottom: 2 }}>{bold(line)}</div>);
    }
    i++;
  }
  return <>{nodes}</>;
}

const MODULE_META: Record<string, { label: string; dot: string; icon: string }> = {
  assets:     { label: '자산 관리',    dot: 'var(--warning)', icon: 'wallet' },
  budget:     { label: '가계부',       dot: 'var(--success)', icon: 'chart' },
  realestate: { label: '부동산',       dot: 'var(--info)', icon: 'home' },
  portfolio:  { label: '투자',         dot: 'var(--success)', icon: 'trend-up' },
  parenting:  { label: '육아',         dot: 'var(--text)', icon: 'baby' },
  health:     { label: '건강',         dot: 'var(--danger)', icon: 'dumbbell' },
  career:     { label: '커리어',       dot: 'var(--warning)', icon: 'briefcase' },
  learning:   { label: '학습',         dot: 'var(--text-muted)', icon: 'book' },
  news:       { label: '뉴스 브리핑',  dot: 'var(--info)', icon: 'news' },
};

const REPORT_TYPE_LABELS: Record<string, string> = {
  daily: '일간', weekly: '주간', monthly: '월간',
};

const TYPE_COLORS: Record<string, { color: string; bg: string }> = {
  daily:   { color: 'var(--info)', bg: 'color-mix(in srgb, var(--info) 12%, transparent)' },
  weekly:  { color: 'var(--success)', bg: 'color-mix(in srgb, var(--success) 12%, transparent)' },
  monthly: { color: 'var(--warning)', bg: 'color-mix(in srgb, var(--warning) 12%, transparent)' },
};

function timeAgo(dt: string): string {
  const diff = Date.now() - new Date(dt).getTime();
  const h = Math.floor(diff / 3_600_000);
  if (h < 1) return `${Math.floor(diff / 60_000)}분 전`;
  if (h < 24) return `${h}시간 전`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}일 전`;
  return new Date(dt).toLocaleDateString('ko-KR');
}

const ALL_MODULES = ['전체', ...Object.keys(MODULE_META)];
const PAGE_SIZE = 20;

export default function ReportsPage() {
  const [reports, setReports]     = useState<AiReport[]>([]);
  const [total, setTotal]         = useState(0);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState('');
  const [moduleFilter, setModuleFilter] = useState('전체');
  const [offset, setOffset]       = useState(0);

  // 상세 패널
  const [selected, setSelected]   = useState<AiReport | null>(null);
  const [detailContent, setDetailContent] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);

  async function load(mod: string, off: number) {
    setLoading(true);
    setError('');
    try {
      const res = await getMyAiReports({
        module_key: mod === '전체' ? undefined : mod,
        limit: PAGE_SIZE,
        offset: off,
      });
      setReports(res.data ?? []);
      setTotal(res.total ?? 0);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(moduleFilter, offset); }, [moduleFilter, offset]);

  function changeModule(mod: string) {
    setModuleFilter(mod);
    setOffset(0);
    setSelected(null);
    setDetailContent('');
  }

  const closeDetail = () => { setSelected(null); setDetailContent(''); };
  const phone = usePhoneDetail(closeDetail);

  async function openDetail(report: AiReport) {
    setSelected(report);
    setDetailContent('');
    setDetailLoading(true);
    try {
      const full = await getMyAiReport(report.id);
      setDetailContent(full.data?.content ?? '');
    } catch {
      setDetailContent('내용을 불러올 수 없습니다.');
    } finally {
      setDetailLoading(false);
    }
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <div className="ui-pair-page" data-open={phone.open || undefined}>
      <div className="ui-head" style={s.pageHeader}>
        <div>
          <div style={s.breadcrumb}>나만의 AI › 리포트 아카이브</div>
          <div style={s.title}><Icon name="clipboard" /> 리포트 아카이브</div>
          <div style={s.sub}>총 {total}개의 AI 리포트</div>
        </div>
      </div>

      {/* 모듈 필터 */}
      <div style={s.tabRow}>
        {ALL_MODULES.map(mod => {
          const meta = MODULE_META[mod];
          return (
            <button
              key={mod}
              style={{ ...s.tab, ...(moduleFilter === mod ? s.tabActive : {}) }}
              onClick={() => changeModule(mod)}
            >
              {meta ? meta.label : '전체'}
            </button>
          );
        })}
      </div>

      <div className={selected ? 'ui-cols-2 ui-pair' : undefined} data-open={phone.open || undefined} style={selected ? s.splitLayout : {}}>
        {/* 리포트 목록 */}
        <div style={selected ? s.listPanel : {}}>
          {loading ? (
            <div style={s.center}>불러오는 중...</div>
          ) : error ? (
            <div style={s.center} onClick={() => load(moduleFilter, offset)} role="button"><Icon name="alert" /> {error} — 다시 시도</div>
          ) : reports.length === 0 ? (
            <div style={s.emptyWrap}>
              <div style={s.emptyIcon}><Icon name="clipboard" /></div>
              <div style={s.emptyText}>아직 생성된 리포트가 없습니다</div>
              <div style={s.emptySub}>각 모듈 페이지에서 AI 리포트를 생성해보세요.</div>
            </div>
          ) : (
            <>
              <div style={s.reportList}>
                {reports.map(r => {
                  const meta = MODULE_META[r.module_key];
                  const typeC = TYPE_COLORS[r.report_type] ?? TYPE_COLORS.monthly;
                  const isActive = selected?.id === r.id;
                  return (
                    <div
                      key={r.id}
                      style={{ ...s.reportItem, ...(isActive ? s.reportItemActive : {}) }}
                      {...clickable(() => { phone.show(); openDetail(r); })}
                    >
                      <div style={{ ...s.reportDot, background: meta?.dot ?? 'var(--action)' }} />
                      <div style={s.reportMeta}>
                        <div style={s.reportTitle}>{r.title}</div>
                        <div style={s.reportSub}>
                          <span style={s.moduleLabel}><Icon name={meta?.icon} /> {meta?.label ?? r.module_key}</span>
                          <span style={{ ...s.typeBadge, color: typeC.color, background: typeC.bg }}>
                            {REPORT_TYPE_LABELS[r.report_type] ?? r.report_type}
                          </span>
                        </div>
                      </div>
                      <div style={s.reportTime}>{timeAgo(r.generated_at)}</div>
                      <div style={{ ...s.reportArrow, color: isActive ? 'var(--text)' : 'var(--text-muted)' }}>›</div>
                    </div>
                  );
                })}
              </div>

              {/* 페이지네이션 */}
              {totalPages > 1 && (
                <div style={s.pagination}>
                  <span
                    style={{ ...s.pageBtn, opacity: currentPage === 1 ? 0.3 : 1 }}
                    {...clickable(() => { if (currentPage > 1) setOffset(offset - PAGE_SIZE); })}
                  >‹ 이전</span>
                  <span style={s.pageInfo}>{currentPage} / {totalPages}</span>
                  <span
                    style={{ ...s.pageBtn, opacity: currentPage === totalPages ? 0.3 : 1 }}
                    {...clickable(() => { if (currentPage < totalPages) setOffset(offset + PAGE_SIZE); })}
                  >다음 ›</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* 상세 패널 */}
        {selected && (
          <div style={s.detailPanel}>
            <button ref={phone.backRef} type="button" className="ui-btn ui-btn-ghost ui-phone-only" onClick={phone.close}><Icon name="arrow-left" /> 목록</button>
            <div style={s.detailHeader}>
              <div>
                <div style={s.detailModule}>
                  <Icon name={MODULE_META[selected.module_key]?.icon} /> {MODULE_META[selected.module_key]?.label ?? selected.module_key}
                  {' · '}
                  <span style={{ ...s.typeBadge, ...TYPE_COLORS[selected.report_type] }}>
                    {REPORT_TYPE_LABELS[selected.report_type]}
                  </span>
                </div>
                <div style={s.detailTitle}>{selected.title}</div>
                <div style={s.detailDate}>{new Date(selected.generated_at).toLocaleString('ko-KR')}</div>
              </div>
              {!phone.open && <span style={s.detailClose} {...clickable(closeDetail)}>×</span>}
            </div>
            <div data-scroll style={s.detailContent}>
              {detailLoading
                ? <div style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center', padding: '20px 0' }}>불러오는 중...</div>
                : <><ReportBasis report={selected} /><MdView content={detailContent} /></>
              }
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  center:          { display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200, color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer' },
  pageHeader:      { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 },
  breadcrumb:      { fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 },
  title:           { fontSize: 20, fontWeight: 600, color: 'var(--text)' },
  sub:             { fontSize: 12, color: 'var(--text-muted)', marginTop: 2 },
  tabRow:          { display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' as const },
  tab:             { fontSize: 12, padding: '6px 13px', borderRadius: 999, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text-secondary)', cursor: 'pointer' },
  tabActive:       { background: 'var(--action)', color: 'var(--on-action)', borderColor: 'var(--text)', fontWeight: 600 },
  splitLayout:     { gap: 16, alignItems: 'start' },
  listPanel:       {},
  reportList:      { display: 'flex', flexDirection: 'column' as const, gap: 6 },
  reportItem:      { display: 'flex', alignItems: 'center', gap: 12, padding: '13px 16px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, cursor: 'pointer' },
  reportItemActive:{ borderColor: 'var(--text)', background: 'var(--surface)', boxShadow: '0 0 0 2px var(--border-strong)' },
  reportDot:       { width: 8, height: 8, borderRadius: '50%', flexShrink: 0 },
  reportMeta:      { flex: 1, minWidth: 0 },
  reportTitle:     { fontSize: 13, fontWeight: 500, color: 'var(--text)', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  reportSub:       { display: 'flex', alignItems: 'center', gap: 6 },
  moduleLabel:     { fontSize: 12, color: 'var(--text-muted)' },
  typeBadge:       { fontSize: 12, padding: '1px 6px', borderRadius: 4, fontWeight: 600 },
  reportTime:      { fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 },
  reportArrow:     { fontSize: 14, flexShrink: 0 },
  pagination:      { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, marginTop: 16 },
  pageBtn:         { fontSize: 12, color: 'var(--text)', cursor: 'pointer', padding: '5px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)' },
  pageInfo:        { fontSize: 12, color: 'var(--text-muted)' },
  emptyWrap:       { textAlign: 'center' as const, padding: '48px 0' },
  emptyIcon:       { fontSize: 32, marginBottom: 12 },
  emptyText:       { fontSize: 14, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 },
  emptySub:        { fontSize: 12, color: 'var(--text-muted)' },
  detailPanel:     { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '20px', position: 'sticky' as const, top: 72 },
  detailHeader:    { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, paddingBottom: 14, borderBottom: '1px solid var(--border)' },
  detailModule:    { fontSize: 12, color: 'var(--text-muted)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 4 },
  detailTitle:     { fontSize: 14, fontWeight: 600, color: 'var(--text)', lineHeight: 1.4, marginBottom: 4 },
  detailDate:      { fontSize: 12, color: 'var(--text-muted)' },
  detailClose:     { fontSize: 20, color: 'var(--text-muted)', cursor: 'pointer', lineHeight: 1, flexShrink: 0, padding: '0 4px' },
  detailContent:   { maxHeight: 'calc(100vh - 280px)', overflowY: 'auto' as const, background: 'var(--bg)', borderRadius: 8, padding: '14px' },
};
