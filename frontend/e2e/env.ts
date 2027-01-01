// E2E 공통 설정. 로컬 전용 — backend/.env.test.local(Git 제외, scripts/db-local-env.js가 만듦)을 읽는다.
// 기본은 로컬 Supabase(Docker)만 허용한다. 다른 Supabase(운영 등)를 쓰려면 E2E_ALLOW_REMOTE=1을 명시해야 한다.
// 그 경우에도 만드는 데이터는 TEST_PREFIX로 시작하고, 각 테스트가 끝나면 API로 지운다.
import fs from 'node:fs';
import path from 'node:path';

const envFile = path.resolve(__dirname, '../../backend/.env.test.local');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const E = process.env;
const REQUIRED = [
  'AA_TEST_SUPABASE_URL', 'AA_TEST_SUPABASE_ANON_KEY', 'AA_TEST_SUPABASE_SERVICE_KEY',
  'AA_TEST_USER_A_EMAIL', 'AA_TEST_USER_A_PASSWORD',
];
const missing = REQUIRED.filter((k) => !E[k]);
export const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(E.AA_TEST_SUPABASE_URL || '');

/** 실행하면 안 되는 이유 문자열, 괜찮으면 false. 각 테스트가 test.skip()에 쓴다 */
export const skipReason: string | false = missing.length
  ? `E2E 설정 없음 (backend/.env.test.local): ${missing.join(', ')} — node scripts/db-local-env.js`
  : !isLocal && E.E2E_ALLOW_REMOTE !== '1'
    ? 'backend/.env.test.local이 로컬 Supabase가 아닙니다. 로컬은 node scripts/db-local-env.js, 원격을 일부러 쓰려면 E2E_ALLOW_REMOTE=1'
    : false;

export const TEST_PREFIX = '[aa-test]';

// E2E 전용 서버 포트 — 평소 개발 서버(4000·3000, 운영 Supabase 설정)를 재사용하지 않도록 따로 띄운다
export const BACKEND_PORT = Number(E.E2E_BACKEND_PORT || 4100);
export const FRONTEND_PORT = Number(E.E2E_FRONTEND_PORT || 3100);
// 4190은 fetch가 막는 포트라 쓸 수 없다
export const FAKE_CLAUDE_PORT = Number(E.E2E_FAKE_CLAUDE_PORT || 4180);
export const API_URL = `http://localhost:${BACKEND_PORT}`;
export const BASE_URL = `http://localhost:${FRONTEND_PORT}`;
export const AUTH_FILE = path.resolve(__dirname, '.auth/user-a.json');

export const userA = { email: E.AA_TEST_USER_A_EMAIL ?? '', password: E.AA_TEST_USER_A_PASSWORD ?? '' };
export const supabaseConfig = { url: E.AA_TEST_SUPABASE_URL ?? '', anonKey: E.AA_TEST_SUPABASE_ANON_KEY ?? '' };

/** E2E 서버에 넘기는 환경변수. 이미 설정된 값을 덮으므로 .env / .env.local의 운영 설정보다 우선한다 */
export const backendEnv: Record<string, string> = {
  SUPABASE_URL: supabaseConfig.url,
  SUPABASE_SERVICE_KEY: E.AA_TEST_SUPABASE_SERVICE_KEY ?? '',
  PORT: String(BACKEND_PORT),
  FRONTEND_URL: BASE_URL,
  SCHEDULER_USER_ID: '',
  MOLIT_API_KEY: '',   // 실거래가를 실제로 받아 오지 않는다
  TWO_STEP_LOGIN: isLocal ? 'on' : 'off',   // 원격에서는 메일함을 읽을 수 없어 비밀번호만 확인한다
  ANTHROPIC_API_KEY: 'e2e-placeholder-no-claude',   // E2E는 Claude를 부르지 않는다 — 실수로 불러도 실제 호출·비용이 생기지 않게
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE_CLAUDE_PORT}`,   // 자료 분석과 내부 구성 제안은 e2e/fake-claude.mjs가 답한다
  AA_INTAKE_ENABLED: 'true',
  AA_ASSIST_ENABLED: 'true',
};
export const frontendEnv: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_URL: supabaseConfig.url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: supabaseConfig.anonKey,
  NEXT_PUBLIC_API_URL: API_URL,
  CSP_ENFORCE: 'true',   // 운영은 기록만 하더라도 여기서는 막아서, 깨지는 화면을 찾는다
  NEXT_PUBLIC_AA_INTAKE: 'true',
  NEXT_PUBLIC_AA_ASSIST: 'true',
};
