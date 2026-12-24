'use client';

import Sidebar, { type NavItem } from '@/components/Sidebar';
import { useRequireUser } from './useRequireUser';

const NAV: NavItem[][] = [
  [
    { icon: 'clipboard', label: '케이스', href: '/casebook/cases' },
    { icon: 'chart', label: '전체 요약', href: '/casebook/summary' },
    { icon: 'refresh', label: '개선 로그', href: '/casebook/improvements' },
    { icon: 'layers', label: '버전 이력', href: '/casebook/versions' },
  ],
  [{ icon: 'settings', label: '코드 설정', href: '/casebook/settings' }],
];

export default function CasebookShell({ children }: { children: React.ReactNode }) {
  const user = useRequireUser();
  if (!user) return <div style={{ minHeight: '100vh' }} />;
  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
      <Sidebar service="Casebook" sections={NAV} userEmail={user.email} />
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>{children}</main>
    </div>
  );
}
