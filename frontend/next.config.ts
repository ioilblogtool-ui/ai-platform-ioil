import type { NextConfig } from 'next';

// 모든 화면에 붙이는 보안 헤더. 다른 사이트가 이 화면을 끼워 넣고 버튼을 누르게 하는 공격(클릭재킹)을 막는다.
// 스크립트 출처까지 제한하는 CSP는 넣지 않았다 (Next.js가 넣는 inline 스크립트에 nonce가 필요하다).
const securityHeaders = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
};

export default nextConfig;
