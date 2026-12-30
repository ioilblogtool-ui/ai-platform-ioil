// 채팅 화면의 삭제는 먼저 묻고, 취소하면 삭제 요청을 보내지 않는지 확인한다. API 응답은 브라우저에서 가짜로 답한다.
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

test('채팅: 대화와 할 일은 확인한 뒤에만 삭제한다', async ({ page }) => {
  const deleted: string[] = [];
  await page.route(`${API_URL}/api/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    if (method === 'GET' && lists[pathname]) return route.fulfill({ status: 200, headers, json: lists[pathname] });
    if (method === 'DELETE') { deleted.push(pathname); return route.fulfill({ status: 200, headers, json: { success: true } }); }
    return route.fallback();
  });
  const asked: string[] = [];
  let answer = false;
  page.on('dialog', (d) => { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); });

  await page.goto('/chat');
  const conversation = page.getByTitle('가상 대화', { exact: true });
  const removeConversation = page.getByRole('button', { name: '가상 대화 삭제' });
  await removeConversation.click();
  await expect.poll(() => asked.at(-1)).toContain('대화 “가상 대화”');
  await expect(conversation).toBeVisible();

  await page.getByRole('button', { name: '보드', exact: true }).click();
  await page.getByTitle('가상 프로젝트', { exact: true }).click();
  const task = page.getByText('가상 할 일', { exact: true });
  const removeTask = page.getByRole('button', { name: '할 일 삭제' });
  await removeTask.click();
  await expect.poll(() => asked.at(-1)).toContain('할 일 “가상 할 일”');
  await expect(task).toBeVisible();
  expect(deleted).toEqual([]);

  answer = true;
  await removeTask.click();
  await expect(task).toHaveCount(0);
  await page.getByRole('button', { name: '채팅', exact: true }).click();
  await removeConversation.click();
  await expect(conversation).toHaveCount(0);
  expect(deleted.map((path) => path.split('/').at(-1))).toEqual(['t1', 'a']);
});
