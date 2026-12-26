import type { Metadata } from 'next';

export const metadata: Metadata = { title: '홈' };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <div data-theme="dark">{children}</div>;
}
