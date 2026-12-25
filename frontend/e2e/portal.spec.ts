// 포털 → 각 영역 진입 (읽기만 함, 데이터를 만들지 않는다)
import { test, expect } from '@playwright/test';
import { skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

test('포털에서 네 영역을 고를 수 있다', async ({ page }) => {
  await page.goto('/portal');
  for (const name of ['Content Ops', '나만의 AI', 'AA Workbench', 'Casebook']) {
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }
});

test('통합 홈에서 오늘 확인할 것과 서비스별 개수를 불러온다', async ({ page }) => {
  await page.goto('/portal');
  await expect(page.getByRole('heading', { name: /^오늘 확인할 것/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^AA Workbench 진행 중 프로젝트 \d+$/ })).toBeVisible();
  await expect(page.getByText(/불러오지 못/)).toHaveCount(0);
});

test('포털 → Content Ops 대시보드', async ({ page }) => {
  await page.goto('/portal');
  await page.getByText('Content Ops', { exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole('heading', { name: '대시보드' })).toBeVisible();
});

test('포털 → AA Workbench 프로젝트 목록', async ({ page }) => {
  await page.goto('/portal');
  await page.getByText('AA Workbench', { exact: true }).click();
  await expect(page).toHaveURL(/\/aa/);
  await page.goto('/aa/projects');
  await expect(page.getByRole('heading', { name: '프로젝트', exact: true })).toBeVisible();
});

test('로그인하지 않으면 /auth로 보낸다', async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto('/aa/projects');
  await expect(page).toHaveURL(/\/auth/);
  await context.close();
});
