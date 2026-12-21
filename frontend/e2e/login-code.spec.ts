// 메일 인증번호 로그인. 로컬 Supabase의 메일함(Mailpit)에서 번호를 읽으므로 원격에서는 건너뛴다 (실제 메일이 나감).
import { test, expect, type APIRequestContext } from '@playwright/test';
import { skipReason, supabaseConfig, userA } from './env';

const MAIL_URL = process.env.E2E_MAIL_URL || 'http://127.0.0.1:54324';
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(supabaseConfig.url);

test.skip(!!skipReason || !isLocal, skipReason || '로컬 Supabase가 아니라 메일함을 읽을 수 없습니다');
test.use({ storageState: { cookies: [], origins: [] } });

/** 받는 사람에게 온 메일 ID (최신순) */
async function mailIds(request: APIRequestContext, to: string): Promise<string[]> {
  const res = await request.get(`${MAIL_URL}/api/v1/search`, { params: { query: `to:${to}` } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).messages.map((m: { ID: string }) => m.ID);
}

test('메일로 받은 인증번호로 로그인한다', async ({ page, request }) => {
  const before = await mailIds(request, userA.email);
  await page.goto('/auth');
  await page.getByLabel('이메일').fill(userA.email);
  await page.getByRole('button', { name: '메일로 인증번호 받기' }).click();
  await expect(page.getByLabel('인증번호')).toBeFocused();
  await expect(page.getByRole('button', { name: /초 후 다시 받기/ })).toBeDisabled();

  let id: string | undefined;
  await expect.poll(async () => (id = (await mailIds(request, userA.email)).find((m) => !before.includes(m)))).toBeTruthy();
  const mail = await (await request.get(`${MAIL_URL}/api/v1/message/${id}`)).json();
  const code = String(mail.HTML).match(/>(\d{6,10})</)?.[1];
  expect(code, '메일 양식에 인증번호가 있어야 한다').toBeTruthy();

  const wrong = code!.replace(/^\d/, (d) => String((Number(d) + 1) % 10));
  await page.getByLabel('인증번호').fill(wrong);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByText(/맞지 않거나 만료/)).toBeVisible();

  await page.getByLabel('인증번호').fill(` ${code!.slice(0, 3)} ${code!.slice(3)} `);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(/\/portal/);
});

test('초대받지 않은 이메일은 메일이 가지 않고, 화면은 똑같다', async ({ page, request }) => {
  const email = 'not-invited@local.test';
  await page.goto('/auth');
  await page.getByLabel('이메일').fill(email);
  await page.getByRole('button', { name: '메일로 인증번호 받기' }).click();
  await expect(page.getByLabel('인증번호')).toBeVisible();
  await expect(page.getByText(`${email} 계정이 있으면`)).toBeVisible();
  expect(await mailIds(request, email)).toEqual([]);
});
