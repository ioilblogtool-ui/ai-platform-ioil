// 학습 화면에서 과목별 시간을 보고, 누른 과목의 기록만 모아 볼 수 있는지 확인한다. API 응답은 브라우저에서 가짜로 답한다.
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const headers = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};

// 오래된 날짜라 최근 30일 시간은 모두 0분이다
const record = (id: string, subject: string, study_min: number, memo: string) => ({
  id, module_key: 'learning', record_type: subject, recorded_at: '2026-01-02', data: { subject, study_min, memo },
});
const records = [
  record('r1', '가상 영어', 50, '영어 메모 하나'),
  record('r2', '가상영어', 40, '영어 메모 둘'),
  record('r3', '가상 수학', 30, '수학 메모'),
];

test('학습: 과목별 시간을 보고 누른 과목의 기록만 본다', async ({ page }) => {
  const data: Record<string, unknown> = {
    '/api/my-ai/modules': [{ module_key: 'learning', is_active: true }],
    '/api/my-ai/reports': [],
    '/api/my-ai/records': records,
  };
  await page.route(`${API_URL}/api/my-ai/**`, (route) => {
    const found = data[new URL(route.request().url()).pathname];
    return route.request().method() === 'GET' && found ? route.fulfill({ status: 200, headers, json: { data: found } }) : route.fallback();
  });

  await page.goto('/my-ai/learning');
  const subjects = page.getByRole('group', { name: '과목별로 보기' });
  const english = subjects.getByRole('button', { name: /가상 영어/ });
  await expect(english).toContainText('30일 0분 · 전체 1h 30m');
  await expect(page.getByText('수학 메모', { exact: true })).toBeVisible();

  await english.click();
  await expect(english).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('수학 메모', { exact: true })).toHaveCount(0);
  await expect(page.getByText('영어 메모 하나', { exact: true })).toBeVisible();
  await expect(page.getByText('영어 메모 둘', { exact: true })).toBeVisible();

  await subjects.getByRole('button', { name: '전체', exact: true }).click();
  await expect(page.getByText('수학 메모', { exact: true })).toBeVisible();
});
