import type { Metadata } from 'next';
import OpsShell from '@/components/shell/OpsShell';

export const metadata: Metadata = { title: 'Content Ops' };

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return <div data-theme="dark" data-service="ops" data-reset><OpsShell>{children}</OpsShell></div>;
}
