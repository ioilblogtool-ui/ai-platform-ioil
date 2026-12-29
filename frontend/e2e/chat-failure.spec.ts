// 채팅 화면에서 저장·삭제가 실패하면 이유를 알리고 화면을 그대로 두는지 확인한다. API 응답은 브라우저에서 가짜로 답한다.
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const headers = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};

const lists: Record<string, unknown> = {
  '/api/conversations/projects/list': [{ id: 'p1', name: '가상 프로젝트' }],
  '/api/conversations/stats': { total_tokens: 0, per_conversation: {} },
  '/api/conversations': [{ id: 'a', title: '가상 대화' }],
  '/api/tasks': [{ id: 't1', title: '가상 할 일', status: 'todo', priority: 1 }],
};

test('채팅: 프로젝트·대화·할 일을 저장하거나 지우지 못하면 이유를 알리고 화면을 그대로 둔다', async ({ page }) => {
  await page.route(`${API_URL}/api/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    if (method === 'GET' && lists[pathname]) return route.fulfill({ status: 200, headers, json: lists[pathname] });
    if (['POST', 'PATCH', 'DELETE'].includes(method)) return route.fulfill({ status: 500, headers, json: { error: '가짜 오류' } });
    return route.fallback();
  });
  const alerts: string[] = [];
  page.on('dialog', (d) => { alerts.push(d.message()); return d.accept(); });
  const expectAlert = (message: string) => expect.poll(() => alerts.at(-1)).toBe(`${message}: 가짜 오류`);

  await page.goto('/chat');
  await page.getByRole('button', { name: '가상 대화 삭제' }).click();
  await expectAlert('대화를 삭제하지 못했습니다');
  await expect(page.getByTitle('가상 대화', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '새 프로젝트' }).click();
  await page.getByPlaceholder('프로젝트명').fill('새 이름');
  await page.getByRole('button', { name: '프로젝트 추가' }).click();
  await expectAlert('프로젝트를 만들지 못했습니다');
  await expect(page.getByPlaceholder('프로젝트명')).toHaveValue('새 이름');

  await page.getByRole('button', { name: '보드', exact: true }).click();
  await page.getByTitle('가상 프로젝트', { exact: true }).click();
  await expect(page.getByText('가상 할 일', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '시작', exact: true }).click();
  await expectAlert('할 일을 옮기지 못했습니다');
  await page.getByRole('button', { name: '보통', exact: true }).click();
  await expectAlert('우선순위를 바꾸지 못했습니다');
  await page.getByRole('button', { name: '할 일 삭제' }).click();
  await expectAlert('할 일을 삭제하지 못했습니다');
  await expect(page.getByText('가상 할 일', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '+ 할 일 추가' }).first().click();
  await page.getByPlaceholder('할 일 이름 (Enter 추가)').fill('새 할 일');
  await page.getByRole('button', { name: '추가', exact: true }).click();
  await expectAlert('할 일을 추가하지 못했습니다');
  await expect(page.getByPlaceholder('할 일 이름 (Enter 추가)')).toHaveValue('새 할 일');
});
