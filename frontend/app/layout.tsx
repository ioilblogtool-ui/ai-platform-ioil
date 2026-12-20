import type { Metadata } from 'next';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';   // 화면에 나온 글자 묶음만 내려받는다
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'AI Platform', template: '%s | AI Platform' },
  description: '콘텐츠 운영, 개인 리포트, 아키텍처 설계를 위한 작업 공간',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
