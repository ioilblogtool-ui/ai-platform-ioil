// 2단계 로그인 (비밀번호 + 메일 인증번호). 로컬 Supabase의 메일함에서 번호를 읽으므로 원격에서는 건너뛴다.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { API_URL, isLocal, skipReason, supabaseConfig, userA } from './env';
import { mailIds, mailsBeforeSend, waitForCode } from './mail';

test.skip(!!skipReason || !isLocal, skipReason || '로컬 Supabase가 아니라 메일함을 읽을 수 없습니다');
test.use({ storageState: { cookies: [], origins: [] } });

const me = (token: string) => fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
const client = () => createClient(supabaseConfig.url, supabaseConfig.anonKey, { auth: { persistSession: false } });

test('비밀번호 다음에 메일 인증번호까지 넣어야 들어간다', async ({ page }) => {
  const before = await mailsBeforeSend(userA.email);
  await page.goto('/auth');
  await page.getByLabel('이메일').fill(userA.email);
  await page.getByLabel('비밀번호', { exact: true }).fill(userA.password);
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByLabel('인증번호')).toBeFocused();
  await expect(page.getByRole('button', { name: /초 후 다시 받기/ })).toBeDisabled();
  const code = await waitForCode(userA.email, before);

  // 번호를 넣지 않고 주소로 들어가면 로그인 화면으로 돌아와 번호 단계부터 잇는다
  for (const path of ['/portal', '/aa/projects', '/chat', '/my-ai']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/auth/);
    await expect(page.getByLabel('인증번호')).toBeVisible();
  }

  await page.getByLabel('인증번호').fill(code.replace(/^\d/, (d) => String((Number(d) + 1) % 10)));
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByText(/맞지 않거나 만료/)).toBeVisible();

  await page.getByLabel('인증번호').fill(` ${code.slice(0, 3)} ${code.slice(3)} `);
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page).toHaveURL(/\/portal/);
  await page.reload();
  await expect(page.getByText('Content Ops', { exact: true })).toBeVisible();
});

test('비밀번호가 틀리면 메일을 보내지 않는다', async ({ page }) => {
  const before = await mailIds(userA.email);
  await page.goto('/auth');
  await page.getByLabel('이메일').fill(userA.email);
  await page.getByLabel('비밀번호', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByText('이메일 또는 비밀번호가 맞지 않습니다.')).toBeVisible();
  expect(await mailIds(userA.email)).toEqual(before);
});

test('Supabase를 직접 불러도 한 단계만으로는 API가 열리지 않는다', async () => {
  const byPassword = await client().auth.signInWithPassword(userA);
  expect((await me(byPassword.data.session!.access_token)).status).toBe(403);

  const mailOnly = client();
  const before = await mailsBeforeSend(userA.email);
  expect((await mailOnly.auth.signInWithOtp({ email: userA.email, options: { shouldCreateUser: false } })).error).toBeNull();
  const byMail = await mailOnly.auth.verifyOtp({ email: userA.email, token: await waitForCode(userA.email, before), type: 'email' });
  expect((await me(byMail.data.session!.access_token)).status).toBe(403);
});
