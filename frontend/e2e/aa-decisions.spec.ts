// 배치안 두 개를 비교해 결정으로 남기고, 채택·대체·컴포넌트 연결까지 이어진다.
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

const shot = (page: Page, name: string) => process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }) : undefined;

test('배치안을 비교해 결정으로 남기고, 대체하고, 컴포넌트에 연결한다', async ({ page }) => {
  test.setTimeout(90_000);
  const name = `${TEST_PREFIX} decisions ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  const base = `/aa/projects/${created.id}`;

  // 비교: 보던 배치안이 앞에 오고 설계에서 계산한 값이 채워진다
  await page.getByTestId('aa-view-tab-aws').click();
  await page.getByTestId('aa-plans-compare').click();
  const editor = page.getByTestId('aa-decision-editor');
  await expect(editor.getByTestId('aa-compare-option')).toHaveCount(2);
  await expect(editor.getByLabel('대안 1 이름')).toHaveValue('목표 · EKS');
  await expect(editor.getByTestId('aa-compare-fact').filter({ hasText: 'VM 대수 적지 않음' })).toHaveCount(1);
  await editor.getByTestId('aa-decision-title').fill('조회 서비스를 EKS로 옮긴다');
  await editor.getByTestId('aa-decision-context').fill('트래픽이 늘었다');
  await editor.getByLabel('이 안을 고름').first().check();
  await editor.getByLabel('목표 · EKS 전환 난이도').selectOption('high');
  await editor.getByLabel('목표 · EKS 단점').fill('운영 교육이 필요하다');
  await shot(page, 'editor');
  await editor.getByTestId('aa-decision-save').click();

  // 결정 내용이 없으면 채택할 수 없다
  const detail = page.getByTestId('aa-decision-detail');
  await expect(detail).toContainText('ADR-001');
  await expect(page.getByTestId('aa-decision-accept')).toBeDisabled();
  await page.getByTestId('aa-decision-edit').click();
  await editor.getByTestId('aa-decision-decision').fill('자동 확장이 필요해 **EKS**로 정한다');
  await editor.getByTestId('aa-decision-save').click();
  await page.getByTestId('aa-decision-accept').click();
  await expect(detail).toContainText('채택');
  await expect(page.getByTestId('aa-decision-edit')).toHaveCount(0);
  await expect(page.getByTestId('aa-compare-table')).toContainText('고른 안');
  await shot(page, 'detail');

  // 새 결정으로 대체
  await page.getByTestId('aa-decision-replace').click();
  await editor.getByTestId('aa-decision-title').fill('VM을 유지한다');
  await editor.getByTestId('aa-decision-decision').fill('비용');
  await editor.getByTestId('aa-decision-save').click();
  await page.getByTestId('aa-decision-accept').click();
  await expect(page.getByTestId('aa-decision-item').filter({ hasText: 'ADR-001' })).toContainText('대체됨');
  await page.reload();
  await expect(detail).toContainText('VM을 유지한다');

  // Studio에서 연결하면 결정과 요구사항 추적 양쪽에 보인다
  await page.goto(`${base}/architecture`);
  await page.locator('.react-flow__node').filter({ hasText: '조회 API' }).first().click();
  const links = page.getByTestId('aa-decision-links');
  await links.getByLabel('연결할 결정').selectOption({ label: 'ADR-002 · 채택 · VM을 유지한다' });
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/draft'));
  await links.getByRole('button', { name: '연결', exact: true }).click();
  await expect(links).toContainText('설계 결정 (1)');
  expect((await saved).ok()).toBe(true);
  await shot(page, 'studio');
  await links.getByRole('link', { name: 'ADR-002' }).click();
  await expect(page).toHaveURL(/decisions\?id=/);
  await expect(page.getByRole('button', { name: '조회 API', exact: true })).toBeVisible();

  // README에 넣고, 개요에 개수가 보인다
  await page.goto(base);
  await expect(page.getByTestId('aa-overview-status')).toContainText('결정 기록2');
  await page.getByTestId('aa-overview-readme').click();
  await page.getByTestId('aa-readme-section-decisions').check();
  await expect(page.getByTestId('aa-readme-preview')).toContainText('ADR-002 VM을 유지한다');

  // 휴대폰: 목록과 상세가 하나씩 보이고 본문이 화면 밖으로 넘치지 않는다
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/decisions`);
  await page.getByTestId('aa-decision-item').filter({ hasText: 'ADR-001' }).click();
  await expect(detail).toBeVisible();
  await expect(page.getByTestId('aa-decision-list')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await shot(page, 'phone');
});
