import type { Metadata } from 'next';

export const metadata: Metadata = { title: '채팅' };

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  return <div data-theme="dark" data-reset>{children}</div>;
}
