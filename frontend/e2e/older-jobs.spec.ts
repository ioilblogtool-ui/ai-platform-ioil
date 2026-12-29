// 작업 목록에서 51번째부터의 이전 작업을 볼 수 있는지 확인한다. API 응답은 브라우저에서 가짜로 답한다.
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const headers = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};

// 1번이 가장 최근. 실패한 작업은 60개, 끝난 작업은 10개
const jobs = Array.from({ length: 70 }, (_, i) => ({
  id: `j${i + 1}`, job_type: 'plan_gen', status: i < 60 ? 'failed' : 'done',
  created_at: '2026-12-01T00:00:00Z', content_items: { title: `가상 작업 ${i + 1}` },
}));

test('작업: 이전 작업을 더 보고, 필터를 바꾸면 처음 개수로 돌아간다', async ({ page }) => {
  const limits: (string | null)[] = [];
  await page.route(`${API_URL}/api/jobs**`, (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (route.request().method() !== 'GET' || pathname !== '/api/jobs') return route.fallback();
    const status = searchParams.get('status');
    const matched = jobs.filter((job) => !status || job.status === status);
    limits.push(searchParams.get('limit'));
    return route.fulfill({ status: 200, headers, json: { data: matched.slice(0, Number(searchParams.get('limit'))), total: matched.length } });
  });

  await page.goto('/jobs');
  const more = page.getByRole('button', { name: '이전 작업 더 보기' });
  await expect(page.getByText('70개 중 최근 50개')).toBeVisible();
  await expect(page.getByText('가상 작업 51', { exact: true })).toHaveCount(0);

  await more.click();
  await expect(page.getByText('가상 작업 70', { exact: true })).toBeVisible();
  await expect(more).toHaveCount(0);
  expect(limits.at(-1)).toBe('100');

  await page.getByRole('button', { name: '실패', exact: true }).click();
  await expect(page.getByText('60개 중 최근 50개')).toBeVisible();
  expect(limits.at(-1)).toBe('50');
});
