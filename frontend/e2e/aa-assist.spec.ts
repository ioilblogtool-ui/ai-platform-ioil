// AI 내부 구성 제안: 보낼 내용을 보고, 고른 것만 넣고, 되돌리기 한 번으로 뺀다. 답은 e2e/fake-claude.mjs가 준다.
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });
const shot = process.env.E2E_SHOTS;

test('제안에서 고른 것만 넣고, 한 번에 되돌리고, 비용이 사용량에 남는다', async ({ page }) => {
  const name = `${TEST_PREFIX} assist ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const start = page.getByRole('dialog', { name: '새 프로젝트' });
  await start.getByTestId('aa-template-web-api').click();
  await start.getByPlaceholder('예: AI Platform Reports').fill(name);
  await start.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  const nodes = page.getByTestId('aa-node');
  await nodes.filter({ hasText: 'Order API' }).click();
  await page.getByTestId('aa-assist-open').click();
  const dialog = page.getByTestId('aa-assist');
  await expect(dialog.getByTestId('aa-assist-context')).toContainText('Order API');

  // 주소로 보이는 값은 확인한 뒤에만 보낸다
  await dialog.getByTestId('aa-assist-ask').fill('10.0.0.7 서버와 이어 주세요');
  await dialog.getByTestId('aa-assist-send').click();
  await expect(dialog.getByTestId('aa-assist-scan')).toContainText('IP 주소');
  if (shot) await page.screenshot({ path: `${shot}/assist-send.png` });
  await dialog.getByRole('button', { name: '확인했고, 그대로 보내기' }).click();

  const parts = dialog.getByTestId('aa-assist-component');
  await expect(parts).toHaveCount(3);
  await expect(dialog.getByTestId('aa-assist-cost')).toContainText('$');
  await expect(dialog.getByText('주문은 한 번만 처리해야 한다고 가정했습니다.')).toBeVisible();
  // 뺀 컴포넌트에 붙은 관계는 함께 빠진다
  await parts.filter({ hasText: '임시 저장' }).getByRole('checkbox').uncheck();
  await expect(dialog.getByTestId('aa-assist-relation').filter({ hasText: '임시 저장' }).getByRole('checkbox')).toBeDisabled();
  await expect(dialog.getByTestId('aa-assist-preview')).toContainText('주문 후처리');
  await expect(dialog.getByTestId('aa-assist-preview')).not.toContainText('임시 저장');
  if (shot) await page.screenshot({ path: `${shot}/assist-review.png` });
  await dialog.getByTestId('aa-assist-apply').click();
  await expect(dialog).toBeHidden();

  await expect(page.getByTestId('aa-detail-path')).toContainText('Order API 내부 구성');
  await expect(nodes).toHaveCount(3);
  await expect(page.getByTestId('aa-node-ai')).toHaveCount(2);
  await expect(page.getByTestId('aa-node-outside')).toHaveCount(1);
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
  // 넣은 것이 모두 화면 안에 들어온다. 확대 비율 때문에 0.9999993처럼 나올 수 있어 1로 비교하지 않는다
  for (const name of ['주문 접수', '주문 후처리']) await expect(nodes.filter({ hasText: name })).toBeInViewport({ ratio: 0.99 });
  if (shot) await page.screenshot({ path: `${shot}/assist-done.png` });

  await page.getByTestId('aa-import-undo').click();
  await expect(page.getByTestId('aa-detail-path')).toBeHidden();
  await expect(page.getByTestId('aa-node-ai')).toHaveCount(0);
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');

  await page.goto('/ai-usage');
  await expect(page.getByText('AA 내부 구성 제안').first()).toBeVisible({ timeout: 30_000 });
});
