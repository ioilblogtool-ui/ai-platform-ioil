// 패턴 넣기: 고른 NFR과 점검 항목이 함께 들어가고, 되돌리기 한 번으로 빠지고, 저장된 뒤에도 남는다.
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

async function openStudio(page: Page, template: string) {
  const name = `${TEST_PREFIX} pattern ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId(`aa-template-${template}`).click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });   // 처음 여는 화면의 컴파일 시간까지
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
}

test('RAG 패턴을 넣으면 노드·점검 메모·고른 NFR이 함께 들어온다', async ({ page }) => {
  await openStudio(page, 'web-api');
  const nodes = page.getByTestId('aa-node');
  await expect(nodes.first()).toBeVisible();
  const before = await nodes.count();

  await page.getByTestId('aa-pattern-open').click();
  const dialog = page.getByTestId('aa-pattern-dialog');
  await dialog.getByTestId('aa-pattern-rag').click();
  await expect(dialog.getByTestId('aa-pattern-preview')).toBeVisible();
  await dialog.getByTestId('aa-pattern-nfr-acl').check();
  await dialog.getByTestId('aa-pattern-insert').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('aa-import-toast')).toContainText('RAG 패턴을 넣었습니다');
  await expect(nodes).toHaveCount(before + 8);
  // 새로 넣은 부분에 화면을 맞춘다: 있던 그림은 화면 왼쪽 밖으로 나간다
  await expect(nodes.filter({ hasText: 'Order API' })).not.toBeInViewport();
  await expect(nodes.filter({ hasText: '문서 검색' })).toBeInViewport();
  await expect(page.getByTestId('aa-note').filter({ hasText: /RAG 패턴 v\d+/ })).toHaveCount(1);

  // 되돌리면 그림만 빠지고, 다시 넣으면 등록한 NFR을 또 만들지 않고 이어 쓴다
  await page.getByTestId('aa-import-undo').click();
  await expect(nodes).toHaveCount(before);
  await page.getByTestId('aa-pattern-open').click();
  await dialog.getByTestId('aa-pattern-rag').click();
  await expect(dialog.getByText(/이미 있는 NFR-\d+에 연결합니다/)).toHaveCount(1);
  await dialog.getByTestId('aa-pattern-nfr-acl').check();
  await dialog.getByTestId('aa-pattern-insert').click();
  await expect(nodes).toHaveCount(before + 8);
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');

  await page.reload();
  await expect(nodes).toHaveCount(before + 8);
  await nodes.filter({ hasText: '문서 검색' }).click();
  await expect(page.getByTestId('aa-requirement-links')).toContainText('문서 권한 적용');
  // 기술 칸은 추천을 보여 주되 다른 값도 받는다
  const tech = page.getByLabel('기술', { exact: true });
  await expect(page.locator(`datalist[id="${await tech.getAttribute('list')}"] option`)).toHaveCount(4);
  await tech.fill('사내 검색기');
  await tech.blur();
  await expect(nodes.filter({ hasText: '사내 검색기' })).toHaveCount(1);
});

test('LLM Gateway 안에 내부용 패턴을 넣고 되돌린다', async ({ page }) => {
  await openStudio(page, 'empty');
  const nodes = page.getByTestId('aa-node');
  const dialog = page.getByTestId('aa-pattern-dialog');
  await page.getByTestId('aa-pattern-open').click();
  await dialog.getByTestId('aa-pattern-llm-gateway-inner').click();
  await expect(dialog.getByTestId('aa-pattern-insert')).toBeDisabled();   // 넣을 컴포넌트가 아직 없다
  await dialog.getByTestId('aa-pattern-llm-gateway').click();
  await dialog.getByTestId('aa-pattern-insert').click();
  await expect(dialog).toBeHidden();
  await expect(nodes.filter({ hasText: 'LLM Gateway' })).toHaveCount(1);
  const outer = await nodes.count();

  await page.getByTestId('aa-pattern-open').click();
  await dialog.getByTestId('aa-pattern-llm-gateway-inner').click();
  await expect(dialog.getByTestId('aa-pattern-owner').locator('option:checked')).toHaveText('LLM Gateway 내부 구성');
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/inner-pattern.png` });
  await dialog.getByTestId('aa-pattern-insert').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('aa-detail-path')).toContainText('LLM Gateway 내부 구성');
  await expect(nodes).toHaveCount(9);
  await expect(page.getByTestId('aa-node-outside').first()).toBeVisible();   // 바깥의 모델에 이어 붙는다
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/inner-pattern-done.png` });

  await page.getByTestId('aa-import-undo').click();
  await expect(page.getByTestId('aa-detail-path')).toBeHidden();
  await expect(nodes).toHaveCount(outer);
  await expect(page.getByTestId('aa-node-detail')).toHaveCount(0);
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨');
});

test('EKS 패턴은 AWS·K8s·Deployment View를 새로 만든다', async ({ page }) => {
  await openStudio(page, 'empty');
  await page.getByTestId('aa-pattern-open').click();
  const dialog = page.getByTestId('aa-pattern-dialog');
  await dialog.getByTestId('aa-pattern-eks-multi-az').click();
  await dialog.getByTestId('aa-pattern-insert').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-testid="aa-container"][data-type="aws.az"]')).toHaveCount(4);
  await page.getByTestId('aa-view-tab-kubernetes').click();
  await expect(page.getByTestId('aa-node').filter({ hasText: 'app-hpa' })).toHaveCount(1);
  await page.getByTestId('aa-view-tab-deployment').click();
  await expect(page.getByTestId('aa-node').filter({ hasText: 'Argo CD' })).toHaveCount(1);
});
