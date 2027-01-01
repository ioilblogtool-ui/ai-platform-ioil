import type { Metadata } from 'next';
import { connection } from 'next/server';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';   // 화면에 나온 글자 묶음만 내려받는다
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'AI Platform', template: '%s | AI Platform' },
  description: '콘텐츠 운영, 개인 리포트, 아키텍처 설계를 위한 작업 공간',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();   // 요청마다 그려야 proxy.ts의 nonce가 스크립트에 붙는다 (미리 만들어 둔 화면에는 붙일 수 없다)
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
