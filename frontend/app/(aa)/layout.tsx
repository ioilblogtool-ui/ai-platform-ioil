import type { Metadata } from 'next';
import AaShell from '@/components/shell/AaShell';

export const metadata: Metadata = { title: 'AA Workbench' };

export default function AaLayout({ children }: { children: React.ReactNode }) {
  return <div data-theme="dark" data-service="aa"><AaShell>{children}</AaShell></div>;
}
