// 자동 정렬과 표현 수준: 정렬은 되돌리기 한 번으로 돌아가고, 표현 수준은 Draft를 바꾸지 않는다.
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

const places = (page: Page) => page.locator('.react-flow__node').evaluateAll((els) => els.map((el) => `${el.getAttribute('data-id')} ${(el as HTMLElement).style.transform}`).sort());

test('AWS 구성도를 정렬하고 한 번에 되돌린다. 표현 수준은 저장 상태를 바꾸지 않는다', async ({ page }) => {
  const name = `${TEST_PREFIX} layout ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await page.getByTestId('aa-view-tab-aws').click();
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');

  // 표현 수준: 화면만 바뀌고 되돌리기·저장 상태는 그대로
  await page.getByTestId('aa-level-overview').click();
  await expect(page.getByTestId('aa-edge-label').filter({ hasText: /HTTPS|JDBC/ })).toHaveCount(0);
  await page.getByTestId('aa-level-technical').click();
  await expect(page.getByTestId('aa-node-spec').first()).toBeVisible();
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
  await expect(page.getByTestId('aa-undo')).toBeDisabled();

  const before = await places(page);
  await page.getByTestId('aa-align-direction').selectOption('DOWN');
  await page.getByTestId('aa-align-all').click();
  await expect(page.getByTestId('aa-align-message')).toContainText('정렬했습니다');
  expect(await places(page)).not.toEqual(before);
  await page.getByTestId('aa-undo').click();
  await expect.poll(() => places(page)).toEqual(before);
  await expect(page.getByTestId('aa-undo')).toBeDisabled();

  // 정렬 결과가 저장되고, 표현 수준은 새로고침 뒤에도 남는다
  await page.getByTestId('aa-align-all').click();
  await expect(page.getByTestId('aa-align-message')).toContainText('정렬했습니다');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
  const after = await places(page);
  await page.reload();
  await page.getByTestId('aa-view-tab-aws').click();
  await expect.poll(() => places(page)).toEqual(after);
  await expect(page.getByTestId('aa-level-technical')).toHaveAttribute('aria-pressed', 'true');
});

test('정렬하는 동안 편집하면 편집을 지키고 정렬 결과를 버린다', async ({ page }) => {
  const name = `${TEST_PREFIX} stale ${new Date().toISOString().slice(0, 19)}`;
  // Worker로 보내는 계산 요청을 붙잡아 "정렬 중" 상태를 만든다
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    const held: (() => void)[] = [];
    Object.assign(window, { heldLayouts: held });
    Worker.prototype.postMessage = function (this: Worker, message: unknown) { held.push(() => send.call(this, message)); };
  });
  const held = () => page.evaluate(() => (window as unknown as { heldLayouts: unknown[] }).heldLayouts.length);
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await page.getByTestId('aa-view-tab-aws').click();
  await page.getByTestId('aa-align-all').click();
  await expect.poll(held).toBeGreaterThan(0);
  await expect(page.getByTestId('aa-align-all')).toHaveText(/정렬 중/);
  await page.getByTestId('aa-palette-aws.s3').click();
  const edited = await places(page);
  await page.evaluate(() => {
    const w = window as unknown as { heldLayouts: { push: (f: () => void) => void; splice: (n: number) => (() => void)[] } };
    const waiting = w.heldLayouts.splice(0);
    w.heldLayouts.push = (run) => run();   // 이후 요청은 바로 보낸다
    waiting.forEach((run) => run());
  });
  await expect(page.getByTestId('aa-align-message')).toContainText('설계가 바뀌어');
  expect(await places(page)).toEqual(edited);
});
