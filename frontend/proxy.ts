import { NextResponse, type NextRequest } from 'next/server';
import { buildCsp, cspHeaderName } from '@/lib/csp';

// 화면을 열 때마다 새 nonce를 만든다. Next.js는 요청 헤더의 CSP에서 nonce를 읽어 자기 스크립트에 붙인다
export function proxy(request: NextRequest) {
  const csp = buildCsp({
    nonce: Buffer.from(crypto.randomUUID()).toString('base64'),
    apiUrl: process.env.NEXT_PUBLIC_API_URL,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    dev: process.env.NODE_ENV === 'development',
  });
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(cspHeaderName(process.env.CSP_ENFORCE), csp);
  return response;
}

export const config = { matcher: '/((?!_next/static|_next/image|favicon.ico).*)' };
