// AA Workbench 핵심 흐름: 샘플 프로젝트 생성 → Studio 캔버스 → README 내보내기의 Mermaid 미리보기.
// 만든 프로젝트는 afterAll에서 API로 지운다 (이름이 [aa-test]로 시작할 때만).
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');
test.describe.configure({ mode: 'serial' });

const created: { id: string; name: string }[] = [];

test.afterAll(async () => {
  for (const p of created) await deleteAaProject(p.id, p.name);
});

test('샘플 프로젝트를 만들면 Studio에 컴포넌트가 그려지고 README에 Mermaid가 보인다', async ({ page }) => {
  const name = `${TEST_PREFIX} e2e ${new Date().toISOString().slice(0, 19)}`;

  // 1. 새 프로젝트 (샘플: AI Platform Reports)
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-reports').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();

  // 2. Studio로 이동 → 샘플 컴포넌트 4개가 캔버스에 있다
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  const id = page.url().match(/projects\/([0-9a-f-]{36})/)![1];
  created.push({ id, name });
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  expect(await page.locator('.react-flow__node').count()).toBeGreaterThanOrEqual(4);

  // 3. 프로젝트 개요 → README.md 내보내기 → Mermaid 구성도가 SVG 이미지로 그려진다
  await page.goto(`/aa/projects/${id}`);
  await page.getByRole('button', { name: 'README.md' }).click();
  const mermaid = page.getByRole('img', { name: 'Mermaid 다이어그램' }).first();
  await expect(mermaid).toBeVisible();
  const src = await mermaid.getAttribute('src');
  expect(src).toMatch(/^data:image\/svg\+xml/);
  expect(decodeURIComponent(src!.split(',')[1])).toContain('flowchart');
});

test('목록 메뉴에서 이름을 정확히 입력해야 프로젝트가 삭제된다', async ({ page }) => {
  const { id, name } = created[0];
  await page.goto('/aa/projects');
  await page.getByTestId(`aa-project-menu-${id}`).click();
  await page.getByRole('menuitem', { name: '삭제' }).click();

  const dialog = page.getByRole('dialog', { name: '프로젝트 삭제' });
  const confirm = dialog.getByRole('button', { name: '프로젝트 삭제' });
  const input = dialog.getByLabel('삭제하려면 프로젝트 이름을 입력하세요');
  await expect(confirm).toBeDisabled();
  await input.fill(name.slice(0, -1));
  await expect(confirm).toBeDisabled();
  await input.fill(name);
  await confirm.click();

  await expect(page.getByRole('status').filter({ hasText: '프로젝트를 삭제했습니다' })).toBeVisible();
  await expect(page.getByTestId(`aa-project-menu-${id}`)).toHaveCount(0);
  // 다시 열어도 없다 (서버에서 지워졌다)
  await page.goto(`/aa/projects/${id}`);
  await expect(page.getByText('프로젝트를 찾을 수 없습니다.').first()).toBeVisible();
});
