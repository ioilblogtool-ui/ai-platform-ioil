'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, MessageSquare } from 'lucide-react';
import Brand from '@/components/Brand';
import { getHome } from '@/lib/api';
import { homeRows, homeTotal, type HomeRow, type HomeServices, type ServiceKey } from '@/lib/portal';
import { getSignedInUser } from '@/lib/session';
import { createClient } from '@/lib/supabase';

const SERVICES: { key: ServiceKey; name: string; href: string; accent: string; countLabel: string }[] = [
  { key: 'ops', name: 'Content Ops', href: '/dashboard', accent: 'var(--accent-ops)', countLabel: '진행 중 콘텐츠' },
  { key: 'my', name: '나만의 AI', href: '/my-ai', accent: 'var(--accent-my)', countLabel: '관심 공고' },
  { key: 'aa', name: 'AA Workbench', href: '/aa', accent: 'var(--accent-aa)', countLabel: '진행 중 프로젝트' },
  { key: 'casebook', name: 'Casebook', href: '/casebook', accent: 'var(--accent-casebook)', countLabel: '남은 개선' },
];
const serviceOf = (key: ServiceKey) => SERVICES.find((s) => s.key === key)!;
const TONE = { danger: 'var(--danger)', warning: 'var(--warning)', normal: 'var(--text-secondary)' };
const heading = { margin: 0, fontSize: 24, lineHeight: '32px', fontWeight: 600 } as const;

export default function PortalPage() {
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [home, setHome] = useState<HomeServices | 'loading' | 'error'>('loading');

  const load = useCallback(() => {
    setHome('loading');
    getHome().then((res) => setHome(res.data.services), (err) => { console.error('홈 요약 불러오기 실패', err); setHome('error'); });
  }, []);

  useEffect(() => {
    let alive = true;
    getSignedInUser().then((user) => {
      if (!alive) return;
      if (!user) { router.push('/auth'); return; }
      setUserName(user.user_metadata?.name || user.email?.split('@')[0] || '');
      load();
    });
    return () => { alive = false; };
  }, [router, load]);

  async function logout() {
    await createClient().auth.signOut();
    router.push('/auth');
  }

  const services = typeof home === 'string' ? null : home;

  return (
    <div style={{ minHeight: '100vh' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '20px 32px' }}>
        <Brand />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>
          {userName}
          <button type="button" className="ui-btn ui-btn-ghost" onClick={logout}>로그아웃</button>
        </div>
      </header>

      <main style={{ boxSizing: 'border-box', width: '100%', maxWidth: 1040, margin: '0 auto', padding: '32px 24px 96px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
          <h1 style={heading}>오늘 확인할 것{services && homeTotal(services) > 0 ? ` ${homeTotal(services)}` : ''}</h1>
          <span style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)' }}>
            {home !== 'loading' && new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}
          </span>
        </div>
        <TodayList home={home} onRetry={load} />

        <h2 style={{ margin: '40px 0 16px', fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>서비스</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 16 }}>
          {SERVICES.map((s) => (
            <Link key={s.key} href={s.href} className="ui-card-link" style={{ display: 'block', padding: '16px 20px' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600 }}>
                <span aria-hidden style={{ flex: 'none', width: 8, height: 8, background: s.accent }} />
                <span style={{ flex: 1 }}>{s.name}</span>
                <ChevronRight size={16} aria-hidden />
              </span>
              <span style={{ display: 'block', marginTop: 12, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{s.countLabel}</span>
              <span style={{ display: 'block', fontSize: 20, lineHeight: '28px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{services?.[s.key]?.count ?? '–'}</span>
            </Link>
          ))}
        </div>
        <Link href="/chat" className="ui-card-link" style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', padding: '16px 20px' }}>
          <MessageSquare size={16} aria-hidden style={{ color: 'var(--text-secondary)' }} />
          <span style={{ fontWeight: 600 }}>AI 채팅</span>
          <span style={{ flex: 1, color: 'var(--text-secondary)' }}>프로젝트별로 대화하고 할 일을 정리합니다.</span>
          <ChevronRight size={16} aria-hidden />
        </Link>
      </main>
    </div>
  );
}

function TodayList({ home, onRetry }: { home: HomeServices | 'loading' | 'error'; onRetry: () => void }) {
  const box = { overflow: 'hidden', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 } as const;
  const note = { padding: '14px 20px', fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)' } as const;
  if (home === 'loading') return <div style={{ ...box, ...note }}>불러오는 중</div>;

  const failed = home === 'error' ? null : SERVICES.filter((s) => !home[s.key]);
  const rows = home === 'error' ? [] : homeRows(home);
  return (
    <div style={box}>
      {rows.map((row, i) => <TodayRow key={row.key} row={row} first={i === 0} />)}
      {failed?.length === 0 && rows.length === 0 && <div style={note}>오늘 확인할 것이 없습니다.</div>}
      {failed?.length !== 0 && (
        <div role="alert" style={{ ...note, display: 'flex', alignItems: 'center', gap: 12, borderTop: rows.length ? '1px solid var(--border)' : 'none' }}>
          <span style={{ flex: 1 }}>{failed ? `불러오지 못한 서비스: ${failed.map((s) => s.name).join(', ')}` : '확인할 것을 불러오지 못했습니다.'}</span>
          <button type="button" className="ui-btn" onClick={onRetry}>다시 시도</button>
        </div>
      )}
    </div>
  );
}

function TodayRow({ row, first }: { row: HomeRow; first: boolean }) {
  const service = serviceOf(row.service);
  return (
    <Link href={row.href} className="ui-row" aria-label={[service.name, row.label, row.title, row.when].filter(Boolean).join(', ')}
      style={{
        display: 'grid', gridTemplateColumns: '8px 104px minmax(0, 1fr) auto 16px', alignItems: 'center', gap: 12, padding: '12px 20px',
        fontSize: 13, lineHeight: '20px', color: 'var(--text)', textDecoration: 'none', borderTop: first ? 'none' : '1px solid var(--border)',
      }}>
      <span title={service.name} style={{ width: 8, height: 8, background: service.accent }} />
      <span style={{ color: TONE[row.tone] }}>{row.label}</span>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.title}</span>
      <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>{row.when}</span>
      <ChevronRight size={16} aria-hidden style={{ color: 'var(--text-muted)' }} />
    </Link>
  );
}
