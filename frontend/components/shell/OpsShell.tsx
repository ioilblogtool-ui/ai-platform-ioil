'use client';

import Sidebar, { type NavItem } from '@/components/Sidebar';
import { useRequireUser } from './useRequireUser';

const NAV: NavItem[][] = [
  [
    { icon: 'grid', label: '대시보드', href: '/dashboard' },
    { icon: 'list', label: '콘텐츠', href: '/contents' },
    { icon: 'file', label: '문서', href: '/documents' },
    { icon: 'clock', label: '작업', href: '/jobs' },
    { icon: 'upload', label: '배포', href: '/deployments' },
  ],
  [
    { icon: 'sparkles', label: '프롬프트', href: '/prompt-library' },
    { icon: 'template', label: '템플릿', href: '/templates' },
    { icon: 'chart', label: 'AI 사용량', href: '/ai-usage' },
    { icon: 'settings', label: '설정', href: '/settings' },
  ],
  [{ icon: 'chat', label: '채팅', href: '/chat' }],
];

export default function OpsShell({ children }: { children: React.ReactNode }) {
  const user = useRequireUser();
  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
      <Sidebar service="Content Ops" sections={NAV} userEmail={user?.email} />
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>{children}</main>
    </div>
  );
}
