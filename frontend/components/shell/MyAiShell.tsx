'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { getMyAiModules } from '@/lib/api';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { ServiceBrand, SwitchService } from '@/components/ServiceNav';

// 항상 표시되는 고정 메뉴 (모듈 선택과 무관)
const FIXED_NAV: { key: string; label: string; path: string }[] = [
  { key: 'home',    label: '홈', path: '/my-ai' },
  { key: 'reports', label: '리포트', path: '/my-ai/reports' },
];

// 모듈 선택에 따라 표시 여부가 결정되는 메뉴
const MODULE_NAV: { key: string; label: string; path: string }[] = [
  { key: 'assets',     label: '자산', path: '/my-ai/assets' },
  { key: 'budget',     label: '가계부', path: '/my-ai/budget' },
  { key: 'news',       label: '뉴스', path: '/my-ai/news' },
  { key: 'realestate', label: '부동산', path: '/my-ai/realestate' },
  { key: 'parenting',  label: '육아', path: '/my-ai/parenting' },
  { key: 'portfolio',  label: '투자', path: '/my-ai/portfolio' },
  { key: 'health',     label: '건강', path: '/my-ai/health' },
  { key: 'career',     label: '커리어', path: '/my-ai/career' },
  { key: 'learning',   label: '학습', path: '/my-ai/learning' },
];

export default function MyAiShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const supabase = createClient();

  const [userName, setUserName] = useState('');
  const [activeModules, setActiveModules] = useState<string[] | null>(null); // null = 로딩중

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push('/auth'); return; }
      setUserName(user.user_metadata?.name || user.email?.split('@')[0] || '');

      // setup 페이지는 모듈 체크 불필요
      if (pathname === '/my-ai/setup') {
        setActiveModules([]);
        return;
      }

      try {
        const res = await getMyAiModules();
        const modules: { module_key: string; is_active: boolean }[] = res?.data ?? [];
        const active = modules.filter(m => m.is_active).map(m => m.module_key);

        // 등록된 모듈이 없으면 설정 페이지로 리다이렉트
        if (active.length === 0) {
          router.push('/my-ai/setup');
          return;
        }

        setActiveModules(active);
      } catch {
        setActiveModules([]);
      }
    })();
  }, [pathname]);

  // 활성 모듈 기준으로 표시할 네비 구성
  const visibleModuleNav = activeModules
    ? MODULE_NAV.filter(item => activeModules.includes(item.key))
    : [];

  const navItems = [...FIXED_NAV, ...visibleModuleNav];

  // 모듈을 불러오기 전에는 로고만 보여준다 (메뉴가 바뀌며 깜빡이지 않게)
  const loading = activeModules === null && pathname !== '/my-ai/setup';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{
        height: 56, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 24, padding: '0 32px',
        position: 'sticky', top: 0, zIndex: 100, background: 'var(--surface)', borderBottom: '1px solid var(--border)',
      }}>
        <ServiceBrand name="나만의 AI" />
        {!loading && (
          <>
            <nav aria-label="나만의 AI 메뉴" style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', overflowX: 'auto', scrollbarWidth: 'none' }}>
              {navItems.map(item => {
                const active = pathname === item.path || (item.path !== '/my-ai' && pathname.startsWith(item.path));
                return (
                  <Link key={item.key} href={item.path} className="ui-tab" aria-current={active ? 'page' : undefined}>{item.label}</Link>
                );
              })}
            </nav>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 'none' }}>
              {userName && <span style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 8 }}>{userName}</span>}
              <Link href="/my-ai/setup" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label="모듈 설정" title="모듈 설정"><Icon name="settings" /></Link>
              <SwitchService className="ui-btn ui-btn-ghost" />
            </div>
          </>
        )}
      </header>
      {!loading && (
        <main style={{ flex: 1, boxSizing: 'border-box', width: '100%', maxWidth: 1152, margin: '0 auto', padding: '32px 24px 48px' }}>
          {children}
        </main>
      )}
    </div>
  );
}
