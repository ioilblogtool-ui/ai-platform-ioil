'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { getMyAiModules, getAssets, getSnapshots, getBudget, getMyAiReports, generateMyAiReport, AiReport, ModuleKey } from '@/lib/api';
import Icon from '@/components/Icon';
import QuickEntry from '@/components/my-ai/QuickEntry';
import { currentNetWorth, NetWorth } from '@/lib/my-ai/net-worth';

const MODULE_META: Record<string, { icon: string; name: string; desc: string; cycle: string; group: '자산' | '생활' }> = {
  assets:     { icon: 'wallet',    name: '자산 관리',   desc: '부동산, 주식, 현금',  cycle: '월간 리포트', group: '자산' },
  budget:     { icon: 'chart',     name: '가계부',      desc: '수입과 지출, 예산',   cycle: '월간 리포트', group: '자산' },
  realestate: { icon: 'home',      name: '부동산',      desc: '관심 매물 시세',      cycle: '주간 리포트', group: '자산' },
  portfolio:  { icon: 'trend-up',  name: '투자',        desc: '주식·ETF 포트폴리오', cycle: '주간 분석',   group: '자산' },
  news:       { icon: 'news',      name: '뉴스 브리핑', desc: '관심 키워드 요약',    cycle: '일간 리포트', group: '생활' },
  parenting:  { icon: 'baby',      name: '육아',        desc: '성장 기록과 발달',    cycle: '주간 리포트', group: '생활' },
  health:     { icon: 'dumbbell',  name: '건강',        desc: '체중, 수면, 운동',    cycle: '주간 리포트', group: '생활' },
  career:     { icon: 'briefcase', name: '커리어',      desc: '목표, 스킬, 성과',    cycle: '월간 리포트', group: '생활' },
  recruit:    { icon: 'search',    name: '채용',        desc: '관심 조건에 맞는 공고', cycle: '매일 수집',   group: '생활' },
  learning:   { icon: 'book',      name: '학습',        desc: '과목별 학습 시간',    cycle: '주간 리포트', group: '생활' },
};
const CYCLE: Record<string, string> = { daily: '매일', weekly: '주간', monthly: '월간' };

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return '방금 전';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

function formatAmount(n: number) {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 100000000) return `${sign}${(abs / 100000000).toFixed(1)}억 원`;
  if (abs >= 10000) return `${sign}${Math.round(abs / 10000).toLocaleString()}만 원`;
  return `${sign}${abs.toLocaleString()}원`;
}

export default function MyAiHomePage() {
  const router = useRouter();
  const supabase = createClient();

  const [userName, setUserName] = useState('');
  const [activeModules, setActiveModules] = useState<string[]>([]);
  const [reports, setReports] = useState<AiReport[]>([]);
  const [reportTotal, setReportTotal] = useState(0);
  const [netWorth, setNetWorth] = useState<NetWorth | null>(null);
  const [monthExpense, setMonthExpense] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    async function init() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { router.push('/auth'); return; }
      setUserName(userData.user.user_metadata?.name || userData.user.email?.split('@')[0] || '');

      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth() + 1;

      const [modRes, rptRes, assetRes, budgetRes, snapRes] = await Promise.allSettled([
        getMyAiModules(),
        getMyAiReports({ limit: 5 }),
        getAssets(),
        getBudget({ year, month }),
        getSnapshots({ limit: 1 }),
      ]);

      if (modRes.status === 'fulfilled') {
        const mods: any[] = modRes.value?.data ?? [];
        setActiveModules(mods.filter((m: any) => m.is_active).map((m: any) => m.module_key));
      }

      if (rptRes.status === 'fulfilled') {
        setReports(rptRes.value?.data ?? []);
        setReportTotal(rptRes.value?.total ?? 0);
      }

      // 스냅샷을 못 불러오면 자산 화면과 다른 금액이 나오지 않게 비워 둔다
      if (snapRes.status === 'fulfilled') {
        const snapshots: any[] = snapRes.value?.data ?? [];
        if (snapshots.length > 0 || assetRes.status === 'fulfilled') {
          setNetWorth(currentNetWorth(snapshots, assetRes.status === 'fulfilled' ? assetRes.value?.data ?? [] : []));
        }
      }

      if (budgetRes.status === 'fulfilled') {
        setMonthExpense(budgetRes.value?.summary?.expense ?? null);
      }

      setLoading(false);
    }
    init();
  }, []);

  // 기록을 저장하면 이번 달 지출만 다시 읽는다. 실패하면 보이던 값을 둔다
  async function refreshExpense() {
    const now = new Date();
    try {
      const res = await getBudget({ year: now.getFullYear(), month: now.getMonth() + 1 });
      setMonthExpense(res?.summary?.expense ?? null);
    } catch { /* 다음에 열 때 다시 읽는다 */ }
  }

  // 채용은 리포트를 만들지 않는다
  const reportModule = activeModules.find(k => k !== 'recruit');

  async function handleGenerate() {
    if (!reportModule) return;
    setGenerating(true);
    try {
      await generateMyAiReport(reportModule as ModuleKey);
      const res = await getMyAiReports({ limit: 5 });
      setReports(res?.data ?? []);
      setReportTotal(res?.total ?? 0);
    } catch (e: any) {
      alert(`리포트를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.\n(${e.message})`);
    } finally {
      setGenerating(false);
    }
  }

  const moduleCards = activeModules.filter(k => MODULE_META[k]);
  const groups = (['자산', '생활'] as const)
    .map(name => ({ name, keys: moduleCards.filter(k => MODULE_META[k].group === name) }))
    .filter(g => g.keys.length > 0);

  return (
    <div>
      <div className="ui-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 600 }}>{userName ? `${userName}님의 기록` : '내 기록'}</h1>
          <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
            {loading ? '불러오는 중' : reports.length > 0 ? `최근 리포트: ${timeAgo(reports[0].generated_at)}` : '아직 만든 리포트가 없습니다'}
          </div>
        </div>
        <button type="button" className="ui-btn ui-btn-primary" onClick={handleGenerate} disabled={!reportModule || generating} aria-busy={generating}>
          <Icon name={generating ? 'refresh' : 'plus'} /> {generating ? '만드는 중' : '리포트 만들기'}
        </button>
      </div>

      <QuickEntry activeModules={activeModules} onSaved={refreshExpense} />

      {/* 순자산을 가장 크게 */}
      <div className="ui-cols-lead" style={{ gap: 12, marginBottom: 32 }}>
        <Stat label="총 순자산" note={netWorth?.date ? `${netWorth.date} 스냅샷 기준` : '자산에서 부채를 뺀 금액'} value={netWorth === null ? '–' : formatAmount(netWorth.value)} large />
        <Stat label="이번 달 지출" note="가계부 기준" value={monthExpense === null ? '–' : formatAmount(monthExpense)} />
        <Stat label="리포트" note="누계" value={loading ? '–' : `${reportTotal}개`} />
      </div>

      <SectionHeader title="사용 중인 모듈" href="/my-ai/setup" link="모두 관리" />
      {groups.map(g => (
        <section key={g.name} aria-label={g.name} style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 8, fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)' }}>{g.name}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
            {g.keys.map(key => {
              const mod = MODULE_META[key];
              return (
                <Link key={key} href={`/my-ai/${key}`} className="ui-card-link" style={{ padding: 20 }}>
                  <Icon name={mod.icon} size={20} style={{ display: 'block', color: 'var(--text-secondary)' }} />
                  <div style={{ marginTop: 12, fontWeight: 600 }}>{mod.name}</div>
                  <div style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>{mod.desc}</div>
                  <div style={{ marginTop: 8, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{mod.cycle}</div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
      {moduleCards.length === 0 && !loading && (
        <div style={{ ...panel, padding: 24, color: 'var(--text-muted)' }}>사용 중인 모듈이 없습니다. 모두 관리에서 모듈을 켜 주세요.</div>
      )}

      <div style={{ height: 16 }} />
      <SectionHeader title="최근 리포트" href="/my-ai/reports" link="전체 보기" />
      <div style={{ ...panel, overflow: 'hidden' }}>
        {(loading || reports.length === 0) && (
          <div style={{ padding: 24, color: 'var(--text-muted)' }}>
            {loading ? '불러오는 중' : '아직 만든 리포트가 없습니다. 리포트 만들기를 누르면 첫 리포트가 여기에 나옵니다.'}
          </div>
        )}
        {reports.map((r, i) => (
          <Link key={r.id} href="/my-ai/reports" className="ui-row ui-wrap" style={{
            display: 'flex', alignItems: 'center', columnGap: 16, rowGap: 4, padding: '14px 20px', color: 'inherit', textDecoration: 'none',
            borderTop: i ? '1px solid var(--border)' : 0,
          }}>
            <span className="ui-wide" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span>
            <span style={{ width: 120, fontSize: 13, color: 'var(--text-secondary)' }}>{MODULE_META[r.module_key]?.name ?? r.module_key} · {CYCLE[r.report_type] ?? '월간'}</span>
            <span style={{ width: 72, textAlign: 'right', fontSize: 13, color: 'var(--text-muted)' }}>{timeAgo(r.generated_at)}</span>
            <Icon name="chevron-right" color="var(--text-muted)" />
          </Link>
        ))}
      </div>
    </div>
  );
}

const panel: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 };

function Stat({ label, value, note, large }: { label: string; value: string; note: string; large?: boolean }) {
  return (
    <div style={{ ...panel, padding: 20 }}>
      <div style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ margin: '4px 0', fontSize: large ? 32 : 24, lineHeight: '40px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{note}</div>
    </div>
  );
}

function SectionHeader({ title, href, link }: { title: string; href: string; link: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
      <h2 style={{ margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>{title}</h2>
      <Link href={href} className="ui-link">{link}</Link>
    </div>
  );
}
