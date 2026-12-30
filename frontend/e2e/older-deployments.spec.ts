// 배포 목록에서 101번째부터의 이전 배포를 보고, 통계가 필터와 관계없이 전체인지 확인한다. API 응답은 브라우저에서 가짜로 답한다.
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const headers = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};

// 1번이 가장 최근. 성공 110개, 실패 10개
const deployments = Array.from({ length: 120 }, (_, i) => ({
  id: `d${i + 1}`, platform: 'vercel', environment: 'prod', status: i < 110 ? 'success' : 'failed',
  content_items: { title: `가상 배포 ${i + 1}` },
}));
const stats = { total: 120, status: { success: 110, failed: 10 }, platform: { vercel: 120 } };

test('배포: 이전 배포를 더 보고, 필터를 바꿔도 전체 개수는 그대로다', async ({ page }) => {
  await page.route(`${API_URL}/api/deployments**`, (route) => {
    const { searchParams } = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.fallback();
    const status = searchParams.get('status');
    const matched = deployments.filter((d) => !status || d.status === status);
    return route.fulfill({ status: 200, headers, json: { data: matched.slice(0, Number(searchParams.get('limit'))), total: matched.length, stats } });
  });

  await page.goto('/deployments');
  const more = page.getByRole('button', { name: '이전 배포 더 보기' });
  await expect(page.getByText('120개 중 최근 100개')).toBeVisible();
  await expect(page.getByText('가상 배포 101', { exact: true })).toHaveCount(0);

  await more.click();
  await expect(page.getByText('가상 배포 120', { exact: true })).toBeVisible();
  await expect(more).toHaveCount(0);

  await page.getByRole('button', { name: '실패', exact: true }).click();
  await expect(page.getByText('가상 배포 1', { exact: true })).toHaveCount(0);
  await expect(page.getByText('가상 배포 120', { exact: true })).toBeVisible();
  await expect(page.locator('header').getByText('120개', { exact: true })).toBeVisible();
  await expect(page.getByText('110', { exact: true })).toBeVisible();
});
