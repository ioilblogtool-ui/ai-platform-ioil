// 설계 점검: 항목을 눌러 그 자리로 가서 고치면 목록에서 사라진다.
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

test('점검 항목에서 관계로 가 고치면 사라지고, 확인함은 다시 열어도 남는다', async ({ page }) => {
  test.setTimeout(120_000);   // 처음 여는 화면의 컴파일 시간까지
  const name = `${TEST_PREFIX} check ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-reports').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await expect(page.getByTestId('aa-node').first()).toBeVisible();

  await page.getByTestId('aa-check-open').click();
  const items = page.getByTestId('aa-check-item');
  const timeout = items.filter({ hasText: 'Web App → Reports API' });
  await expect(timeout).toContainText('3초만 기다리는데');
  await expect(items.filter({ hasText: '1대로 적혀 있습니다' })).toContainText('Reports API');
  await expect(page.getByText('요구사항을 불러오는 중…')).toHaveCount(0);
  // 긴 설명도 칸 안에서 줄을 바꾼다
  expect(await page.getByTestId('aa-check-panel').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/check.png` });

  // 점검만으로는 저장할 것이 생기지 않는다
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');

  // 배치안의 노드로 이동
  await items.filter({ hasText: '1대로 적혀 있습니다' }).getByRole('button').first().click();
  await expect(page.locator('.react-flow__node.selected')).toContainText('backend (node)');

  // 관계로 이동해 고치면 사라진다
  await timeout.getByRole('button').first().click();
  const field = page.getByLabel('Timeout (ms)');
  await expect(field).toHaveValue('3000');
  if (process.env.SHOT_DIR) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT_DIR}/check-edge.png` }); }
  await field.fill('9000');
  await field.blur();
  await expect(timeout).toHaveCount(0);

  // 확인함은 새로 열어도 남고, 되돌릴 수 있다
  const auth = items.filter({ hasText: 'Web App → Auth' });
  await auth.getByRole('button', { name: /확인함으로 표시/ }).click();
  await expect(page.getByTestId('aa-check-done')).toContainText('확인함 1');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
  await page.reload();
  await page.getByTestId('aa-check-open').click();
  await page.getByTestId('aa-check-done').getByText('확인함 1').click();
  await page.getByRole('button', { name: 'Web App → Auth 다시 보기' }).click();
  await expect(page.getByTestId('aa-check-done')).toHaveCount(0);
  await expect(timeout).toHaveCount(0);
});
