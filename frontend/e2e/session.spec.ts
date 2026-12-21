// 화면 틀의 로그인 확인: 저장된 로그인이 있으면 자료를 바로 부르고, 확인에 실패하면 로그인 화면으로 보낸다.
import { test, expect } from '@playwright/test';
import { skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

test('로그인 확인이 늦어도 자료를 먼저 보여 준다', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/auth/me', async (route) => { await held; await route.continue(); });
  for (const [path, api] of [['/aa/projects', '/api/aa/projects'], ['/casebook/cases', '/api/casebook/cases'], ['/my-ai/reports', '/api/my-ai/reports']]) {
    const answered = page.waitForResponse((r) => r.url().includes(api) && r.request().method() === 'GET');
    await page.goto(path);
    expect((await answered).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(path));
  }
  release();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('저장된 로그인이 유효하지 않으면 로그인 화면으로 보낸다', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.request().method() === 'OPTIONS' ? route.continue() : route.fulfill({
    status: 401, json: { error: '유효하지 않은 토큰입니다.' }, headers: { 'access-control-allow-origin': '*' },
  }));
  for (const path of ['/aa/projects', '/casebook/cases', '/my-ai', '/dashboard', '/portal', '/chat']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/auth/);
  }
});

test('로그인 화면으로 보낸 뒤 늦게 온 응답이 화면을 다시 옮기지 않는다', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const cors = { 'access-control-allow-origin': '*' };
  await page.route('**/api/auth/me', (route) => route.request().method() === 'OPTIONS' ? route.continue() : route.fulfill({
    status: 401, json: { error: '유효하지 않은 토큰입니다.' }, headers: cors,
  }));
  await page.route('**/api/my-ai/modules', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.continue();
    await held;
    return route.fulfill({ json: { data: [] }, headers: cors });
  });
  await page.goto('/my-ai/reports');
  await expect(page).toHaveURL(/\/auth/);
  const late = page.waitForResponse('**/api/my-ai/modules');
  release();
  await late;
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(/\/auth/);
});

test('백엔드에 연결하지 못하면 화면을 닫지 않는다', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.abort());
  await page.goto('/aa/projects');
  await expect(page.getByRole('heading', { name: '프로젝트' }).first()).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(/\/aa\/projects/);
});
