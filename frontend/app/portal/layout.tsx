import type { Metadata } from 'next';

export const metadata: Metadata = { title: '서비스 선택' };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <div data-theme="dark">{children}</div>;
}
