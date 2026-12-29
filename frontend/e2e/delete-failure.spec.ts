// 기록을 지우지 못했을 때 이유를 알리고 기록을 그대로 두는지 확인한다. API 응답은 브라우저에서 가짜로 답한다.
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const headers = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};

for (const [module, data, text] of [
  ['health', { weight: 70, memo: '가상 건강 메모' }, '가상 건강 메모'],
  ['learning', { subject: '가상 과목', study_min: 30 }, '가상 과목'],
  ['portfolio', { name: '가상 종목', asset_type: '국내주식', qty: 1, avg_price: 1000, cur_price: 1000 }, '가상 종목'],
] as const) {
  test(`${module}: 삭제에 실패하면 이유를 알리고 기록을 남기고, 성공하면 지운다`, async ({ page }) => {
    let fail = true;
    let deleted = false;
    await page.route(`${API_URL}/api/my-ai/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      const method = route.request().method();
      const reply = (status: number, json: unknown) => route.fulfill({ status, headers, json });
      if (method === 'DELETE' && pathname === '/api/my-ai/records/r1') {
        if (fail) return reply(500, { error: '가짜 오류' });
        deleted = true;
        return reply(200, { success: true });
      }
      if (method !== 'GET') return route.fallback();
      if (pathname === '/api/my-ai/modules') return reply(200, { data: [{ module_key: module, is_active: true }] });
      if (pathname === '/api/my-ai/reports') return reply(200, { data: [] });
      if (pathname === '/api/my-ai/records') {
        return reply(200, { data: deleted ? [] : [{ id: 'r1', module_key: module, record_type: null, data, recorded_at: '2026-12-01' }] });
      }
      return route.fallback();
    });
    const alerts: string[] = [];
    page.on('dialog', (d) => { if (d.type() === 'alert') alerts.push(d.message()); return d.accept(); });

    await page.goto(`/my-ai/${module}`);
    const record = page.getByText(text).first();
    await expect(record).toBeVisible();
    await page.getByRole('button', { name: '×', exact: true }).click();
    await expect.poll(() => alerts).toEqual(['삭제하지 못했습니다: 가짜 오류']);
    await expect(record).toBeVisible();

    fail = false;
    await page.getByRole('button', { name: '×', exact: true }).click();
    await expect(page.getByText(text)).toHaveCount(0);
    expect(alerts).toHaveLength(1);
  });
}
