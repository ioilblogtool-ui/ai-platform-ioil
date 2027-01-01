// 화면이 불러와도 되는 것의 목록(Content-Security-Policy). proxy.ts가 요청마다 새 nonce로 만들어 붙인다.
// 화면에 남이 만든 스크립트가 끼어들어도 실행되지 않고, 정해 둔 서버 밖으로 자료를 보내지 못하게 한다.

const origin = (url: string | undefined) => {
  try { return url ? new URL(url).origin : ''; } catch { return ''; }
};

/** nonce: 이 요청의 확인 값. dev: 개발 서버에서만 React가 쓰는 eval을 허용한다 */
export function buildCsp({ nonce, apiUrl, supabaseUrl, dev }: { nonce: string; apiUrl?: string; supabaseUrl?: string; dev?: boolean }): string {
  const rules: [string, ...string[]][] = [
    ['default-src', "'self'"],
    // strict-dynamic: nonce가 붙은 Next.js 스크립트가 불러오는 나머지 묶음도 허용한다
    ['script-src', "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    ['style-src', "'self'", "'unsafe-inline'"],   // 스타일은 inline CSS로 쓴다 (CLAUDE.md)
    ['img-src', "'self'", 'data:', 'blob:'],      // Mermaid와 구성도 이미지
    ['font-src', "'self'", 'data:'],
    ['connect-src', "'self'", origin(apiUrl), origin(supabaseUrl)],   // 백엔드, Supabase 로그인과 자료 올리기
    ['worker-src', "'self'", 'blob:'],            // AA 자동 정렬
    ['object-src', "'none'"],
    ['base-uri', "'self'"],
    ['form-action', "'self'"],
    ['frame-ancestors', "'none'"],
  ];
  return rules.map((rule) => rule.filter(Boolean).join(' ')).join('; ');
}

/** CSP_ENFORCE=true면 막고, 아니면 브라우저 콘솔에 기록만 한다 */
export const cspHeaderName = (enforce: string | undefined) => (
  enforce === 'true' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only'
);
