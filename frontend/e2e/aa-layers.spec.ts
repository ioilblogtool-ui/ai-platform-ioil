// Studio 레이어 띠·연결 현황: 고른 컴포넌트가 탭을 옮겨도 이어지고, 표에서 바로 이동한다.
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

test('컴포넌트를 고르면 레이어를 옮겨도 짝이 선택되고, 연결 현황에서 이동한다', async ({ page }) => {
  const name = `${TEST_PREFIX} layers ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  const strip = page.getByTestId('aa-layer-strip');
  const node = (text: string) => page.locator('.react-flow__node').filter({ hasText: text });
  const selected = page.locator('.react-flow__node.selected');
  await expect(strip).toContainText('컴포넌트를 고르면');

  // Logical에서 고르면 다섯 레이어의 위치가 보인다
  await node('조회 API').click();
  await expect(strip.getByTestId('aa-layer-kubernetes')).toContainText('query-api');
  await expect(strip.getByTestId('aa-layer-aws')).toContainText('목표 EKS');

  // 탭을 옮기면 그 레이어의 짝이 선택된다. 흐름 탭을 거쳐도 이어진다
  await page.getByTestId('aa-view-tab-deployment').click();
  await expect(selected).toHaveCount(2);
  await expect(selected.first()).toBeInViewport();
  await page.getByTestId('aa-view-tab-flows').click();
  await expect(strip.getByTestId('aa-layer-logical')).toContainText('조회 API');
  await strip.getByTestId('aa-layer-kubernetes').getByRole('button').click();
  await expect(selected).toHaveCount(1);
  await expect(selected).toContainText('query-api');
  await expect(selected).toBeInViewport();

  // 빈 곳을 누르면 풀린다
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await expect(strip).toContainText('컴포넌트를 고르면');

  // 연결 현황표 → DB의 RDS로 이동
  await page.getByTestId('aa-coverage-open').click();
  const table = page.getByTestId('aa-coverage-dialog');
  await expect(table).toContainText('3/4');
  await table.getByRole('row', { name: /조회 DB/ }).getByRole('button', { name: /RDS/ }).click();
  await expect(table).toBeHidden();
  await expect(selected).toContainText('공유 조회 RDS');

  // 보기만 했으므로 저장할 변경이 없다
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
});

test('기타 AWS 서비스를 실행 위치로 연결하면 연결 현황에 나타나고 저장된다', async ({ page }) => {
  test.setTimeout(120_000);   // 처음 여는 화면의 컴파일 시간까지
  const name = `${TEST_PREFIX} aws service ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  await page.getByTestId('aa-view-tab-aws').click();
  await page.getByTestId('aa-palette-aws.service').click();
  const target = page.getByTestId('aa-realizes').getByLabel('조회 DB 구현');
  await target.check();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');

  await page.reload();
  await page.getByTestId('aa-coverage-open').click();
  await expect(page.getByTestId('aa-coverage-dialog').getByRole('row', { name: /조회 DB/ })).toContainText('기타 AWS 서비스');
});

test('MSK의 브로커 수와 파일 연계의 주기를 적으면 그림에 나오고 저장된다', async ({ page }) => {
  test.setTimeout(120_000);
  const name = `${TEST_PREFIX} aws types ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  // 관계: 프로토콜 '파일'과 주기
  await expect(page.locator('.react-flow__edge').first()).toBeAttached();
  await page.evaluate(() => {
    const store = (window as unknown as { __aaStudio: { getState: () => { model: { views: { id: string; edges: { id: string }[] }[] }; viewId: string }; setState: (s: object) => void } }).__aaStudio;
    const { model, viewId } = store.getState();
    store.setState({ selectedNodeIds: [], selectedEdgeIds: [model.views.find((v) => v.id === viewId)!.edges[0].id] });
  });
  await page.getByLabel('프로토콜', { exact: true }).selectOption('파일');
  await page.getByLabel('주기', { exact: true }).fill('매일 02:00');
  await page.getByLabel('주기', { exact: true }).press('Tab');
  await expect(page.getByTestId('aa-edge-label').filter({ hasText: '매일 02:00' })).toContainText('파일');

  await page.getByTestId('aa-view-tab-aws').click();
  await page.getByTestId('aa-palette-aws.msk').click();
  await page.getByLabel('브로커 수 (모두 합쳐)').fill('3');
  await page.getByLabel('브로커 수 (모두 합쳐)').press('Tab');
  const msk = page.locator('.react-flow__node').filter({ hasText: '브로커 3개' });
  await expect(msk).toHaveCount(1);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');

  await page.reload();
  await expect(page.getByTestId('aa-edge-label').filter({ hasText: '매일 02:00' })).toHaveCount(1);
  await page.getByTestId('aa-view-tab-aws').click();
  await expect(msk).toHaveCount(1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});
