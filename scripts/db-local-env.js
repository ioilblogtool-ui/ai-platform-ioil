#!/usr/bin/env node
// 로컬 Supabase(Docker) 접속 정보로 backend/.env.test.local을 만든다.
// AA DB 테스트(backend/test/aa)와 Playwright E2E(frontend/e2e)가 이 파일을 읽어 로컬 DB를 쓴다.
//
// 실행 (저장소 루트):  node scripts/db-local-env.js
// 전제: npx supabase@3.5.0 start → npx supabase@3.5.0 db reset (supabase/seed.sql이 테스트 사용자 A·B를 만든다)
//
// 기존 backend/.env.test.local이 로컬이 아닌 Supabase(운영 등)를 가리키면 지우지 않고
// backend/.env.test.remote.local로 옮긴다. 그 파일이 이미 있으면 덮어쓰지 않고 멈춘다.
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGET = path.join(ROOT, 'backend/.env.test.local');
const REMOTE_BACKUP = path.join(ROOT, 'backend/.env.test.remote.local');
const SUPABASE_CLI = 'npx -y supabase@3.5.0';

// supabase/seed.sql과 같은 값 (로컬 전용 계정)
const LOCAL_USERS = {
  A: { id: 'aaaaaaaa-0000-4000-8000-00000000000a', email: 'e2e-a@local.test', password: 'local-test-password-a' },
  B: { id: 'bbbbbbbb-0000-4000-8000-00000000000b', email: 'e2e-b@local.test', password: 'local-test-password-b' },
};

function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

const isLocalUrl = (url) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url || '');

let status;
try {
  status = parseEnv(execSync(`${SUPABASE_CLI} status -o env`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
} catch (e) {
  console.error('로컬 Supabase 상태를 읽지 못했습니다. 먼저 `npx supabase@3.5.0 start`를 실행하세요.');
  console.error(String(e.stderr || e.message).trim());
  process.exit(1);
}
for (const k of ['API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY']) {
  if (!status[k]) { console.error(`supabase status에 ${k}가 없습니다.`); process.exit(1); }
}
if (!isLocalUrl(status.API_URL)) { console.error(`API_URL이 로컬이 아닙니다: ${status.API_URL}`); process.exit(1); }

if (fs.existsSync(TARGET)) {
  const current = parseEnv(fs.readFileSync(TARGET, 'utf8'));
  if (current.AA_TEST_SUPABASE_URL && !isLocalUrl(current.AA_TEST_SUPABASE_URL)) {
    if (fs.existsSync(REMOTE_BACKUP)) {
      console.error(`${path.relative(ROOT, TARGET)}가 로컬이 아닌 Supabase를 가리키고, ${path.relative(ROOT, REMOTE_BACKUP)}도 이미 있습니다. 둘 중 하나를 직접 정리한 뒤 다시 실행하세요.`);
      process.exit(1);
    }
    fs.renameSync(TARGET, REMOTE_BACKUP);
    console.log(`기존 설정(로컬 아님)을 ${path.relative(ROOT, REMOTE_BACKUP)}로 옮겼습니다.`);
  }
}

const lines = [
  '# 로컬 Supabase(Docker) 테스트 설정 — scripts/db-local-env.js가 만든 파일 (Git 제외). 직접 고치지 않는다.',
  '# 값은 로컬 스택 전용이다. 운영 Supabase 키를 여기에 넣지 않는다.',
  `AA_TEST_SUPABASE_URL=${status.API_URL}`,
  `AA_TEST_SUPABASE_SERVICE_KEY=${status.SERVICE_ROLE_KEY}`,
  `AA_TEST_SUPABASE_ANON_KEY=${status.ANON_KEY}`,
  `AA_TEST_USER_A_ID=${LOCAL_USERS.A.id}`,
  `AA_TEST_USER_B_ID=${LOCAL_USERS.B.id}`,
  `AA_TEST_USER_A_EMAIL=${LOCAL_USERS.A.email}`,
  `AA_TEST_USER_A_PASSWORD=${LOCAL_USERS.A.password}`,
  '',
];
fs.writeFileSync(TARGET, lines.join('\n'));
console.log(`${path.relative(ROOT, TARGET)}를 로컬 Supabase(${status.API_URL})로 썼습니다.`);
