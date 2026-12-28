'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { localDateString } from '@/lib/date';
import { budgetCsvFileName, budgetToCsv } from '@/lib/my-ai/budget-csv';
import { signedWon } from '@/lib/my-ai/budget-plan';
import { categoryColor } from '@/lib/my-ai/category-color';
import { changeTone, donutArc, isReportOf, reportMonth } from '@/lib/my-ai/budget-view';
import {
  getBudget, getBudgetYearly, getBudgetCompare, getBudgetFixed, getBudgetOverview,
  createBudgetFixed, updateBudgetFixed, deleteBudgetFixed, applyBudgetFixed,
  createBudgetRecord, deleteBudgetRecord,
  generateMyAiReport, getMyAiReports, getMyAiReport,
  BudgetRecord, BudgetFixedItem, BudgetOverview, MonthSummary, SavingsProgress, AiReport,
} from '@/lib/api';
import Icon from '@/components/Icon';
import ReportBasis from '@/components/my-ai/ReportBasis';
import CategoryDot from '@/components/my-ai/budget/CategoryDot';
import { TrendCard } from '@/components/my-ai/budget/Charts';
import { CategoryBudgets, MonthGoal } from '@/components/my-ai/budget/MonthOverview';
import PlanTab from '@/components/my-ai/budget/PlanTab';
import YearGoalCard from '@/components/my-ai/budget/YearGoalCard';
import { LoadError } from '@/components/Card';
import { useLatest } from '@/hooks/useLatest';
import { clickable } from '@/lib/clickable';

// ─── 상수 ────────────────────────────────────────────────────────────────────

const INCOME_CATS = ['월급', '부업·프리랜서', '투자수익', '이자', '기타'];
const MONTH_LABELS = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];

type TabId = 'monthly' | 'yearly' | 'fixed' | 'plan' | 'report';
const TABS: [TabId, string][] = [['monthly', '월별'], ['yearly', '연간 요약'], ['plan', '예산·저축 목표'], ['fixed', '정기 수입·지출'], ['report', 'AI 리포트']];

// ─── 유틸 ─────────────────────────────────────────────────────────────────────

function fmt(n: number) {
  if (n === 0) return '0';
  if (Math.abs(n) >= 100_000_000) return `${(n / 100_000_000).toFixed(1)}억`;
  if (Math.abs(n) >= 10_000) return `${Math.round(n / 10_000).toLocaleString()}만`;
  return n.toLocaleString();
}
function fmtFull(n: number) { return '₩' + Math.round(n).toLocaleString(); }
function diffPct(cur: number, prev: number): number | null {
  if (prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}
const TONE_COLOR = { good: 'var(--success)', bad: 'var(--danger)', same: 'var(--text-muted)' };
function pctBadge(pct: number | null, type: 'income' | 'expense') {
  if (pct === null) return null;
  return (
    <span style={{ fontSize: 12, color: TONE_COLOR[changeTone(pct, type)], fontWeight: 600, marginLeft: 4 }}>
      {pct !== 0 && <Icon name={pct > 0 ? 'caret-up' : 'caret-down'} />}{Math.abs(pct)}%
    </span>
  );
}

/* 실제 레코드 카테고리 기반 그룹 (고정비 카테고리 포함) */
function buildCatGroups(records: BudgetRecord[]) {
  const catMap: Record<string, number> = {};
  records.filter(r => r.record_type === 'expense').forEach(r => {
    const cat = (r as any).category?.trim() || '미분류';
    catMap[cat] = (catMap[cat] || 0) + Number(r.amount);
  });
  return Object.entries(catMap)
    .map(([cat, sum]) => ({ cat, sum }))
    .filter(g => g.sum > 0)
    .sort((a, b) => b.sum - a.sum);
}

function downloadCsv(records: BudgetRecord[], fileName: string) {
  const url = URL.createObjectURL(new Blob([budgetToCsv(records)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

const now = new Date();
type RecForm   = { record_type: 'income'|'expense'; category: string; amount: string; memo: string; recorded_at: string };
type FixedForm = { record_type: 'income'|'expense'; category: string; subcategory: string; person: string; amount: string; memo: string };
const emptyRec = (): RecForm => ({ record_type: 'expense', category: '', amount: '', memo: '', recorded_at: localDateString() });
const EMPTY_FIXED: FixedForm = { record_type: 'expense', category: '', subcategory: '', person: '', amount: '', memo: '' };

// ─── Donut 차트 ───────────────────────────────────────────────────────────────

function DonutChart({ groups, total }: { groups: { cat: string; sum: number }[]; total: number }) {
  const [hov, setHov] = useState<number | null>(null);
  const CX = 90, CY = 90, R = 72, IR = 46;

  if (groups.length === 0 || total === 0)
    return <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 13 }}>지출 없음</div>;

  let angle = -Math.PI / 2;
  const slices = groups.map((g) => {
    const pct   = g.sum / total;
    const start = angle;
    angle += pct * 2 * Math.PI;
    return { ...g, pct, start, end: angle, color: categoryColor(g.cat) };
  });

  const hovered = hov !== null ? slices[hov] : null;

  return (
    <svg width={180} height={180} style={{ display: 'block', margin: '0 auto' }}>
      {slices.map((sl, i) => sl.pct > 0.005 && (
        <path
          key={i}
          d={donutArc(CX, CY, hov === i ? R + 4 : R, IR, sl.start, sl.end)}
          fill={sl.color}
          stroke="var(--surface)"
          strokeWidth={slices.length > 1 ? 2 : 0}
          opacity={hov === null || hov === i ? 1 : 0.45}
          style={{ cursor: 'pointer', transition: 'opacity 0.15s' }}
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
      {/* 가운데 텍스트 */}
      {hovered ? (
        <>
          <text x={CX} y={CY - 8} textAnchor="middle" fontSize={9} fill="var(--text-muted)">{hovered.cat}</text>
          <text x={CX} y={CY + 7}  textAnchor="middle" fontSize={13} fontWeight="700" fill="var(--text)">{fmt(hovered.sum)}</text>
          <text x={CX} y={CY + 20} textAnchor="middle" fontSize={10} fill="var(--text-muted)">{(hovered.pct * 100).toFixed(1)}%</text>
        </>
      ) : (
        <>
          <text x={CX} y={CY - 6} textAnchor="middle" fontSize={9} fill="var(--text-muted)">총 지출</text>
          <text x={CX} y={CY + 10} textAnchor="middle" fontSize={14} fontWeight="700" fill="var(--text)">{fmt(total)}</text>
        </>
      )}
    </svg>
  );
}

// ─── Markdown Viewer ──────────────────────────────────────────────────────────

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
    if (line.startsWith('- [ ] ') || line.startsWith('- [x] ')) {
      const done = line.startsWith('- [x] ');
      nodes.push(
        <div key={i} style={{ display: 'flex', gap: 7, margin: '3px 0', fontSize: 12, color: 'var(--text-secondary)' }}>
          <span style={{ color: done ? 'var(--success)' : 'var(--text-muted)', flexShrink: 0 }}>{done ? <Icon name="check" /> : <Icon name="square" />}</span>
          <span style={{ textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.6 : 1, lineHeight: 1.6 }}>{bold(line.slice(6))}</span>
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

// ─── 저축률 도넛 차트 ─────────────────────────────────────────────────────────

function SavingsDonut({ rate, income, expense }: { rate: number; income: number; expense: number }) {
  const CX = 54, CY = 54, R = 44, IR = 28;
  const color  = rate >= 20 ? 'var(--success)' : rate >= 0 ? 'var(--warning)' : 'var(--danger)';
  const saving = Math.max(0, income - expense);
  const pct    = income > 0 ? Math.min(saving / income, 1) : 0;

  const start = -Math.PI / 2;
  const end   = start + pct * 2 * Math.PI;

  return (
    <div className="ui-wrap" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <svg width={108} height={108} style={{ flexShrink: 0 }}>
        <path d={donutArc(CX, CY, R, IR, start, start + 2 * Math.PI)} fill="var(--surface-raised)" />
        {pct > 0.005 && <path d={donutArc(CX, CY, R, IR, start, end)} fill={color} opacity={0.9} />}
        <text x={CX} y={CY - 5} textAnchor="middle" fontSize={14} fontWeight="700" fill={color}>{rate.toFixed(1)}%</text>
        <text x={CX} y={CY + 9} textAnchor="middle" fontSize={9} fill="var(--text-muted)">저축률</text>
      </svg>
      <div style={{ flex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
          <span style={{ color: 'var(--text-muted)' }}>저축</span>
          <span style={{ color, fontWeight: 600 }}>{fmt(saving)}</span>
        </div>
        <div style={{ height: 4, background: 'var(--surface-raised)', borderRadius: 2, overflow: 'hidden', marginBottom: 6 }}>
          <div style={{ height: '100%', width: `${pct * 100}%`, background: color, borderRadius: 2, transition: 'width 0.4s ease' }} />
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {rate >= 30 ? '우수 (30% 이상)' : rate >= 20 ? '양호 (권장 20%)' : rate >= 0 ? '개선 필요' : '적자'}
        </div>
      </div>
    </div>
  );
}

// ─── 메인 컴포넌트 ────────────────────────────────────────────────────────────

export default function BudgetPage() {
  const [tab, setTab] = useState<TabId>('monthly');

  // ── 월별 탭
  const [year,  setYear]  = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [records,    setRecords]    = useState<BudgetRecord[]>([]);
  const [summary,    setSummary]    = useState({ income: 0, expense: 0, balance: 0 });
  const [compare,    setCompare]    = useState<{ prev: any; lastYear: any } | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all'|'income'|'expense'>('all');
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState('');

  // ── 목표·예산·추이·핵심 분석 (따로 불러와 실패해도 내역은 그대로 보인다)
  const [overview, setOverview] = useState<{ key: string; data?: BudgetOverview; error?: string } | null>(null);
  const beginOverview = useLatest();
  const [planYear, setPlanYear] = useState(now.getFullYear());

  // ── AI 리포트
  const [allReports,     setAllReports]     = useState<AiReport[]>([]);
  const [selectedReport, setSelectedReport] = useState<AiReport | null>(null);
  const [reportContent,  setReportContent]  = useState('');
  const [reportLoading,  setReportLoading]  = useState(false);
  const [reportError,    setReportError]    = useState('');
  const shownReportId = useRef<string | null>(null);
  const beginMonth  = useLatest();
  const beginReport = useLatest();
  const beginYear   = useLatest();
  const [showReportList, setShowReportList] = useState(false);
  const [generating,     setGenerating]     = useState(false);

  // ── 연간
  const [yearlyYear,    setYearlyYear]    = useState(now.getFullYear());
  const [yearlyData,    setYearlyData]    = useState<{ year: number; months: MonthSummary[]; total: any; progress: SavingsProgress } | null>(null);
  const [yearlyLoading, setYearlyLoading] = useState(false);
  const [yearlyError,   setYearlyError]   = useState('');
  const [csvLoading,    setCsvLoading]    = useState(false);

  // ── 고정비
  const [fixedItems,   setFixedItems]   = useState<BudgetFixedItem[]>([]);
  const [fixedLoading, setFixedLoading] = useState(false);
  const [fixedError,   setFixedError]   = useState('');
  const [fixedModal,   setFixedModal]   = useState(false);
  const [editItem,     setEditItem]     = useState<BudgetFixedItem | null>(null);
  const [fixedForm,    setFixedForm]    = useState<FixedForm>(EMPTY_FIXED);
  const [fixedSaving,  setFixedSaving]  = useState(false);
  const [fixedFormErr, setFixedFormErr] = useState('');
  const [applying,     setApplying]     = useState(false);

  // ── 내역 추가 모달
  const [recModal,   setRecModal]   = useState(false);
  const [recForm,    setRecForm]    = useState<RecForm>(emptyRec);
  const [recSaving,  setRecSaving]  = useState(false);
  const [recFormErr, setRecFormErr] = useState('');

  // ── 리포트 표시: 본문이 없으면 받아 온다. 그사이 다른 리포트를 골랐으면 늦은 응답은 버린다
  const showReport = useCallback(async (rpt: AiReport | null) => {
    const isLatest = beginReport();
    shownReportId.current = rpt?.id ?? null;
    setSelectedReport(rpt);
    setReportContent(rpt?.content ?? '');
    setReportError('');
    setReportLoading(!!rpt && !rpt.content);
    if (!rpt || rpt.content) return;
    try {
      const full = await getMyAiReport(rpt.id);
      if (isLatest()) setReportContent(full.data?.content ?? '');
    } catch (e: any) { if (isLatest()) setReportError(e.message || '잠시 후 다시 시도하세요'); }
    finally { if (isLatest()) setReportLoading(false); }
  }, [beginReport]);

  // ── 월별 데이터 로드
  const loadOverview = useCallback(async () => {
    const isLatest = beginOverview();
    const key = `${year}-${month}`;
    try {
      const { data } = await getBudgetOverview(year, month);
      if (isLatest()) setOverview({ key, data });
    } catch (e: any) { if (isLatest()) setOverview({ key, error: e.message || '잠시 후 다시 시도하세요' }); }
  }, [year, month, beginOverview]);

  const loadMonthly = useCallback(async () => {
    loadOverview();
    const isLatest = beginMonth();
    setLoading(true); setError('');
    try {
      const [budgetRes, compareRes, rptRes] = await Promise.all([
        getBudget({ year, month }),
        getBudgetCompare(year, month),
        getMyAiReports({ module_key: 'budget', limit: 36 }),
      ]);
      if (!isLatest()) return; // 그사이 다른 달로 옮겼다
      setRecords(budgetRes.data ?? []);
      setSummary(budgetRes.summary ?? { income: 0, expense: 0, balance: 0 });
      setCompare(compareRes);

      const rpts: AiReport[] = rptRes.data ?? [];
      setAllReports(rpts);

      // 선택 월 리포트 자동 선택
      const monthRpt = rpts.find(r => isReportOf(r, year, month));
      const target   = monthRpt ?? rpts[0] ?? null;
      if ((target?.id ?? null) !== shownReportId.current) showReport(target);
    } catch (e: any) {
      if (isLatest()) setError(e.message);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [year, month, beginMonth, showReport, loadOverview]);

  useEffect(() => { loadMonthly(); }, [loadMonthly]);

  // ── 연간 데이터
  const loadYearly = useCallback(async () => {
    const isLatest = beginYear();
    setYearlyLoading(true); setYearlyError('');
    try {
      const res = await getBudgetYearly(yearlyYear);
      if (isLatest()) setYearlyData(res);
    } catch (e: any) { if (isLatest()) setYearlyError(e.message || '잠시 후 다시 시도하세요'); }
    finally { if (isLatest()) setYearlyLoading(false); }
  }, [yearlyYear, beginYear]);

  useEffect(() => { if (tab === 'yearly') loadYearly(); }, [tab, loadYearly]);

  // 한 번에 받는 행 수 한도에 걸려 내역이 빠지지 않도록 달마다 나눠 받는다
  async function handleYearlyCsv() {
    setCsvLoading(true);
    try {
      const months = await Promise.all(MONTH_LABELS.map((_, i) => getBudget({ year: yearlyYear, month: i + 1 })));
      downloadCsv(months.flatMap(res => (res.data ?? []) as BudgetRecord[]), budgetCsvFileName(yearlyYear));
    } catch (e: any) { alert('CSV를 만들지 못했습니다: ' + e.message); }
    finally { setCsvLoading(false); }
  }

  // ── 고정비
  const loadFixed = useCallback(async () => {
    setFixedLoading(true); setFixedError('');
    try { const r = await getBudgetFixed(); setFixedItems(r.data ?? []); }
    catch (e: any) { setFixedError(e.message || '잠시 후 다시 시도하세요'); } finally { setFixedLoading(false); }
  }, []);

  useEffect(() => { if (tab === 'fixed') loadFixed(); }, [tab, loadFixed]);

  // ── 탭 이동. 다른 탭에서 목표·예산·고정비를 바꿨을 수 있어 월별로 돌아오면 위쪽 요약을 다시 받는다
  function openTab(id: TabId) {
    if (id === 'monthly' && tab !== 'monthly') loadOverview();
    setTab(id);
  }
  function openPlan(target: number) { setPlanYear(target); openTab('plan'); }

  // ── 리포트 선택
  function selectReport(rpt: AiReport) {
    setShowReportList(false);
    if (rpt.id !== selectedReport?.id) showReport(rpt);
  }

  // ── 월 이동
  function prevMonth() { if (month === 1) { setYear(y => y - 1); setMonth(12); } else setMonth(m => m - 1); }
  // 앞날로 적어 둔 내역도 볼 수 있게 다음 달로도 옮긴다
  function nextMonth() {
    if (month === 12) { setYear(y => y + 1); setMonth(1); } else setMonth(m => m + 1);
  }

  // ── 리포트 생성
  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await generateMyAiReport('budget', { year, month });
      const newRpt = res.data;
      setAllReports(prev => [newRpt, ...prev]);
      showReport(newRpt);
    } catch (e: any) { alert('리포트 생성 실패: ' + e.message); }
    finally { setGenerating(false); }
  }

  // ── 내역 저장
  async function handleRecSave() {
    const amt = Number(recForm.amount);
    if (!recForm.amount || isNaN(amt) || amt <= 0) { setRecFormErr('금액을 올바르게 입력해주세요.'); return; }
    setRecSaving(true); setRecFormErr('');
    try {
      await createBudgetRecord({ record_type: recForm.record_type, category: recForm.category || undefined, amount: amt, memo: recForm.memo.trim() || undefined, recorded_at: recForm.recorded_at });
      setRecModal(false); loadMonthly();
    } catch (e: any) { setRecFormErr(e.message); } finally { setRecSaving(false); }
  }

  async function handleDelete(id: string) {
    if (!confirm('이 내역을 삭제하시겠습니까?')) return;
    try { await deleteBudgetRecord(id); loadMonthly(); }
    catch (e: any) { alert(e.message); }
  }

  // ── 고정비 저장
  async function handleFixedSave() {
    const amt = Number(fixedForm.amount);
    if (!fixedForm.category || !fixedForm.memo || !fixedForm.amount || isNaN(amt) || amt <= 0) {
      setFixedFormErr('카테고리, 항목명, 금액은 필수입니다.'); return;
    }
    setFixedSaving(true); setFixedFormErr('');
    try {
      if (editItem) {
        // 비운 칸은 null로 보내야 예전 값이 지워진다
        await updateBudgetFixed(editItem.id, { category: fixedForm.category, subcategory: fixedForm.subcategory || null, person: fixedForm.person || null, amount: amt, memo: fixedForm.memo, record_type: fixedForm.record_type });
      } else {
        await createBudgetFixed({ category: fixedForm.category, subcategory: fixedForm.subcategory || undefined, person: fixedForm.person || undefined, amount: amt, memo: fixedForm.memo, record_type: fixedForm.record_type });
      }
      setFixedModal(false); setEditItem(null); loadFixed();
    } catch (e: any) { setFixedFormErr(e.message); } finally { setFixedSaving(false); }
  }

  async function handleFixedDelete(id: string) {
    if (!confirm('이 고정비 항목을 삭제하시겠습니까?')) return;
    try { await deleteBudgetFixed(id); loadFixed(); }
    catch (e: any) { alert(e.message); }
  }

  async function handleFixedToggle(item: BudgetFixedItem) {
    try { await updateBudgetFixed(item.id, { is_active: !item.is_active }); loadFixed(); }
    catch (e: any) { alert(e.message); }
  }

  function openEditFixed(item: BudgetFixedItem) {
    setEditItem(item);
    setFixedForm({ record_type: item.record_type, category: item.category, subcategory: item.subcategory ?? '', person: item.person ?? '', amount: String(item.amount), memo: item.memo });
    setFixedFormErr(''); setFixedModal(true);
  }

  async function handleApplyFixed() {
    if (!confirm(`${year}년 ${month}월에 고정비를 적용하시겠습니까?`)) return;
    setApplying(true);
    try {
      const res = await applyBudgetFixed(year, month);
      alert(res.applied > 0 ? `${res.applied}개 고정비가 적용되었습니다.` : (res.message || '이미 적용되었습니다.'));
      if (res.applied > 0) loadMonthly();
    } catch (e: any) { alert(e.message); } finally { setApplying(false); }
  }

  // ── 파생 계산
  const catGroups  = buildCatGroups(records);
  const savingsRate = summary.income > 0 ? (summary.balance / summary.income) * 100 : 0;
  const fixedByCategory = fixedItems.reduce((acc, item) => { const k = item.category; if (!acc[k]) acc[k] = []; acc[k].push(item); return acc; }, {} as Record<string, BudgetFixedItem[]>);
  const fixedTotal = fixedItems.filter(i => i.is_active && i.record_type === 'expense').reduce((s, i) => s + Number(i.amount), 0);
  const displayed  = typeFilter === 'all' ? records : records.filter(r => r.record_type === typeFilter);
  const hasPrev = !!compare && (compare.prev.income > 0 || compare.prev.expense > 0);
  const rateChange = compare && compare.prev.income > 0 && summary.income > 0
    ? Math.round((savingsRate - (compare.prev.balance / compare.prev.income) * 100) * 10) / 10 : null;
  const shownOverview = overview?.key === `${year}-${month}` ? overview : null;
  const isMonthReport = !!selectedReport && isReportOf(selectedReport, year, month);

  // ══════════════════════════════════════════════════════════════════════════════
  return (
    <div>
      {/* ── 헤더 */}
      <div className="ui-head" style={s.pageHeader}>
        <div>
          <div style={s.breadcrumb}>나만의 AI › 가계부</div>
          <div style={s.title}><Icon name="chart" /> 가계부</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' as const }}>
          {(tab === 'monthly' || tab === 'report') && (
            <div style={s.monthNav}>
              <span style={s.monthBtn} {...clickable(prevMonth)}>‹</span>
              <span style={s.monthLabel}>{year}.{String(month).padStart(2, '0')}</span>
              <span style={s.monthBtn} {...clickable(nextMonth)}>›</span>
            </div>
          )}
          {tab === 'plan' && (
            <div style={s.monthNav}>
              <span style={s.monthBtn} {...clickable(() => setPlanYear(y => y - 1))}>‹</span>
              <span style={{ ...s.monthLabel, minWidth: 44 }}>{planYear}년</span>
              <span style={s.monthBtn} {...clickable(() => setPlanYear(y => y + 1))}>›</span>
            </div>
          )}
          {tab === 'monthly' && <>
            <button style={s.btnSecondary} onClick={() => { setRecForm(emptyRec()); setRecFormErr(''); setRecModal(true); }}>+ 내역 추가</button>
            <button style={{ ...s.btnSecondary, opacity: applying ? 0.7 : 1 }} onClick={handleApplyFixed} disabled={applying}>{applying ? '적용 중...' : '고정비 적용'}</button>
          </>}
        </div>
      </div>

      {/* ── 탭 바 */}
      <div style={s.tabBar}>
        {TABS.map(([id, label]) => (
          <div key={id} className="ui-chip" style={{ ...s.tabItem, ...(tab === id ? s.tabActive : {}) }} {...clickable(() => openTab(id))}>{label}</div>
        ))}
      </div>

      {/* ══ 탭: 월별 ══ */}
      {tab === 'monthly' && (
        loading ? <div style={s.center}>불러오는 중...</div>
        : error   ? <div style={s.center} onClick={loadMonthly} role="button"><Icon name="alert" /> {error} — 다시 시도</div>
        : <>
          {!shownOverview ? <div style={{ ...s.card, ...s.empty }}>목표와 분석을 불러오는 중...</div>
            : shownOverview.error ? <LoadError what="목표와 분석을" message={shownOverview.error} onRetry={loadOverview} />
            : <MonthGoal month={month} overview={shownOverview.data!} onSetGoal={() => openPlan(year)} onOpenReport={() => openTab('report')} />}

          {/* 4 stat 카드 */}
          <div className="ui-cols-4" style={s.fourCol}>
            <div style={s.statCard}>
              <div style={s.statLabel}>총 수입</div>
              <div style={{ ...s.statValue, color: 'var(--success)' }}>+{fmt(summary.income)}</div>
              <div style={s.statMeta}>
                <span style={s.statSub}>{records.filter(r => r.record_type === 'income').length}건</span>
                {compare && <>{pctBadge(diffPct(summary.income, compare.prev.income), 'income')}<span style={s.cmpLabel}>전월</span></>}
              </div>
            </div>
            <div style={s.statCard}>
              <div style={s.statLabel}>총 지출</div>
              <div style={{ ...s.statValue, color: 'var(--danger)' }}>-{fmt(summary.expense)}</div>
              <div style={s.statMeta}>
                <span style={s.statSub}>{records.filter(r => r.record_type === 'expense').length}건</span>
                {compare && <>{pctBadge(diffPct(summary.expense, compare.prev.expense), 'expense')}<span style={s.cmpLabel}>전월</span></>}
              </div>
            </div>
            <div style={s.statCard}>
              <div style={s.statLabel}>저축 가능액 (수입−지출)</div>
              <div style={{ ...s.statValue, color: summary.balance >= 0 ? 'var(--text)' : 'var(--danger)' }}>
                {summary.balance >= 0 ? '+' : ''}{fmt(summary.balance)}
              </div>
              <div style={s.statMeta}>
                <span style={s.statSub}>{summary.balance >= 0 ? '흑자' : '적자'}</span>
                {hasPrev && <><span style={s.cmpLabel}>전월보다</span><span style={{ fontSize: 12, fontWeight: 600, color: TONE_COLOR[changeTone(summary.balance - compare!.prev.balance, 'income')] }}>{signedWon(summary.balance - compare!.prev.balance)}</span></>}
                {compare && <><span style={s.cmpLabel}>작년 동월</span><span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{fmt(compare.lastYear.balance)}</span></>}
              </div>
            </div>
            <div style={s.statCard}>
              <div style={s.statLabel}>저축률</div>
              {summary.income > 0
                ? <SavingsDonut rate={savingsRate} income={summary.income} expense={summary.expense} />
                : <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--text-muted)', marginTop: 4 }}>—</div>
              }
              {rateChange !== null && <div style={s.statMeta}><span style={s.cmpLabel}>전월보다</span><span style={{ fontSize: 12, fontWeight: 600, color: TONE_COLOR[changeTone(rateChange, 'income')] }}>{rateChange > 0 ? '+' : rateChange < 0 ? '−' : ''}{Math.abs(rateChange).toFixed(1)}%p</span></div>}
            </div>
          </div>

          {/* 카테고리별 지출 + 예산 */}
          <div className="ui-cols-2" style={s.twoCol}>
            {/* 도넛 차트 + 범례 */}
            <section style={s.card} aria-label="카테고리별 지출">
              <div style={s.cardTitle}>카테고리별 지출</div>
              {catGroups.length === 0 ? (
                <div style={s.empty}>이번 달 지출 내역이 없습니다.</div>
              ) : (
                <div className="ui-chart-row">
                  <div>
                    <DonutChart groups={catGroups} total={summary.expense} />
                  </div>
                  <div>
                    {catGroups.map((g) => {
                      const pct = summary.expense > 0 ? (g.sum / summary.expense * 100) : 0;
                      return (
                        <div key={g.cat} style={{ marginBottom: 8 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                            <span style={{ display: 'flex', alignItems: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
                              <CategoryDot category={g.cat} />{g.cat}
                            </span>
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{pct.toFixed(1)}% · {fmt(g.sum)}</span>
                          </div>
                          <div style={{ height: 4, background: 'var(--surface-raised)', borderRadius: 2, overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${pct}%`, background: categoryColor(g.cat), borderRadius: 2 }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {shownOverview?.data && <CategoryBudgets categories={shownOverview.data.categories} onSetBudget={() => openPlan(year)} />}
          </div>

          {shownOverview?.data && (
            <TrendCard title="최근 12개월 수입·지출·저축" rows={shownOverview.data.trend.map((m, i) => {
              const [y, mm] = m.month.split('-').map(Number);
              return { ...m, name: `${y}년 ${mm}월`, label: i === 0 || mm === 1 ? `${String(y).slice(2)}.${mm}` : `${mm}월` };
            })} />
          )}

          {/* 내역 목록 */}
          <div style={s.card}>
            <div className="ui-head" style={s.cardTitle}>
              수입·지출 내역 <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 12 }}>{records.length}건</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['all','income','expense'] as const).map(t => (
                  <span key={t} className="ui-chip" style={{ ...s.typeTab, ...(typeFilter === t ? s.typeTabActive : {}) }} {...clickable(() => setTypeFilter(t))}>
                    {t === 'all' ? '전체' : t === 'income' ? '수입' : '지출'}
                  </span>
                ))}
                <button className="ui-btn ui-btn-sm" disabled={displayed.length === 0} onClick={() => downloadCsv(displayed, budgetCsvFileName(year, month))}>
                  <Icon name="download" /> CSV 내려받기
                </button>
              </div>
            </div>
            {displayed.length === 0 ? <div style={s.empty}>내역이 없습니다.</div>
              : displayed.map(rec => (
                <div key={rec.id} style={s.recRow}>
                  <div style={{ ...s.recType, ...(rec.record_type === 'income' ? s.incomeType : s.expenseType) }}>
                    {rec.record_type === 'income' ? '수입' : '지출'}
                  </div>
                  <div style={s.recInfo}>
                    <div style={s.recTitle}>{rec.memo || (rec as any).category || '—'}</div>
                    <div style={s.recMeta}>{rec.record_type === 'expense' && <CategoryDot category={rec.category} />}{(rec as any).category && `${(rec as any).category} · `}{rec.recorded_at}</div>
                  </div>
                  <div style={{ ...s.recAmount, color: rec.record_type === 'income' ? 'var(--success)' : 'var(--danger)' }}>
                    {rec.record_type === 'income' ? '+' : '-'}{fmtFull(Number(rec.amount))}
                  </div>
                  <span style={s.deleteBtn} {...clickable(() => handleDelete(rec.id))}>×</span>
                </div>
              ))
            }
          </div>
        </>
      )}

      {/* ══ 탭: AI 리포트 ══ */}
      {tab === 'report' && (
        loading ? <div style={s.center}>불러오는 중...</div>
        : error ? <LoadError what="리포트를" message={error} onRetry={loadMonthly} />
        : (
        <div style={s.card}>
          <div style={{ ...s.cardTitle, marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>AI 월간 리포트</span>
              {isMonthReport
                ? <span style={s.monthBadgeOn}>{year}년 {month}월</span>
                : selectedReport
                  ? <span style={s.monthBadgeOff}>다른 달 리포트</span>
                  : null}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {allReports.length > 0 && (
                <span style={s.linkBtn} {...clickable(() => setShowReportList(v => !v))}>{showReportList ? '닫기' : `목록 (${allReports.length})`}</span>
              )}
              <button style={{ ...s.btnPrimary, fontSize: 12, padding: '4px 10px', opacity: generating ? 0.7 : 1 }} onClick={handleGenerate} disabled={generating}>
                {generating ? '생성 중...' : '생성'}
              </button>
            </div>
          </div>

          {/* 리포트 목록 */}
          {showReportList && (
            <div style={s.rptList}>
              {allReports.map(rpt => {
                const d  = new Date(rpt.generated_at);
                const target = reportMonth(rpt);
                const isMon = isReportOf(rpt, year, month);
                return (
                  <div key={rpt.id} style={{ ...s.rptItem, ...(selectedReport?.id === rpt.id ? s.rptItemActive : {}) }} {...clickable(() => selectReport(rpt))}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{target.year}년 {target.month}월</span>
                      {isMon && <span style={s.monthBadgeOn}>이달</span>}
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.toLocaleDateString('ko-KR')}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* 리포트 내용 */}
          {reportLoading ? (
            <div style={{ ...s.empty, marginTop: 12 }}>리포트 로딩 중...</div>
          ) : reportError ? (
            <LoadError what="리포트를" message={reportError} onRetry={() => showReport(selectedReport)} />
          ) : reportContent ? (
            <div style={s.rptBody}><ReportBasis report={selectedReport} /><MdView content={reportContent} /></div>
          ) : (
            <div style={s.emptyReport}>
              <div style={s.emptyIcon}><Icon name="chart" /></div>
              <div style={s.emptyText}>{year}년 {month}월 리포트가 없습니다</div>
              <div style={s.emptySub}>내역 입력 후 AI 리포트를 생성해보세요.</div>
            </div>
          )}
        </div>
        )
      )}

      {/* ══ 탭: 예산·목표 ══ */}
      {tab === 'plan' && <PlanTab year={planYear} today={{ year: now.getFullYear(), month: now.getMonth() + 1 }} />}

      {/* ══ 탭: 연간 요약 ══ */}
      {tab === 'yearly' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <div style={s.monthNav}>
              <span style={s.monthBtn} {...clickable(() => setYearlyYear(y => y - 1))}>‹</span>
              <span style={{ ...s.monthLabel, minWidth: 44 }}>{yearlyYear}년</span>
              <span style={s.monthBtn} {...clickable(() => setYearlyYear(y => y + 1))}>›</span>
            </div>
            <button className="ui-btn ui-btn-sm" disabled={csvLoading || yearlyLoading || !yearlyData || (!yearlyData.total.income && !yearlyData.total.expense)} onClick={handleYearlyCsv}>
              <Icon name="download" /> {csvLoading ? 'CSV 만드는 중' : `${yearlyYear}년 CSV 내려받기`}
            </button>
          </div>
          {yearlyLoading ? <div style={s.center}>불러오는 중...</div> : yearlyError ? <LoadError what="연간 내역을" message={yearlyError} onRetry={loadYearly} /> : !yearlyData ? null : (
            <>
              <YearGoalCard year={yearlyData.year} progress={yearlyData.progress} balances={yearlyData.months.map(m => m.balance)} onSetGoal={() => openPlan(yearlyData.year)} />
              <div className="ui-cols-4" style={s.fourCol}>
                <div style={s.statCard}>
                  <div style={s.statLabel}>연간 총 수입</div>
                  <div style={{ ...s.statValue, color: 'var(--success)' }}>+{fmt(yearlyData.total.income)}</div>
                  <div style={s.statSub}>{fmtFull(yearlyData.total.income)}</div>
                </div>
                <div style={s.statCard}>
                  <div style={s.statLabel}>연간 총 지출</div>
                  <div style={{ ...s.statValue, color: 'var(--danger)' }}>-{fmt(yearlyData.total.expense)}</div>
                  <div style={s.statSub}>{fmtFull(yearlyData.total.expense)}</div>
                </div>
                <div style={s.statCard}>
                  <div style={s.statLabel}>연간 잔액</div>
                  <div style={{ ...s.statValue, color: yearlyData.total.balance >= 0 ? 'var(--text)' : 'var(--danger)' }}>
                    {yearlyData.total.balance >= 0 ? '+' : ''}{fmt(yearlyData.total.balance)}
                  </div>
                  <div style={s.statSub}>{yearlyData.total.balance >= 0 ? '흑자' : '적자'}</div>
                </div>
                <div style={s.statCard}>
                  <div style={s.statLabel}>연간 평균 저축률</div>
                  <div style={{ ...s.statValue, color: 'var(--warning)' }}>
                    {yearlyData.total.income > 0 ? `${((yearlyData.total.balance / yearlyData.total.income) * 100).toFixed(1)}%` : '—'}
                  </div>
                  <div style={s.statSub}>{yearlyData.months.filter(m => m.income > 0).length}개월 데이터</div>
                </div>
              </div>

              <TrendCard title="월별 수입·지출·저축" rows={yearlyData.months.map((m, i) => ({ ...m, name: `${yearlyData.year}년 ${i + 1}월`, label: MONTH_LABELS[i] }))} />

              <div style={s.card}>
                <div style={s.cardTitle}>월별 상세</div>
                <div style={{ overflowX: 'auto' as const }}>
                  <table style={s.table}>
                    <thead>
                      <tr>
                        {['월','수입','지출','잔액','저축률', ...(yearlyData.progress.targets ? ['저축 목표','달성률'] : [])].map((h, i) => (
                          <th key={h} style={{ ...s.th, color: ['','var(--success)','var(--danger)','var(--text)','var(--warning)'][i] || s.th.color }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {yearlyData.months.map((m, i) => {
                        const sv = m.income > 0 ? Math.round((m.balance / m.income) * 100) : 0;
                        const has = m.income > 0 || m.expense > 0;
                        return (
                          <tr key={i} style={{ opacity: has ? 1 : 0.35 }}>
                            <td style={s.td}>{MONTH_LABELS[i]}</td>
                            <td style={{ ...s.td, color: 'var(--success)' }}>{m.income > 0 ? '+' + fmt(m.income) : '-'}</td>
                            <td style={{ ...s.td, color: 'var(--danger)' }}>{m.expense > 0 ? '-' + fmt(m.expense) : '-'}</td>
                            <td style={{ ...s.td, color: m.balance >= 0 ? 'var(--text)' : 'var(--danger)', fontWeight: 600 }}>{has ? (m.balance >= 0 ? '+' : '') + fmt(m.balance) : '-'}</td>
                            <td style={{ ...s.td, color: sv >= 20 ? 'var(--success)' : sv < 0 ? 'var(--danger)' : 'var(--text-muted)' }}>{has ? `${sv}%` : '-'}</td>
                            {yearlyData.progress.targets && <>
                              <td style={s.td}>{fmt(yearlyData.progress.targets[i])}</td>
                              <td style={s.td}>{has && yearlyData.progress.targets[i] > 0 ? `${Math.round((m.balance / yearlyData.progress.targets[i]) * 100)}%` : '-'}</td>
                            </>}
                          </tr>
                        );
                      })}
                      <tr style={{ borderTop: '2px solid var(--border)', fontWeight: 600 }}>
                        <td style={s.td}>합계</td>
                        <td style={{ ...s.td, color: 'var(--success)' }}>+{fmt(yearlyData.total.income)}</td>
                        <td style={{ ...s.td, color: 'var(--danger)' }}>-{fmt(yearlyData.total.expense)}</td>
                        <td style={{ ...s.td, color: yearlyData.total.balance >= 0 ? 'var(--text)' : 'var(--danger)' }}>{yearlyData.total.balance >= 0 ? '+' : ''}{fmt(yearlyData.total.balance)}</td>
                        <td style={s.td}>{yearlyData.total.income > 0 ? `${Math.round((yearlyData.total.balance / yearlyData.total.income) * 100)}%` : '-'}</td>
                        {yearlyData.progress.annual_amount !== null && <>
                          <td style={s.td}>{fmt(yearlyData.progress.annual_amount)}</td>
                          <td style={s.td}>{Math.round((yearlyData.total.balance / yearlyData.progress.annual_amount) * 100)}%</td>
                        </>}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ══ 탭: 고정비 관리 ══ */}
      {tab === 'fixed' && (
        <div>
          <div className="ui-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              활성 고정비 합계: <strong style={{ color: 'var(--danger)' }}>-{fmtFull(fixedTotal)}</strong>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 }}>(매월 자동 반복 항목)</span>
            </div>
            <button style={s.btnPrimary} onClick={() => { setEditItem(null); setFixedForm(EMPTY_FIXED); setFixedFormErr(''); setFixedModal(true); }}>+ 고정비 추가</button>
          </div>

          {fixedLoading ? <div style={s.center}>불러오는 중...</div>
          : fixedError ? <LoadError what="고정비를" message={fixedError} onRetry={loadFixed} />
          : fixedItems.length === 0 ? (
            <div style={{ ...s.card, textAlign: 'center' as const, padding: 40 }}>
              <div style={{ fontSize: 24, marginBottom: 10 }}><Icon name="pin" /></div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>등록된 고정비가 없습니다</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>매월 반복되는 보험료, 대출, 통신비 등을 등록하면<br />월별 탭에서 한 번에 적용할 수 있습니다.</div>
              <button style={s.btnPrimary} onClick={() => { setEditItem(null); setFixedForm(EMPTY_FIXED); setFixedFormErr(''); setFixedModal(true); }}>첫 고정비 추가</button>
            </div>
          ) : Object.entries(fixedByCategory).map(([cat, items]) => (
            <div key={cat} style={{ ...s.card, marginBottom: 10 }}>
              <div style={s.cardTitle}>
                <span>{items.some(i => i.record_type === 'expense') && <CategoryDot category={cat} />}{cat}</span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 }}>
                  {fmtFull(items.filter(i => i.is_active && i.record_type === 'expense').reduce((s, i) => s + Number(i.amount), 0))}
                </span>
              </div>
              {items.map(item => (
                <div key={item.id} style={{ ...s.recRow, opacity: item.is_active ? 1 : 0.4 }}>
                  <div style={{ ...s.recType, ...(item.record_type === 'income' ? s.incomeType : s.expenseType) }}>
                    {item.record_type === 'income' ? '수입' : '지출'}
                  </div>
                  <div style={s.recInfo}>
                    <div style={s.recTitle}>
                      {item.memo}
                      {item.person && <span style={s.personBadge}>{item.person}</span>}
                    </div>
                    {item.subcategory && <div style={s.recMeta}>{item.subcategory}</div>}
                  </div>
                  <div style={{ ...s.recAmount, color: item.record_type === 'income' ? 'var(--success)' : 'var(--danger)', flexShrink: 0 }}>
                    {item.record_type === 'income' ? '+' : '-'}{fmtFull(Number(item.amount))}
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    <span style={s.iconBtn} {...clickable(() => handleFixedToggle(item))} title={item.is_active ? '비활성화' : '활성화'}>{item.is_active ? '켜짐' : '꺼짐'}</span>
                    <span style={s.iconBtn} {...clickable(() => openEditFixed(item))}><Icon name="pencil" /></span>
                    <span style={{ ...s.iconBtn, color: 'var(--danger)' }} {...clickable(() => handleFixedDelete(item.id))}>×</span>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* ── 내역 추가 모달 */}
      {recModal && (
        <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) setRecModal(false); }}>
          <div className="ui-dialog" style={s.modal}>
            <div style={s.modalHeader}>
              <span style={s.modalTitle}>내역 추가</span>
              <span style={s.modalClose} {...clickable(() => setRecModal(false))}>×</span>
            </div>
            <div style={s.field}>
              <div style={s.toggleRow}>
                <div style={{ ...s.toggleBtn, ...(recForm.record_type === 'expense' ? s.toggleExpense : s.toggleOff) }} {...clickable(() => setRecForm(f => ({ ...f, record_type: 'expense', category: '' })))}>지출</div>
                <div style={{ ...s.toggleBtn, ...(recForm.record_type === 'income'  ? s.toggleIncome  : s.toggleOff) }} {...clickable(() => setRecForm(f => ({ ...f, record_type: 'income',  category: '' })))}>수입</div>
              </div>
            </div>
            <div style={s.field}>
              <label style={s.label}>카테고리 (직접 입력 또는 선택)</label>
              <input style={{ ...s.input, marginBottom: 8 }} placeholder="카테고리 입력 (예: 보험료, 주거비)" value={recForm.category}
                onChange={e => setRecForm(f => ({ ...f, category: e.target.value }))} />
              <div style={s.catGrid}>
                {(recForm.record_type === 'expense'
                  ? ['식비','교통','쇼핑','의료','교육','문화·여가','통신','주거·관리비','보험','기타']
                  : INCOME_CATS
                ).map(cat => (
                  <div key={cat} className="ui-chip" style={{ ...s.catChip, ...(recForm.category === cat ? s.catChipActive : {}) }}
                    {...clickable(() => setRecForm(f => ({ ...f, category: f.category === cat ? '' : cat })))}>
                    {cat}
                  </div>
                ))}
              </div>
            </div>
            <div style={s.field}>
              <label style={s.label}>금액 (원) *</label>
              <input style={s.input} type="number" placeholder="예: 50000" value={recForm.amount}
                onChange={e => setRecForm(f => ({ ...f, amount: e.target.value }))} autoFocus />
              {recForm.amount && !isNaN(Number(recForm.amount)) && Number(recForm.amount) > 0 && (
                <div style={s.amountPreview}>{fmtFull(Number(recForm.amount))}</div>
              )}
            </div>
            <div className="ui-cols-2" style={s.twoFieldRow}>
              <div>
                <label style={s.label}>메모</label>
                <input style={s.input} placeholder="예: 스타벅스" value={recForm.memo} onChange={e => setRecForm(f => ({ ...f, memo: e.target.value }))} />
              </div>
              <div>
                <label style={s.label}>날짜</label>
                <input style={s.input} type="date" value={recForm.recorded_at} onChange={e => setRecForm(f => ({ ...f, recorded_at: e.target.value }))} />
              </div>
            </div>
            {recFormErr && <div style={s.formError}>{recFormErr}</div>}
            <div style={s.modalFooter}>
              <button style={s.btnSecondary} onClick={() => setRecModal(false)}>취소</button>
              <button style={{ ...s.btnPrimary, opacity: recSaving ? 0.7 : 1 }} onClick={handleRecSave} disabled={recSaving}>{recSaving ? '저장 중...' : '추가'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── 고정비 추가/편집 모달 */}
      {fixedModal && (
        <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) { setFixedModal(false); setEditItem(null); } }}>
          <div className="ui-dialog" style={s.modal}>
            <div style={s.modalHeader}>
              <span style={s.modalTitle}>{editItem ? '고정비 수정' : '고정비 추가'}</span>
              <span style={s.modalClose} {...clickable(() => { setFixedModal(false); setEditItem(null); })}>×</span>
            </div>
            <div style={s.field}>
              <div style={s.toggleRow}>
                <div style={{ ...s.toggleBtn, ...(fixedForm.record_type === 'expense' ? s.toggleExpense : s.toggleOff) }} {...clickable(() => setFixedForm(f => ({ ...f, record_type: 'expense' })))}>지출</div>
                <div style={{ ...s.toggleBtn, ...(fixedForm.record_type === 'income'  ? s.toggleIncome  : s.toggleOff) }} {...clickable(() => setFixedForm(f => ({ ...f, record_type: 'income'  })))}>수입</div>
              </div>
            </div>
            <div style={s.field}>
              <label style={s.label}>카테고리 *</label>
              <input style={{ ...s.input, marginBottom: 8 }} placeholder="예: 보험료, 주거, 통신비" value={fixedForm.category}
                onChange={e => setFixedForm(f => ({ ...f, category: e.target.value }))} autoFocus />
              <div style={s.catGrid}>
                {(fixedForm.record_type === 'expense'
                  ? ['식비','교통','쇼핑','의료','교육','문화·여가','통신','주거·관리비','보험','대출','세금·공과금','기타']
                  : INCOME_CATS
                ).map(cat => (
                  <div key={cat} className="ui-chip" style={{ ...s.catChip, ...(fixedForm.category === cat ? s.catChipActive : {}) }}
                    {...clickable(() => setFixedForm(f => ({ ...f, category: f.category === cat ? '' : cat })))}>
                    {cat}
                  </div>
                ))}
              </div>
            </div>
            <div className="ui-cols-2" style={s.twoFieldRow}>
              <div>
                <label style={s.label}>소분류</label>
                <input style={s.input} placeholder="예: DB손해보험(종합)" value={fixedForm.subcategory} onChange={e => setFixedForm(f => ({ ...f, subcategory: e.target.value }))} />
              </div>
            </div>
            <div className="ui-cols-2" style={s.twoFieldRow}>
              <div>
                <label style={s.label}>항목명 *</label>
                <input style={s.input} placeholder="예: 승스 종합보험" value={fixedForm.memo} onChange={e => setFixedForm(f => ({ ...f, memo: e.target.value }))} />
              </div>
              <div>
                <label style={s.label}>대상자</label>
                <input style={s.input} placeholder="예: 승스, 승이, 공통" value={fixedForm.person} onChange={e => setFixedForm(f => ({ ...f, person: e.target.value }))} />
              </div>
            </div>
            <div style={s.field}>
              <label style={s.label}>금액 (원) *</label>
              <input style={s.input} type="number" placeholder="예: 97060" value={fixedForm.amount} onChange={e => setFixedForm(f => ({ ...f, amount: e.target.value }))} />
              {fixedForm.amount && !isNaN(Number(fixedForm.amount)) && Number(fixedForm.amount) > 0 && (
                <div style={s.amountPreview}>{fmtFull(Number(fixedForm.amount))}</div>
              )}
            </div>
            {fixedFormErr && <div style={s.formError}>{fixedFormErr}</div>}
            <div style={s.modalFooter}>
              <button style={s.btnSecondary} onClick={() => { setFixedModal(false); setEditItem(null); }}>취소</button>
              <button style={{ ...s.btnPrimary, opacity: fixedSaving ? 0.7 : 1 }} onClick={handleFixedSave} disabled={fixedSaving}>{fixedSaving ? '저장 중...' : editItem ? '수정' : '추가'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 스타일 ───────────────────────────────────────────────────────────────────

const s: Record<string, React.CSSProperties> = {
  center:        { display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200, color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer' },
  pageHeader:    { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 },
  breadcrumb:    { fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 },
  title:         { fontSize: 20, fontWeight: 600, color: 'var(--text)' },
  btnPrimary:    { fontSize: 12, padding: '7px 14px', borderRadius: 8, border: 'none', background: 'var(--action)', color: 'var(--on-action)', cursor: 'pointer', whiteSpace: 'nowrap' },
  btnSecondary:  { fontSize: 12, padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer', whiteSpace: 'nowrap' },
  monthNav:      { display: 'flex', alignItems: 'center', gap: 8, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '5px 10px' },
  monthBtn:      { fontSize: 16, color: 'var(--text)', cursor: 'pointer', lineHeight: 1, userSelect: 'none' },
  monthLabel:    { fontSize: 13, fontWeight: 600, color: 'var(--text)', minWidth: 52, textAlign: 'center' },
  tabBar:        { display: 'flex', marginBottom: 20, boxShadow: 'inset 0 -2px var(--border)', overflowX: 'auto' },
  tabItem:       { fontSize: 13, padding: '9px 18px', cursor: 'pointer', color: 'var(--text-muted)', borderBottomWidth: 2, borderBottomStyle: 'solid', borderBottomColor: 'transparent', fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0 },
  tabActive:     { color: 'var(--text)', borderBottomColor: 'var(--text)', fontWeight: 600 },
  fourCol:       { gap: 12, marginBottom: 16 },
  statCard:      { background: 'var(--surface)', borderRadius: 12, padding: '14px 16px', border: '1px solid var(--border)' },
  statLabel:     { fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 },
  statValue:     { fontSize: 20, fontWeight: 600, marginBottom: 4 },
  statSub:       { fontSize: 12, color: 'var(--text-muted)' },
  statMeta:      { display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginTop: 2 },
  cmpLabel:      { fontSize: 12, color: 'var(--text-muted)', marginLeft: 2 },
  twoCol:        { gap: 14, marginBottom: 14 },
  card:          { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px', marginBottom: 14 },
  cardTitle:     { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  empty:         { fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' },
  emptyReport:   { textAlign: 'center', padding: '20px 0' },
  emptyIcon:     { fontSize: 24, marginBottom: 8 },
  emptyText:     { fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 4 },
  emptySub:      { fontSize: 12, color: 'var(--text-muted)' },
  monthBadgeOn:  { fontSize: 12, padding: '2px 7px', borderRadius: 8, background: 'color-mix(in srgb, var(--success) 12%, transparent)', color: 'var(--success)', fontWeight: 600 },
  monthBadgeOff: { fontSize: 12, padding: '2px 7px', borderRadius: 8, background: 'var(--surface-raised)', color: 'var(--text-muted)', fontWeight: 600 },
  linkBtn:       { fontSize: 12, color: 'var(--text)', cursor: 'pointer', textDecoration: 'underline' },
  rptList:       { maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, marginBottom: 10 },
  rptItem:       { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border)' },
  rptItemActive: { background: 'var(--surface-raised)' },
  rptBody:       { background: 'var(--bg)', borderRadius: 8, padding: '14px' },
  typeTab:       { fontSize: 12, padding: '3px 9px', borderRadius: 8, cursor: 'pointer', color: 'var(--text-muted)', border: '1px solid transparent' },
  typeTabActive: { color: 'var(--text)', background: 'var(--surface-raised)', fontWeight: 600 },
  recRow:        { display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid var(--border)' },
  recType:       { fontSize: 12, padding: '2px 6px', borderRadius: 4, fontWeight: 600, flexShrink: 0 },
  incomeType:    { color: 'var(--success)', background: 'color-mix(in srgb, var(--success) 12%, transparent)' },
  expenseType:   { color: 'var(--danger)', background: 'color-mix(in srgb, var(--danger) 12%, transparent)' },
  recInfo:       { flex: 1, minWidth: 0 },
  recTitle:      { fontSize: 13, fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 },
  recMeta:       { fontSize: 12, color: 'var(--text-muted)', marginTop: 1 },
  recAmount:     { fontSize: 13, fontWeight: 600, textAlign: 'right' },
  deleteBtn:     { fontSize: 16, color: 'var(--text-muted)', cursor: 'pointer', flexShrink: 0, padding: '2px 4px' },
  personBadge:   { fontSize: 12, padding: '1px 6px', borderRadius: 8, background: 'var(--surface-raised)', color: 'var(--text)', fontWeight: 600 },
  iconBtn:       { fontSize: 14, color: 'var(--text-muted)', cursor: 'pointer', padding: '2px 5px', borderRadius: 4 },
  overlay:       { position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 },
  modal:         { background: 'var(--surface)', borderRadius: 12, padding: '24px', width: 460, boxShadow: 'var(--shadow)', maxHeight: '90vh', overflowY: 'auto' },
  modalHeader:   { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle:    { fontSize: 16, fontWeight: 600, color: 'var(--text)' },
  modalClose:    { fontSize: 20, color: 'var(--text-muted)', cursor: 'pointer', lineHeight: 1 },
  field:         { marginBottom: 14 },
  label:         { display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 500 },
  input:         { width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 13, color: 'var(--text)', boxSizing: 'border-box', background: 'var(--surface)' },
  amountPreview: { fontSize: 12, color: 'var(--text)', marginTop: 4, fontWeight: 500 },
  toggleRow:     { display: 'flex', gap: 8 },
  toggleBtn:     { flex: 1, padding: '10px', borderRadius: 8, textAlign: 'center', fontSize: 13, fontWeight: 600, cursor: 'pointer', border: '1.5px solid transparent' },
  toggleIncome:  { background: 'color-mix(in srgb, var(--success) 12%, transparent)', color: 'var(--success)', borderColor: 'var(--success)' },
  toggleExpense: { background: 'color-mix(in srgb, var(--danger) 12%, transparent)', color: 'var(--danger)', borderColor: 'var(--danger)' },
  toggleOff:     { background: 'var(--surface-raised)', color: 'var(--text-muted)', borderColor: 'var(--border)' },
  catGrid:       { display: 'flex', flexWrap: 'wrap', gap: 6 },
  catChip:       { padding: '5px 11px', borderRadius: 12, fontSize: 12, border: '1px solid var(--border)', color: 'var(--text-secondary)', cursor: 'pointer', background: 'var(--bg)' },
  catChipActive: { background: 'var(--surface-raised)', borderColor: 'var(--text)', color: 'var(--text)', fontWeight: 600 },
  twoFieldRow:   { gap: 12, marginBottom: 14 },
  formError:     { fontSize: 12, color: 'var(--danger)', marginBottom: 12, background: 'color-mix(in srgb, var(--danger) 12%, transparent)', padding: '8px 12px', borderRadius: 8 },
  modalFooter:   { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 },
  table:         { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th:            { padding: '8px 12px', textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, borderBottom: '1px solid var(--border)' },
  td:            { padding: '9px 12px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border)' },
};
