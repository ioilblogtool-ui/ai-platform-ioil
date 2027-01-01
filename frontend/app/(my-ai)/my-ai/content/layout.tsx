import { StudioProvider } from '@/components/my-ai/content/StudioContext';
import StudioFrame from '@/components/my-ai/content/StudioFrame';

export default function ContentStudioLayout({ children }: { children: React.ReactNode }) {
  return <StudioProvider><StudioFrame>{children}</StudioFrame></StudioProvider>;
}
