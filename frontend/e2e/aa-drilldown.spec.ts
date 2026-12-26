// 내부 구성(Drill-down): Logical 컴포넌트 안으로 들어가 그리고, 경로를 따라 돌아오고, 지울 때 영향을 알린다.
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

async function openStudio(page: Page, template: string) {
  const name = `${TEST_PREFIX} drilldown ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId(`aa-template-${template}`).click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
}

test('컴포넌트 안으로 들어가 그리고, 경로를 따라 돌아온다', async ({ page }) => {
  await openStudio(page, 'web-api');
  const nodes = page.getByTestId('aa-node');
  await expect(nodes.first()).toBeVisible();
  const before = await nodes.count();
  const tabs = await page.getByTestId('aa-view-tabs').getByRole('button').count();
  await page.getByTestId('aa-coverage-open').click();
  const rows = page.getByTestId('aa-coverage-row');
  const covered = await rows.count();
  await page.keyboard.press('Escape');

  // 들어가기: 빈 화면과 경로
  await nodes.filter({ hasText: 'Order API' }).click();
  await page.getByTestId('aa-detail-open').click();
  const path = page.getByTestId('aa-detail-path');
  await expect(path).toContainText('Order API 내부 구성');
  await expect(nodes).toHaveCount(0);
  await expect(page.getByText('왼쪽 팔레트에서 Order API 안에 들어갈')).toBeVisible();

  // 안을 그리고 바깥 컴포넌트를 함께 보여 준다. 자기 자신은 목록에 없다
  await page.getByTestId('aa-palette-service').click();
  await expect(nodes).toHaveCount(1);
  await expect(page.getByTestId('aa-palette-ref').filter({ hasText: 'Order API' })).toHaveCount(0);
  await page.getByTestId('aa-palette-ref').first().click();
  await expect(nodes).toHaveCount(2);
  await expect(page.getByTestId('aa-node-outside')).toHaveCount(1);
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');

  // 새로고침해도 남고, 표시를 눌러 다시 들어간다
  await page.reload();
  await expect(nodes).toHaveCount(before);
  await expect(path).toBeHidden();
  await expect(page.getByTestId('aa-view-tabs').getByRole('button')).toHaveCount(tabs);
  await expect(page.getByTestId('aa-node-detail')).toHaveText('내부 1');
  await page.getByTestId('aa-node-detail').click();
  await expect(nodes).toHaveCount(2);

  // 돌아오면 들어갔던 컴포넌트가 골라져 있다
  await page.getByTestId('aa-detail-back').click();
  await expect(nodes).toHaveCount(before);
  await expect(page.getByTestId('aa-inspector')).toContainText('컴포넌트 1 · 관계 0');

  // 연결 현황에는 부모만 센다
  await page.getByTestId('aa-coverage-open').click();
  await expect(rows).toHaveCount(covered);
});

test('지울 때 내부 구성까지 알리고, 되돌리면 함께 돌아온다', async ({ page }) => {
  await openStudio(page, 'web-api');
  const nodes = page.getByTestId('aa-node');
  await expect(nodes.first()).toBeVisible();
  const before = await nodes.count();
  await nodes.filter({ hasText: 'Order API' }).click();
  await page.getByTestId('aa-detail-open').click();
  await page.getByTestId('aa-palette-service').click();
  await page.getByTestId('aa-palette-database').click();
  await expect(nodes).toHaveCount(2);
  await page.getByTestId('aa-detail-back').click();
  await expect(nodes).toHaveCount(before);

  await page.keyboard.press('Delete');
  const dialog = page.getByTestId('aa-delete-dialog');
  await expect(dialog.getByTestId('aa-delete-details')).toContainText('내부 구성 1개와 그 안의 컴포넌트 2개');
  await expect(dialog.getByTestId('aa-delete-nodes')).toHaveCount(0);
  await dialog.getByTestId('aa-delete-components').click();
  await expect(nodes).toHaveCount(before - 1);
  await page.getByTestId('aa-undo').click();
  await expect(page.getByTestId('aa-node-detail')).toHaveText('내부 2');

  // 내부 구성만 지우면 Logical로 돌아오고 컴포넌트는 남는다
  await page.getByTestId('aa-node-detail').click();
  await page.getByTestId('aa-detail-delete').click();
  await page.getByTestId('aa-detail-delete-confirm').click();
  await expect(nodes).toHaveCount(before);
  await expect(page.getByTestId('aa-node-detail')).toHaveCount(0);
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
});
