'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { getMyAiModules, getMyHome, getMyAiReports, generateMyAiReport, AiReport, ModuleKey } from '@/lib/api';
import { LoadError } from '@/components/Card';
import Icon from '@/components/Icon';
import QuickEntry from '@/components/my-ai/QuickEntry';
import TodoList from '@/components/my-ai/TodoList';
import { AssetTrend, BudgetTrend } from '@/components/my-ai/HomeCharts';
import { useLatest } from '@/hooks/useLatest';
import { hasWidget, modulePath, shortWon, widgetView, type MyHome } from '@/lib/my-ai/home';

const MODULE_META: Record<string, { icon: string; name: string }> = {
  assets:     { icon: 'wallet',    name: '자산 관리' },
  budget:     { icon: 'chart',     name: '가계부' },
  realestate: { icon: 'home',      name: '부동산' },
  portfolio:  { icon: 'trend-up',  name: '투자' },
  news:       { icon: 'news',      name: '뉴스 브리핑' },
  parenting:  { icon: 'baby',      name: '육아' },
  health:     { icon: 'dumbbell',  name: '건강' },
  career:     { icon: 'briefcase', name: '커리어' },
  recruit:    { icon: 'search',    name: '채용' },
  learning:   { icon: 'book',      name: '학습' },
  content:    { icon: 'sparkles',  name: '콘텐츠' },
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

const shortDate = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

/** 홈의 숫자 칸. 켠 모듈의 것만 만들고, 못 불러온 값은 0이 아니라 '–'로 둔다 */
function statsOf(home: MyHome | null, activeModules: string[]) {
  const { netWorth, goal, month } = home?.numbers ?? { netWorth: null, goal: null, month: null };
  const missing = home ? '불러오지 못했습니다' : '불러오는 중';
  const stats: StatProps[] = [];
  if (activeModules.includes('assets')) {
    const change = netWorth?.mom == null ? '' : ` · 직전 기록보다 ${netWorth.mom < 0 ? '−' : '+'}${Math.abs(netWorth.mom).toFixed(1)}%`;
    stats.push({ label: '총 순자산', href: '/my-ai/assets', value: netWorth ? shortWon(netWorth.value) : '–',
      note: !netWorth ? missing : netWorth.date ? `${shortDate(netWorth.date)} 스냅샷 기준${change}` : '자산에서 부채를 뺀 금액' });
    stats.push({ label: '올해 자산 목표', href: '/my-ai/assets', value: goal ? `${goal.rate.toFixed(1)}%` : '–',
      note: !netWorth ? missing : goal ? `목표 ${shortWon(goal.target)}${goal.achieved ? ' · 달성' : ''}` : '정한 목표가 없습니다' });
  }
  if (activeModules.includes('budget')) {
    stats.push({ label: '이번 달 지출', href: '/my-ai/budget', value: month ? shortWon(month.expense) : '–',
      note: !month ? missing : month.budget ? `예산 ${shortWon(month.budget.total)} 중 ${Math.round((month.budget.spent / month.budget.total) * 100)}% 사용` : '정한 예산이 없습니다' });
    stats.push({ label: '이번 달 저축 가능액', href: '/my-ai/budget', value: month ? shortWon(month.saving) : '–',
      note: !month ? missing : month.target ? `목표 ${shortWon(month.target)}의 ${Math.max(0, Math.round((month.saving / month.target) * 100))}%` : '수입에서 지출을 뺀 금액' });
  }
  return stats;
}

export default function MyAiHomePage() {
  const router = useRouter();
  const begin = useLatest();

  const [userName, setUserName] = useState('');
  const [activeModules, setActiveModules] = useState<string[] | null>(null);
  const [home, setHome] = useState<MyHome | null>(null);
  const [reports, setReports] = useState<AiReport[] | null>(null);
  const [errors, setErrors] = useState<{ modules?: boolean; home?: boolean; reports?: boolean }>({});
  const [generating, setGenerating] = useState(false);

  const read = useCallback(async <T,>(key: 'modules' | 'home' | 'reports', request: Promise<T>, apply: (value: T) => void) => {
    let failed = false;
    try { apply(await request); }
    catch (err) { console.error(`나만의 AI 홈 불러오기 실패: ${key}`, err); failed = true; }
    setErrors((all) => ({ ...all, [key]: failed }));
  }, []);
  const loadModules = useCallback(() => read('modules', getMyAiModules(), (res) =>
    setActiveModules((res?.data ?? []).filter((m: { is_active: boolean }) => m.is_active).map((m: { module_key: string }) => m.module_key))), [read]);
  // 다시 읽다가 실패하면 보이던 값을 둔다
  const loadHome = useCallback(() => {
    const isLatest = begin();
    return read('home', getMyHome(), (res) => { if (isLatest()) setHome(res.data); });
  }, [read, begin]);
  const loadReports = useCallback(() => read('reports', getMyAiReports({ limit: 5 }), (res) => setReports(res?.data ?? [])), [read]);

  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => {
      if (!data.user) { router.push('/auth'); return; }
      setUserName(data.user.user_metadata?.name || data.user.email?.split('@')[0] || '');
      loadModules(); loadHome(); loadReports();
    });
  }, [router, loadModules, loadHome, loadReports]);

  // 채용과 콘텐츠는 리포트를 만들지 않는다
  const modules = (activeModules ?? []).filter((k) => MODULE_META[k]);
  const reportModule = modules.find((k) => k !== 'recruit' && k !== 'content');

  async function handleGenerate() {
    if (!reportModule) return;
    setGenerating(true);
    try {
      await generateMyAiReport(reportModule as ModuleKey);
      await loadReports();
    } catch (e) {
      alert(`리포트를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.\n(${e instanceof Error ? e.message : '알 수 없는 오류'})`);
    } finally {
      setGenerating(false);
    }
  }

  const stats = statsOf(home, modules);

  return (
    <div>
      <div className="ui-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 600 }}>{userName ? `${userName}님의 기록` : '내 기록'}</h1>
          {reports && (
            <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
              {reports.length > 0 ? `최근 리포트: ${timeAgo(reports[0].generated_at)}` : '아직 만든 리포트가 없습니다'}
            </div>
          )}
        </div>
        <button type="button" className="ui-btn ui-btn-primary" onClick={handleGenerate} disabled={!reportModule || generating} aria-busy={generating}>
          <Icon name={generating ? 'refresh' : 'plus'} /> {generating ? '만드는 중' : '리포트 만들기'}
        </button>
      </div>

      {errors.modules && !activeModules && <LoadError what="사용 중인 모듈을" onRetry={loadModules} />}
      {activeModules && modules.length === 0 && (
        <div style={{ ...panel, padding: 24, marginBottom: 24, color: 'var(--text-muted)' }}>사용 중인 모듈이 없습니다. <Link href="/my-ai/setup" className="ui-link">모듈 고르기</Link></div>
      )}

      {errors.home && !home
        ? <LoadError what="확인할 일을" onRetry={loadHome} />
        : <TodoList home={home} failed={(home?.failed ?? []).map((k) => MODULE_META[k]?.name ?? k)} onRetry={loadHome} />}

      {stats.length > 0 && !(errors.home && !home) && (
        <div className={stats.length === 4 ? 'ui-cols-4' : 'ui-cols-2'} style={{ gap: 12, marginBottom: 24 }}>
          {stats.map((s) => <Stat key={s.label} {...s} />)}
        </div>
      )}

      <QuickEntry activeModules={modules} onSaved={loadHome} />

      {home && (modules.includes('assets') || modules.includes('budget')) && (
        <div className={modules.includes('assets') && modules.includes('budget') ? 'ui-cols-2' : undefined} style={{ gap: 12, marginBottom: 32 }}>
          {modules.includes('assets') && !home.failed.includes('assets') && <AssetTrend rows={home.trends.assets} />}
          {modules.includes('budget') && !home.failed.includes('budget') && <BudgetTrend rows={home.trends.budget} />}
        </div>
      )}

      {modules.some(hasWidget) && (
        <section aria-label="나의 생활 현황" style={{ marginBottom: 32 }}>
          <SectionHeader title="나의 생활 현황" href="/my-ai/setup" link="모듈 관리" />
          {!(errors.home && !home) && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))', gap: 12 }}>
              {modules.filter(hasWidget).map((key) => {
                const { label, value, note, tone } = widgetView(key, home);
                return (
                  <Link key={key} href={modulePath(key)} className="ui-card-link" style={{ padding: '16px 20px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, lineHeight: '20px' }}>
                      <Icon name={MODULE_META[key].icon} color="var(--text-secondary)" /> <span style={{ flex: 1, fontWeight: 600 }}>{MODULE_META[key].name}</span>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{label}</span>
                    </div>
                    <div style={{ margin: '6px 0 2px', fontSize: 20, lineHeight: '28px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: tone && `var(--${tone})` }}>{value}</div>
                    <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{note}</div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      <SectionHeader title="최근 리포트" href="/my-ai/reports" link="전체 보기" />
      <div style={{ ...panel, overflow: 'hidden' }}>
        {errors.reports && !reports && <LoadError what="최근 리포트를" onRetry={loadReports} />}
        {!errors.reports && !reports?.length && (
          <div style={{ padding: 24, color: 'var(--text-muted)' }}>
            {reports ? '아직 만든 리포트가 없습니다. 리포트 만들기를 누르면 첫 리포트가 여기에 나옵니다.' : '불러오는 중'}
          </div>
        )}
        {reports?.map((r, i) => (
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

interface StatProps { label: string; value: string; note: string; href: string }

function Stat({ label, value, note, href }: StatProps) {
  return (
    <Link href={href} className="ui-card-link" style={{ padding: 20 }}>
      <div style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ margin: '4px 0', fontSize: 24, lineHeight: '36px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{note}</div>
    </Link>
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
