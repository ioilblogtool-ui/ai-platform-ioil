// Excel에서 복사한 서버 표를 붙여넣어 새 배치안으로 만들고, 한 번에 되돌린다.
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

// 가상 서버 100대
const rows = ['주문', '결제', '회원', '상품', '정산'].flatMap((system, s) => ['운영', '개발'].flatMap((env) => ['WEB', 'WAS'].flatMap((role) =>
  [1, 2, 3, 4, 5].map((i) => [system, env, role, `${role.toLowerCase()}-${s}-${i}`, `192.0.2.${s * 20 + i}`, 'RHEL 9', env === '운영' ? '8 Core' : '2 Core', role === 'WAS' ? 32 : 16].join('\t')))));
const TABLE = ['시스템\t환경\t역할\t서버명\tIP\tOS\tCPU\t메모리(GB)', ...rows, '주문\t운영\tDB\tdb-1\t\tRHEL 9\t2 x 8\t64'].join('\r\n');

test('서버 100대를 묶어 새 배치안으로 만들고 되돌린다', async ({ page }) => {
  const name = `${TEST_PREFIX} servers ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  await page.getByTestId('aa-view-tab-deployment').click();
  await page.getByTestId('aa-server-table-open').click();
  await page.getByTestId('aa-server-table-text').fill(TABLE);
  await expect(page.getByTestId('aa-server-table-summary')).toContainText('100줄, 서버 100대 → VM 20개');
  await expect(page.getByTestId('aa-server-table-skipped')).toContainText('102번째 줄 · vCPU를 읽지 못함: 2 x 8');
  const saved = page.waitForRequest((r) => r.method() === 'PUT' && r.url().includes('/draft'));
  await page.getByTestId('aa-server-table-insert').click();

  // 서버 이름과 IP는 고르지 않으면 서버로 보내지 않는다
  const body = (await saved).postData()!;
  expect(body).not.toContain('192.0.2.');
  expect(body).not.toContain('web-0-1');

  await expect(page.getByTestId('aa-server-table')).toBeHidden();
  await expect(page.getByLabel('배치안', { exact: true }).locator('option:checked')).toHaveText('서버 목록');
  await expect(page.getByTestId('aa-import-toast')).toContainText('서버 100대를 새 배치안에 넣었습니다');
  const env = page.locator('.react-flow__node').filter({ has: page.getByTestId('aa-container') }).filter({ hasText: '운영' }).first();
  await expect(env.getByTestId('aa-container-total')).toHaveText('VM 50 · 400 vCPU · 1200 GiB');

  await page.getByTestId('aa-import-undo').click();
  await expect(page.getByTestId('aa-import-toast')).toContainText('서버 표를 넣기 전으로 되돌렸습니다');
  await expect(page.getByLabel('배치안', { exact: true }).locator('option', { hasText: '서버 목록' })).toHaveCount(0);
});
