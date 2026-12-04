// E2E 공통 설정. 로컬 전용 — 테스트 사용자 A의 로그인 정보는 backend/.env.test.local(Git 제외)에서 읽는다.
// 운영과 같은 Supabase를 쓰므로 만드는 데이터는 TEST_PREFIX로 시작하고, 각 테스트가 끝나면 API로 지운다.
import fs from 'node:fs';
import path from 'node:path';

const envFile = path.resolve(__dirname, '../../backend/.env.test.local');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const E = process.env;
const REQUIRED = ['AA_TEST_SUPABASE_URL', 'AA_TEST_SUPABASE_ANON_KEY', 'AA_TEST_USER_A_EMAIL', 'AA_TEST_USER_A_PASSWORD'];
const missing = REQUIRED.filter((k) => !E[k]);

/** 설정이 없으면 이유 문자열, 있으면 false. 각 테스트가 test.skip()에 쓴다 */
export const skipReason: string | false = missing.length
  ? `E2E 설정 없음 (backend/.env.test.local): ${missing.join(', ')}`
  : false;

export const TEST_PREFIX = '[aa-test]';
export const API_URL = E.E2E_API_URL || 'http://localhost:4000';
export const AUTH_FILE = path.resolve(__dirname, '.auth/user-a.json');

export const userA = { email: E.AA_TEST_USER_A_EMAIL ?? '', password: E.AA_TEST_USER_A_PASSWORD ?? '' };
export const supabaseConfig = { url: E.AA_TEST_SUPABASE_URL ?? '', anonKey: E.AA_TEST_SUPABASE_ANON_KEY ?? '' };
