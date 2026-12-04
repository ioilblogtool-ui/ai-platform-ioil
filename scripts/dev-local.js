#!/usr/bin/env node
// 로컬 Supabase(Docker)를 쓰는 개발 서버를 띄운다. 평소 개발 서버(4000·3000, 운영 Supabase)와 따로 돈다.
//   백엔드  http://localhost:4200  (backend/.env의 다른 값은 그대로, Supabase만 로컬로 덮음)
//   프론트  http://localhost:3200
//
// 실행 (저장소 루트):  node scripts/dev-local.js
// 전제: npx supabase@3.5.0 start → npx supabase@3.5.0 db reset → node scripts/db-local-env.js
// 로그인: 시드 테스트 사용자 e2e-a@local.test / local-test-password-a (B는 e2e-b@local.test / local-test-password-b)
// 포트 바꾸기: DEV_LOCAL_BACKEND_PORT, DEV_LOCAL_FRONTEND_PORT
//
// 주의: ANTHROPIC_API_KEY는 backend/.env 값을 그대로 쓴다 — AI 생성 버튼은 실제 Claude를 부르고 비용이 든다.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT, 'backend/.env.test.local');

function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}
const isLocalUrl = (url) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url || '');

if (!fs.existsSync(ENV_FILE)) {
  console.error('backend/.env.test.local이 없습니다. 로컬 Supabase를 켜고 `node scripts/db-local-env.js`를 먼저 실행하세요.');
  process.exit(1);
}
const local = parseEnv(fs.readFileSync(ENV_FILE, 'utf8'));
for (const k of ['AA_TEST_SUPABASE_URL', 'AA_TEST_SUPABASE_ANON_KEY', 'AA_TEST_SUPABASE_SERVICE_KEY']) {
  if (!local[k]) { console.error(`backend/.env.test.local에 ${k}가 없습니다. node scripts/db-local-env.js로 다시 만드세요.`); process.exit(1); }
}
// 운영 키가 들어 있으면 띄우지 않는다 — 이 스크립트는 로컬 DB 전용이다
if (!isLocalUrl(local.AA_TEST_SUPABASE_URL)) {
  console.error(`backend/.env.test.local이 로컬 Supabase가 아닙니다 (${local.AA_TEST_SUPABASE_URL}). node scripts/db-local-env.js로 다시 만드세요.`);
  process.exit(1);
}

const BACKEND_PORT = Number(process.env.DEV_LOCAL_BACKEND_PORT || 4200);
const FRONTEND_PORT = Number(process.env.DEV_LOCAL_FRONTEND_PORT || 3200);

// 이미 설정된 환경변수는 dotenv(backend/.env)·Next(.env.local)가 덮지 않으므로 여기서 넘긴 값이 이긴다
const backendEnv = {
  SUPABASE_URL: local.AA_TEST_SUPABASE_URL,
  SUPABASE_SERVICE_KEY: local.AA_TEST_SUPABASE_SERVICE_KEY,
  PORT: String(BACKEND_PORT),
  FRONTEND_URL: `http://localhost:${FRONTEND_PORT}`,
  SCHEDULER_USER_ID: '',   // 자동 아이디어 생성 스케줄러는 끈다
};
const frontendEnv = {
  NEXT_PUBLIC_SUPABASE_URL: local.AA_TEST_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: local.AA_TEST_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_API_URL: `http://localhost:${BACKEND_PORT}`,
};

const children = [];
function run(name, args, env) {
  const opts = { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] };
  // Windows는 npm.cmd라 셸이 필요하다. 인자는 이 파일의 고정값뿐이라 한 줄 명령으로 넘긴다
  const child = process.platform === 'win32'
    ? spawn(['npm', ...args].join(' '), { ...opts, shell: true })
    : spawn('npm', args, opts);
  const prefix = (chunk) => chunk.toString().split(/\r?\n/).filter(Boolean).map((l) => `[${name}] ${l}`).join('\n') + '\n';
  child.stdout.on('data', (c) => process.stdout.write(prefix(c)));
  child.stderr.on('data', (c) => process.stderr.write(prefix(c)));
  child.on('exit', (code, signal) => {
    console.log(`[${name}] 종료 (${signal || code})`);
    shutdown(code || 0);
  });
  children.push(child);
}

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (c.exitCode !== null) continue;
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/t', '/f'], { stdio: 'ignore' });
    else c.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log(`로컬 Supabase: ${local.AA_TEST_SUPABASE_URL}`);
console.log(`백엔드 http://localhost:${BACKEND_PORT} · 프론트 http://localhost:${FRONTEND_PORT}`);
console.log('로그인: e2e-a@local.test / local-test-password-a · 끄기: Ctrl+C');
run('backend', ['--prefix', 'backend', 'run', 'dev'], backendEnv);
run('frontend', ['--prefix', 'frontend', 'run', 'dev', '--', '--port', String(FRONTEND_PORT)], frontendEnv);
