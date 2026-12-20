import type { Metadata } from 'next';
import MyAiShell from '@/components/shell/MyAiShell';

export const metadata: Metadata = { title: '나만의 AI' };

export default function MyAiLayout({ children }: { children: React.ReactNode }) {
  return <div data-theme="light" data-service="my"><MyAiShell>{children}</MyAiShell></div>;
}
