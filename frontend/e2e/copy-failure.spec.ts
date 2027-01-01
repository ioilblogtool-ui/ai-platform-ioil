// 템플릿을 복사하지 못하면 알리고 '복사됨'을 보이지 않는지 확인한다. API 응답과 클립보드는 브라우저에서 가짜로 답한다.
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const headers = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};

test('템플릿: 복사가 막히면 이유를 알리고, 되면 복사됨을 보인다', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { blockCopy: boolean };
    state.blockCopy = true;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { if (state.blockCopy) throw new DOMException('막힘', 'NotAllowedError'); } } });
  });
  await page.route(`${API_URL}/api/templates**`, (route) => (route.request().method() === 'GET'
    ? route.fulfill({
      status: 200,
      headers,
      json: [{ id: 't1', name: '가상 템플릿', doc_type: 'plan', content_type: null, content: '가상 내용', is_default: false }],
    })
    : route.fallback()));
  const alerts: string[] = [];
  page.on('dialog', (d) => { alerts.push(d.message()); return d.accept(); });

  await page.goto('/templates');
  await page.getByText('가상 템플릿', { exact: true }).first().click();
  await page.getByRole('button', { name: '복사', exact: true }).click();
  await expect.poll(() => alerts).toEqual(['복사하지 못했습니다. 내용을 직접 선택해 복사하세요.']);
  await expect(page.getByRole('button', { name: '복사됨' })).toHaveCount(0);

  await page.evaluate(() => { (window as unknown as { blockCopy: boolean }).blockCopy = false; });
  await page.getByRole('button', { name: '복사', exact: true }).click();
  await expect(page.getByRole('button', { name: '복사됨' })).toBeVisible();
  expect(alerts).toHaveLength(1);
});
