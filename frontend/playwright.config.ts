// Playwright E2E. 실행: npm run test:e2e (로컬), CI는 .github/workflows/ci.yml의 DB job
// 로컬 Supabase(Docker)를 쓰는 E2E 전용 백엔드(4100)·프론트(3100)를 따로 띄운다 (e2e/env.ts).
import { defineConfig, devices } from '@playwright/test';
import { AUTH_FILE, BACKEND_PORT, BASE_URL, backendEnv, FAKE_CLAUDE_PORT, frontendEnv, FRONTEND_PORT, skipReason } from './e2e/env';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 900 },   // 데스크톱 전용 UI
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, storageState: AUTH_FILE },
      dependencies: ['setup'],
    },
  ],
  // 설정이 없거나 로컬이 아니면 서버를 띄우지 않고 테스트가 건너뛴다
  webServer: skipReason ? undefined : [
    {
      command: 'node e2e/fake-claude.mjs',
      url: `http://127.0.0.1:${FAKE_CLAUDE_PORT}`,
      env: { FAKE_CLAUDE_PORT: String(FAKE_CLAUDE_PORT) },
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'npm --prefix ../backend start',
      url: `http://localhost:${BACKEND_PORT}/health`,
      env: backendEnv,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run dev -- --port ${FRONTEND_PORT}`,
      url: BASE_URL,
      env: frontendEnv,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
