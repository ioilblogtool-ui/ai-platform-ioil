// AWS 구성도: 워커 노드를 추가하고 규격·대수를 적으면 노드에 사양이 보이고, 저장한 뒤에도 남는다.
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

test('워커 노드의 규격과 대수를 적으면 합계 사양이 보이고 저장된다', async ({ page }) => {
  const name = `${TEST_PREFIX} aws ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  await page.getByTestId('aa-view-tab-aws').click();
  await page.getByTestId('aa-palette-aws.nodegroup').click();
  const node = page.locator('.react-flow__node.selected');
  await expect(node).toHaveCount(1);
  await page.getByLabel('규격', { exact: true }).fill('m6i.2xlarge');
  await page.getByLabel('대수', { exact: true }).fill('3');
  await page.getByLabel('대수', { exact: true }).blur();
  await expect(node.getByTestId('aa-node-spec')).toHaveText(['m6i.2xlarge × 3', '24 vCPU · 96 GiB']);

  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
  await page.reload();
  await page.getByTestId('aa-view-tab-aws').click();
  await expect(page.getByTestId('aa-node-spec').filter({ hasText: '24 vCPU · 96 GiB' })).toHaveCount(1);
});
