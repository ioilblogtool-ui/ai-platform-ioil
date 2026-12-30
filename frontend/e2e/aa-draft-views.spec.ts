// Logical 구성에서 배치 초안을 만들고, 저장된 뒤 한 번에 되돌린다.
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

const shots = process.env.E2E_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

async function openStudio(page: Page, template: string) {
  const name = `${TEST_PREFIX} draft ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId(template).click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await expect(page.getByTestId('aa-node').first()).toBeVisible();
}

test('AWS와 K8s 초안을 함께 만들고 되돌린다', async ({ page }) => {
  await openStudio(page, 'aa-template-sample-migration');
  await page.getByTestId('aa-view-tab-aws').click();
  const variants = page.getByLabel('AWS 배치안', { exact: true });
  const before = await variants.locator('option').count();
  await page.getByTestId('aa-draft-open').click();
  const dialog = page.getByTestId('aa-draft');
  await expect(page.getByTestId('aa-draft-form-eks')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByTestId('aa-draft-row').first()).toBeVisible();
  await expect(page.getByTestId('aa-draft-summary')).toContainText('배치합니다');
  await shot(page, 'draft-dialog');
  await page.getByTestId('aa-draft-insert').click();

  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(variants.locator('option:checked')).toHaveText('초안 · EKS');
  await expect(page.getByTestId('aa-import-toast')).toContainText('초안을 넣었습니다');
  await expect(page.locator('.react-flow__node').filter({ hasText: '가용 영역 C' }).first()).toBeVisible();
  await shot(page, 'draft-aws');

  // K8s View는 이 EKS에 이어져 있다
  await page.getByTestId('aa-view-tab-kubernetes').click();
  await page.getByLabel('K8s View', { exact: true }).selectOption({ label: '초안 · EKS' });
  await expect(page.getByLabel('K8s 클러스터').locator('option:checked')).toHaveText('초안 · EKS · EKS');
  await expect(page.getByTestId('aa-node').first()).toBeVisible();
  await shot(page, 'draft-k8s');

  await page.getByTestId('aa-import-undo').click();
  await expect(page.getByTestId('aa-import-toast')).toContainText('초안을 넣기 전으로 되돌렸습니다');
  await page.getByTestId('aa-view-tab-aws').click();
  await expect(variants.locator('option')).toHaveCount(before);
});

test('놓을 곳을 바꿔 VM 초안을 만들고, 나중에 빠진 것만 더한다', async ({ page }) => {
  await openStudio(page, 'aa-template-sample-migration');
  await page.getByTestId('aa-view-tab-deployment').click();
  await page.getByTestId('aa-draft-open').click();
  const rows = page.getByTestId('aa-draft-row');
  const row = rows.filter({ hasText: '조회 DB' });
  await expect(row.locator('select')).toHaveValue('database');
  await row.locator('select').selectOption('skip');
  await page.getByTestId('aa-draft-insert').click();
  await expect(page.getByTestId('aa-draft')).toBeHidden({ timeout: 30_000 });
  const variants = page.getByLabel('배치안', { exact: true });
  await expect(variants.locator('option:checked')).toHaveText('초안 · VM');
  await expect(page.locator('.react-flow__node').filter({ hasText: '조회 API VM' }).first()).toBeVisible();
  await shot(page, 'draft-vm');

  // 같은 배치안을 고르면 빠진 것만 보인다
  await page.getByTestId('aa-draft-open').click();
  await page.getByTestId('aa-draft-target').selectOption({ label: '초안 · VM (빠진 것만 더하기)' });
  await expect(rows.filter({ hasText: '조회 API' })).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await page.getByTestId('aa-draft-insert').click();
  await expect(page.getByTestId('aa-draft')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('.react-flow__node').filter({ hasText: '조회 DB VM' }).first()).toBeVisible();
  await expect(variants.locator('option:checked')).toHaveText('초안 · VM');
  await shot(page, 'draft-vm-more');
});
