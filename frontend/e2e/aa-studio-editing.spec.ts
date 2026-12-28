// Studio 편집 편의: Ctrl+K 찾기, 여러 개 한꺼번에 고치기, 발표 모드
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });
const shot = (page: Page, name: string) => process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }) : undefined;

async function openStudio(page: Page, template: string) {
  const name = `${TEST_PREFIX} editing ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId(`aa-template-${template}`).click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await expect(page.getByTestId('aa-node').first()).toBeVisible();
}

test('찾아서 옮겨 가고, 한꺼번에 고치고, 발표한다', async ({ page }) => {
  test.setTimeout(150_000);
  await openStudio(page, 'sample-migration');
  const nodes = page.locator('.react-flow__node');
  await expect(nodes.filter({ hasText: '조회 API' }).first()).toBeVisible();

  // 찾기: 다른 화면의 노드로 옮겨 가 고른다
  await page.keyboard.press('Control+k');
  const input = page.getByTestId('aa-quick-input');
  await expect(input).toBeFocused();
  await input.fill('기존 lb');
  await expect(page.getByTestId('aa-quick-item').first()).toContainText('기존 LB');
  await shot(page, 'quick-find');
  await input.press('Enter');
  await expect(page.getByTestId('aa-quick-find')).toHaveCount(0);
  await expect(page.getByTestId('aa-view-tab-deployment')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.react-flow__node.selected')).toContainText('기존 LB');
  // 기능도 찾는다. Esc는 창만 닫는다
  await page.keyboard.press('Control+k');
  await input.fill('logical');
  await input.press('Escape');
  await expect(page.getByTestId('aa-quick-find')).toHaveCount(0);
  await expect(page.locator('.react-flow__node.selected')).toHaveCount(1);

  // 한꺼번에 고치기
  await page.getByTestId('aa-view-tab-logical').click();
  await page.keyboard.press('Escape');
  await nodes.filter({ hasText: '조회 API' }).first().click();
  await nodes.filter({ hasText: '정산 배치' }).first().click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('aa-inspector-multi')).toContainText('2개 선택됨');
  await page.getByTestId('aa-bulk-technology').fill('Kotlin');
  await page.waitForTimeout(300);
  await shot(page, 'bulk-edit');
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/draft') && r.ok());
  await page.getByTestId('aa-bulk-apply').click();
  await expect(page.getByTestId('aa-bulk-message')).toContainText('2개를 바꿨습니다');
  await expect(nodes.filter({ hasText: 'Kotlin' })).toHaveCount(2);
  await saved;
  await page.getByTestId('aa-undo').click();   // 한 번에 돌아온다
  await expect(nodes.filter({ hasText: 'Kotlin' })).toHaveCount(0);

  // 발표
  await page.getByTestId('aa-present-open').click();
  const present = page.getByTestId('aa-present');
  await expect(present.getByTestId('aa-present-title')).toHaveText('Logical');
  await expect(present).toHaveAttribute('data-theme', 'light');
  await expect(present.locator('.react-flow__node').filter({ hasText: '조회 API' })).toBeVisible();
  await page.waitForTimeout(500);   // 전체 화면으로 커진 뒤 다시 맞추는 동안
  await shot(page, 'present-light');
  await present.locator('.react-flow__node').filter({ hasText: '정산 배치' }).click();
  await expect(present.locator('[data-testid="aa-node"][data-dimmed]').first()).toBeVisible();
  await shot(page, 'present-focus');
  const count = Number((await present.getByTestId('aa-present-count').innerText()).split('/')[1]);
  expect(count).toBeGreaterThan(2);
  await page.keyboard.press('ArrowRight');
  await expect(present.getByTestId('aa-present-count')).toHaveText(`2 / ${count}`);
  await page.waitForTimeout(400);
  await shot(page, 'present-deployment');
  await page.keyboard.press('Delete');   // 발표 중에는 편집 키가 듣지 않는다
  await present.getByTestId('aa-present-theme').click();
  await expect(present).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('End');
  await expect(present.getByTestId('aa-present-next')).toBeDisabled();
  await page.waitForTimeout(1500);
  await shot(page, 'present-last');
  await present.getByTestId('aa-present-close').click();
  await expect(present).toHaveCount(0);
  await expect(page.getByTestId('aa-delete-dialog')).toHaveCount(0);
  await expect(page.getByTestId('aa-view-tab-logical')).toHaveAttribute('aria-current', 'page');
});

test('연결을 한꺼번에 고치고, API Flow에서 발표를 시작한다', async ({ page }) => {
  test.setTimeout(150_000);
  await openStudio(page, 'sample-reports');
  // 호출 연결을 모두 고른다
  await page.evaluate(() => {
    const store = (window as unknown as { __aaStudio: { getState: () => { model: { views: { id: string; edges: { id: string }[] }[] }; viewId: string }; setState: (s: object) => void } }).__aaStudio;
    const { model, viewId } = store.getState();
    store.setState({ selectedNodeIds: [], selectedEdgeIds: model.views.find((v) => v.id === viewId)!.edges.map((e) => e.id) });
  });
  const timeout = page.getByTestId('aa-bulk-relation-timeoutMs');
  await timeout.fill('0');
  await expect(page.getByTestId('aa-bulk-apply')).toBeDisabled();
  await timeout.fill('2500');
  await page.getByTestId('aa-bulk-relation-onFailure').selectOption('fallback');
  await page.getByTestId('aa-bulk-apply').click();
  await expect(page.getByTestId('aa-bulk-message')).toContainText('바꿨습니다');
  await expect(timeout).toHaveAttribute('placeholder', '2500');
  await shot(page, 'bulk-relations');

  await page.getByTestId('aa-view-tab-flows').click();
  await page.getByTestId('aa-present-open').click();
  const present = page.getByTestId('aa-present');
  await expect(present.getByTestId('aa-present-flow').getByTestId('aa-flow-preview')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(300);
  await shot(page, 'present-flow');
  await page.keyboard.press('Home');
  await expect(present.getByTestId('aa-present-title')).toHaveText('Logical');
  await page.waitForTimeout(500);
  await shot(page, 'present-reports');
  await page.keyboard.press('Escape');
  // 헤드리스에서는 전체 화면이 열리거나 막힐 수 있다. 어느 쪽이든 Esc로 끝나야 한다
  await expect(present).toHaveCount(0);
});
