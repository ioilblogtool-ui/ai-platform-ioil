'use client';

// AA Workbench 화면 틀 (D-02: /aa 독립 화면). 인증 체크 + 왼쪽 메뉴.
// Studio(/aa/projects/[id]/architecture)는 캔버스 공간을 위해 메뉴 없이 전체 화면.
import { usePathname } from 'next/navigation';
import Sidebar, { type NavItem } from '@/components/Sidebar';
import { useRequireUser } from './useRequireUser';

const NAV: NavItem[][] = [[{ icon: 'layers', label: '프로젝트', href: '/aa/projects' }]];

export default function AaShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const user = useRequireUser();
  if (!user) return <div style={{ minHeight: '100vh' }} />;
  if (/^\/aa\/projects\/[^/]+\/architecture/.test(pathname)) {
    return <div style={{ height: '100vh', overflow: 'hidden' }}>{children}</div>;
  }
  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <Sidebar service="AA Workbench" sections={NAV} userEmail={user.email} />
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>{children}</main>
    </div>
  );
}
