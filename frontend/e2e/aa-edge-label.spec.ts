// 관계 이름은 그룹 상자에 가리지 않고, 컴포넌트는 덮지 않는다.
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

test('그룹 상자 안의 관계 이름이 가려지지 않는다', async ({ page }) => {
  const name = `${TEST_PREFIX} label ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-reports').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await expect(page.getByTestId('aa-edge-label').filter({ hasText: 'JDBC' })).toBeVisible();

  // 이름표 한가운데에서 맨 위에 있는 요소가 이름표 자신이어야 한다 (toBeVisible은 가려진 것을 모른다)
  const covered = () => page.getByTestId('aa-edge-label').evaluateAll((labels) => labels.filter((el) => {
    const r = el.getBoundingClientRect();
    return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }).map((el) => el.textContent));
  await expect.poll(covered).toEqual([]);

  // 컴포넌트는 여전히 이름·선보다 위에 있어 그대로 잡힌다
  const hidden = await page.getByTestId('aa-node').evaluateAll((nodes) => nodes.filter((el) => {
    const r = el.getBoundingClientRect();
    return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }).length);
  expect(hidden).toBe(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/label.png` });
});
