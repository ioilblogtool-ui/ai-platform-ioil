// Studio 장애 영향: 노드가 멈추면 영향받는 곳을 캔버스와 목록에 보여 주고, 모델은 바꾸지 않는다.
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

test('VM 하나가 멈추면 어디까지 영향이 가는지 보이고, 탭을 옮겨도 이어진다', async ({ page }) => {
  const name = `${TEST_PREFIX} impact ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  const node = (text: string) => page.locator('.react-flow__node').filter({ hasText: text });
  const panel = page.getByTestId('aa-impact-panel');
  const chips = page.getByTestId('aa-node-impact');

  // Logical: DB가 멈추면 부르는 쪽 셋이 영향 가능 (실패 시 동작이 비어 있다)
  await node('조회 DB').click();
  await page.getByTestId('aa-impact-open').click();
  await expect(panel).toContainText('실제 장애 시험이 아닙니다');
  await expect(panel.getByTestId('aa-impact-item')).toHaveCount(3);
  await expect(node('조회 DB').getByTestId('aa-node-impact')).toHaveText('멈춤');
  await expect(node('조회 API').getByTestId('aa-node-impact')).toHaveText('영향 가능');

  // 배치안: 두 대 중 하나만 멈추면 일부 영향
  await page.getByTestId('aa-view-tab-deployment').click();
  await node('VM 1').first().click({ position: { x: 20, y: 12 } });
  await page.getByTestId('aa-impact-open').click();
  await expect(panel).toContainText('1곳이 남아');
  await expect(chips.filter({ hasText: '멈춤' })).toHaveCount(2);

  // 목록에서 Logical로 옮겨도 표시가 남는다
  await panel.getByTestId('aa-impact-item').filter({ hasText: /^조회 API/ }).click();
  await expect(node('조회 API').getByTestId('aa-node-impact')).toHaveText('일부 영향');
  await expect(node('정산 배치').getByTestId('aa-node')).toHaveAttribute('data-dimmed', 'true');

  await page.getByTestId('aa-impact-close').click();
  await expect(chips).toHaveCount(0);
  await expect(page.getByTestId('aa-palette-search')).toBeVisible();

  // 점검과 같은 자리를 쓴다. 점검을 누르면 장애 영향이 닫히고 점검이 열린다
  await node('조회 API').click();
  await page.getByTestId('aa-impact-open').click();
  await page.getByTestId('aa-check-open').click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('aa-check-panel')).toBeVisible();
});
