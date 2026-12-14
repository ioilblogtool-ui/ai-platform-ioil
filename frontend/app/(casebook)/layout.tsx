'use client';

// Casebook 레이아웃: 인증 체크 + 아이콘 레일 (AA Workbench와 같은 구성)
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase';

const NAV = [
  { icon: '▤', label: '케이스', href: '/casebook/cases' },
  { icon: '↻', label: '개선 로그', href: '/casebook/improvements' },
  { icon: '◇', label: '버전 이력', href: '/casebook/versions' },
  { icon: '⚙', label: '코드 설정', href: '/casebook/settings' },
];

export default function CasebookLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) { router.push('/auth'); return; }
      setReady(true);
    });
  }, [router]);

  if (!ready) return <div style={{ minHeight: '100vh', background: '#080809' }} />;

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#080809', color: '#c8c6c0', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <aside style={{
        width: 64, flexShrink: 0, background: 'linear-gradient(180deg, #0c0c10 0%, #0a0a0d 100%)',
        borderRight: '1px solid rgba(255,255,255,0.05)', display: 'flex', flexDirection: 'column',
        alignItems: 'center', padding: '14px 0', gap: 6, position: 'relative',
      }}>
        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: 'linear-gradient(90deg, transparent, #c8a96e, transparent)' }} />
        <div title="Casebook" style={{
          width: 34, height: 34, borderRadius: 9, background: 'rgba(200,169,110,0.12)', border: '1px solid rgba(200,169,110,0.4)',
          color: '#c8a96e', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 12, marginBottom: 12,
        }}>CB</div>
        {NAV.map((item) => {
          const active = pathname.startsWith(item.href);
          return (
            <button key={item.href} title={item.label} aria-label={item.label} onClick={() => router.push(item.href)} style={{
              width: 42, height: 42, borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 17,
              background: active ? 'rgba(200,169,110,0.12)' : 'transparent', color: active ? '#c8a96e' : 'rgba(255,255,255,0.35)',
            }}>{item.icon}</button>
          );
        })}
        <div style={{ flex: 1 }} />
        <button title="서비스 전환" aria-label="서비스 전환" onClick={() => router.push('/portal')} style={{
          width: 42, height: 42, borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 15,
          background: 'transparent', color: 'rgba(255,255,255,0.35)',
        }}>↩</button>
      </aside>
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>{children}</main>
    </div>
  );
}
