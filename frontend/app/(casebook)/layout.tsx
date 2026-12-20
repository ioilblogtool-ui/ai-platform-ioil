import type { Metadata } from 'next';
import CasebookShell from '@/components/shell/CasebookShell';

export const metadata: Metadata = { title: 'Casebook' };

export default function CasebookLayout({ children }: { children: React.ReactNode }) {
  return <div data-theme="dark" data-service="casebook"><CasebookShell>{children}</CasebookShell></div>;
}
