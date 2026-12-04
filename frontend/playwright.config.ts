// Playwright E2E — 로컬 전용 (CI에서는 돌리지 않는다). 실행: npm run test:e2e
// 백엔드(4000)·프론트(3000)가 떠 있으면 그대로 쓰고, 없으면 여기서 띄운다.
import { defineConfig, devices } from '@playwright/test';
import { AUTH_FILE } from './e2e/env';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,                    // 같은 테스트 계정·운영 Supabase를 쓰므로 순서대로
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3000',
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
  webServer: [
    { command: 'npm --prefix ../backend start', url: 'http://localhost:4000/health', reuseExistingServer: true, timeout: 60_000 },
    { command: 'npm run dev', url: 'http://localhost:3000', reuseExistingServer: true, timeout: 120_000 },
  ],
});
