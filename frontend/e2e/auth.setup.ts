// 로그인 한 번 → 세션(쿠키)을 저장해 다른 테스트가 재사용한다.
import { test as setup, expect } from '@playwright/test';
import { AUTH_FILE, isLocal, skipReason, userA } from './env';
import { mailsBeforeSend, waitForCode } from './mail';

setup('테스트 사용자 A로 로그인', async ({ page }) => {
  setup.skip(!!skipReason, skipReason || '');
  const before = isLocal ? await mailsBeforeSend(userA.email) : [];
  await page.goto('/auth');
  await page.getByLabel('이메일').fill(userA.email);
  await page.getByLabel('비밀번호', { exact: true }).fill(userA.password);
  await page.getByRole('button', { name: '로그인' }).click();
  if (isLocal) {
    await page.getByLabel('인증번호').fill(await waitForCode(userA.email, before));
    await page.getByRole('button', { name: '로그인' }).click();
  }
  await expect(page).toHaveURL(/\/portal/);
  await page.context().storageState({ path: AUTH_FILE });
});
