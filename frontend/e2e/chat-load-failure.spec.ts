// 채팅 화면에서 목록을 불러오지 못하면 빈 목록이 아니라 오류와 다시 시도를 보이는지 확인한다. API 응답은 브라우저에서 가짜로 답한다.
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const headers = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};
const projects = [{ id: 'p1', name: '가상 프로젝트 하나' }, { id: 'p2', name: '가상 프로젝트 둘' }];

test('채팅: 목록을 불러오지 못하면 이유를 알리고, 다른 프로젝트의 목록을 남기지 않는다', async ({ page }) => {
  let failing = (path: string, project: string | null) => path.endsWith('/projects/list') || project === 'p2';
  await page.route(`${API_URL}/api/**`, (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.fallback();
    const project = searchParams.get('project_id');
    const lists: Record<string, unknown> = {
      '/api/conversations/projects/list': projects,
      '/api/conversations/stats': { total_tokens: 0, per_conversation: {} },
      '/api/conversations': [{ id: `c-${project}`, title: `대화 ${project ?? '전체'}` }],
      '/api/tasks': [{ id: `t-${project}`, title: `할 일 ${project}`, status: 'todo', priority: 1 }],
    };
    if (!lists[pathname]) return route.fallback();
    return failing(pathname, project)
      ? route.fulfill({ status: 500, headers, json: { error: '가짜 오류' } })
      : route.fulfill({ status: 200, headers, json: lists[pathname] });
  });
  const failed = (what: string) => page.getByRole('alert').filter({ hasText: `${what} 불러오지 못했습니다: 가짜 오류` });
  const retry = (what: string) => failed(what).getByRole('button', { name: '다시 시도' }).click();

  await page.goto('/chat');
  await expect(failed('프로젝트를')).toBeVisible();
  await expect(page.getByTitle('대화 전체', { exact: true })).toBeVisible();
  failing = (_path, project) => project === 'p2';
  await retry('프로젝트를');
  await expect(failed('프로젝트를')).toHaveCount(0);

  await page.getByTitle('가상 프로젝트 하나', { exact: true }).click();
  await expect(page.getByTitle('대화 p1', { exact: true })).toBeVisible();
  await page.getByTitle('가상 프로젝트 둘', { exact: true }).click();
  await expect(failed('대화 목록을')).toBeVisible();
  await expect(page.getByTitle('대화 p1', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: '보드', exact: true }).click();
  await expect(failed('할 일을')).toBeVisible();
  await expect(page.getByText('할 일 p1', { exact: true })).toHaveCount(0);

  failing = () => false;
  await retry('할 일을');
  await expect(page.getByText('할 일 p2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '채팅', exact: true }).click();
  await retry('대화 목록을');
  await expect(page.getByTitle('대화 p2', { exact: true })).toBeVisible();
  await expect(failed('대화 목록을')).toHaveCount(0);
});
