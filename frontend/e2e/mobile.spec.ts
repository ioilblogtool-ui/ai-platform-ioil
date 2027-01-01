// 휴대폰 크기의 공통 틀: 메뉴는 서랍으로 열리고, 본문은 화면 폭을 다 쓰며, 머리말의 버튼이 화면 밖으로 나가지 않는다.
import { test, expect } from '@playwright/test';
import { deleteAaProject } from './api';
import { TEST_PREFIX, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');
test.use({ viewport: { width: 390, height: 844 } });
// 고른 모듈이 없으면 나만의 AI는 설정 화면으로 옮긴다. 새 DB에서도 같은 화면을 보게 고정한다
test.beforeEach(({ page }) => page.route('**/api/my-ai/modules', (route) => route.fulfill({
  json: { data: ['assets', 'budget', 'recruit'].map((module_key) => ({ module_key, is_active: true })) },
})));

test('메뉴를 서랍으로 열고 닫고, 고르면 옮겨 가며 닫힌다', async ({ page }) => {
  await page.goto('/dashboard');
  const open = page.getByRole('button', { name: '메뉴 열기' });
  const menu = page.getByRole('navigation', { name: 'Content Ops 메뉴' });
  await expect(open).toBeVisible();
  await expect(menu).toBeHidden();

  // 열면 초점이 서랍 안에 있고, 안에서만 돈다
  await open.click();
  await expect(menu).toBeVisible();
  const close = page.getByRole('button', { name: '메뉴 닫기' });
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(open).toBeFocused();

  // 바깥을 누르면 닫힌다
  await open.click();
  await page.mouse.click(370, 500);
  await expect(menu).toBeHidden();

  await open.click();
  await menu.getByRole('link', { name: '작업' }).click();
  await expect(page).toHaveURL(/\/jobs/);
  await expect(menu).toBeHidden();
});

test('데스크톱에서 접은 메뉴도 서랍에서는 이름이 보이고, 넓히면 원래 메뉴로 돌아온다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: '메뉴 접기' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '메뉴 열기' }).click();
  const menu = page.getByRole('navigation', { name: 'Content Ops 메뉴' });
  await expect(menu.getByText('콘텐츠', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(menu).toBeVisible();
  await expect(page.getByRole('button', { name: '메뉴 열기' })).toBeHidden();
  await expect(page.getByRole('button', { name: '메뉴 닫기' })).toBeHidden();
});

const SCREENS = {
  'Content Ops': ['/dashboard', '/contents', '/jobs', '/ai-usage', '/documents', '/deployments', '/templates'],
  'AA·Casebook': ['/aa/projects', '/casebook/cases', '/casebook/settings', '/casebook/versions'],
  '나만의 AI': ['/my-ai', '/my-ai/assets', '/my-ai/budget', '/my-ai/realestate', '/my-ai/recruit', '/my-ai/content', '/my-ai/content/brands', '/my-ai/setup'],
};
for (const [service, paths] of Object.entries(SCREENS)) test(`${service}: 본문이 화면 폭을 다 쓰고 머리말 버튼이 화면 안에 있다`, async ({ page }) => {
  for (const path of paths) {
    await page.goto(path);
    const main = page.locator('main').first();
    await expect(main).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).pathname).toBe(path);
    expect((await main.boundingBox())!.width, path).toBe(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} 가로 넘침`).toBe(390);
    for (const button of await page.locator('.ui-page-header button').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width, `${path} 버튼`).toBeLessThanOrEqual(390);
    }
  }
});

test('채용은 목록과 상세가 하나씩 보이고, 뒤로 가면 보던 자리로 돌아온다', async ({ page }) => {
  const jobs = Array.from({ length: 20 }, (_, i) => ({
    id: `job-${i}`, source_key: 'x', company: '예시회사', title: `예시 공고 ${i}`, url: 'https://example.com', location: '', category: '', employment: '', deadline: null,
    career: 'unknown', min_years: null, max_years: null, first_seen_at: '2026-12-01T00:00:00Z', last_seen_at: '2026-12-01T00:00:00Z', closed_at: null, changes: [], judgement: null, mark: null,
  }));
  await page.route('**/api/my-ai/recruit', (route) => route.fulfill({ json: { data: { jobs, sources: [], links: [], hasCriteria: false, enabled: false, running: false } } }));
  await page.goto('/my-ai/recruit?f=');
  const row = page.getByRole('button', { name: '예시 공고 15' });
  const title = page.getByRole('heading', { name: '예시 공고 15' });
  await row.scrollIntoViewIfNeeded();
  await expect(title).toBeHidden();
  const top = await page.evaluate(() => window.scrollY);
  expect(top).toBeGreaterThan(0);

  await row.click();
  await expect(title).toBeVisible();
  await expect(row).toBeHidden();
  await page.goBack();
  await expect(row).toBeVisible();
  await expect(title).toBeHidden();
  expect(await page.evaluate(() => window.scrollY)).toBe(top);

  await row.click();
  await page.getByRole('button', { name: '목록' }).click();
  await expect(row).toBeVisible();
});

test('채팅은 대화 목록을 서랍으로 열고, 대화를 고르면 닫힌다', async ({ page }) => {
  await page.route('**/api/conversations/projects/list', (route) => route.fulfill({ json: [{ id: 'p1', name: '예시 프로젝트' }] }));
  await page.route('**/api/tasks**', (route) => route.fulfill({ json: [{ id: 't1', title: '예시 할 일', status: 'todo', priority: 1 }] }));
  await page.route('**/api/conversations', (route) => route.fulfill({ json: [{ id: 'c1', title: '예시 대화', agent_type: 'general', created_at: '2026-12-01T00:00:00Z' }] }));
  await page.route('**/api/conversations/c1/messages', (route) => route.fulfill({ json: [{ id: 'm1', role: 'user', content: '예시 질문입니다' }] }));
  await page.goto('/chat');
  const item = page.getByRole('button', { name: '예시 대화', exact: true });
  await expect(page.getByLabel('메시지', { exact: true })).toBeVisible();
  await expect(item).toBeHidden();
  await page.getByRole('button', { name: '메뉴 열기' }).click();
  await item.click();
  await expect(item).toBeHidden();
  await expect(page.getByText('예시 질문입니다')).toBeVisible();
  expect((await page.getByLabel('메시지', { exact: true }).boundingBox())!.width).toBeGreaterThan(250);

  // 보드는 세 칸이 아래로 이어진다
  await page.getByRole('button', { name: '메뉴 열기' }).click();
  await page.getByRole('button', { name: '보드', exact: true }).click();
  await page.getByRole('button', { name: '예시 프로젝트' }).click();
  await expect(page.getByRole('button', { name: '메뉴 닫기' })).toBeHidden();
  await expect(page.getByText('예시 할 일')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect((await page.getByText('완료', { exact: true }).boundingBox())!.x).toBeLessThan(200);
});

test('프롬프트는 고르면 상세만 보이고, 뒤로 가면 목록이 나온다', async ({ page }) => {
  const prompt = { id: 'p1', title: '예시 프롬프트', content: '본문 예시', target_model: 'claude', usage_type: 'plan', category: '' };
  await page.route(/\/api\/prompts(\?|$)/, (route) => route.fulfill({ json: [prompt] }));
  await page.goto('/prompt-library');
  const search = page.getByPlaceholder('검색...');
  await expect(search).toBeVisible();
  await page.getByRole('button', { name: /예시 프롬프트/ }).click();
  await expect(search).toBeHidden();
  await expect(page.getByRole('button', { name: '복사' })).toBeVisible();
  await page.goBack();
  await expect(search).toBeVisible();

  // 상세에서 수정을 누르면 목록 쪽의 입력 폼이 열린다
  await page.getByRole('button', { name: /예시 프롬프트/ }).click();
  await page.getByRole('button', { name: '수정' }).click();
  await expect(page.locator('input[value="예시 프롬프트"]')).toBeVisible();
  await expect(page).toHaveURL(/prompt-library/);
});

test.describe('Studio 보기 전용', () => {
  let created: { id: string; name: string } | null = null;
  test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

  test('휴대폰에서는 보기만 하고 아무것도 저장하지 않으며, 넓히면 편집으로 바뀐다', async ({ page }) => {
    const name = `${TEST_PREFIX} viewer ${new Date().toISOString().slice(0, 19)}`;
    await page.goto('/aa/projects');
    await page.getByRole('button', { name: '새 프로젝트' }).first().click();
    const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
    await dialog.getByTestId('aa-template-sample-migration').click();
    await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
    await dialog.getByRole('button', { name: '만들기' }).click();
    await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
    created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

    const writes: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/') && !['GET', 'OPTIONS'].includes(r.method())) writes.push(`${r.method()} ${r.url()}`); });
    const nodes = page.locator('.react-flow__node');
    const sheet = page.getByTestId('aa-viewer-sheet');
    await expect(nodes.first()).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    // 목록에서 고르면 그림으로 돌아와 정보가 열리고, 실행 위치로 옮겨 갈 수 있다
    await page.getByRole('button', { name: '목록', exact: true }).click();
    await page.getByRole('button', { name: /조회 API/ }).click();
    await expect(sheet.getByRole('heading', { name: '조회 API' })).toBeVisible();
    await expect(page.locator('.react-flow__node.selected')).toBeInViewport();
    await sheet.getByRole('button', { name: /query-api/ }).click();
    await expect(page.getByLabel('볼 화면')).not.toHaveValue('view_logical');
    await expect(sheet.getByRole('heading', { name: 'query-api' })).toBeVisible();

    // 두 번 눌러도 편집이 열리지 않고, 끌어도 옮겨지지 않는다
    await page.getByLabel('볼 화면').selectOption('view_logical');
    const node = nodes.filter({ hasText: '조회 API' });
    const place = () => node.evaluate((el) => (el as HTMLElement).style.transform);
    await expect(node).toBeAttached();
    const before = await place();
    for (const box of await page.locator('[data-testid="aa-group"] span, [data-testid="aa-note"]').all()) await box.dispatchEvent('dblclick');
    await expect(page.locator('.react-flow input, .react-flow textarea')).toHaveCount(0);
    await page.getByRole('button', { name: '전체 보기' }).click();
    await node.hover();
    await page.mouse.down();
    await page.mouse.move(200, 500, { steps: 5 });
    await page.mouse.up();
    expect(await place()).toBe(before);

    expect(writes).toEqual([]);

    // 넓히면 편집 Studio, 다시 좁혀도 편집하던 화면이 닫히지 않는다
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨', { timeout: 30_000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('aa-save-state')).toBeVisible();
    await expect(page.getByTestId('aa-viewer')).toHaveCount(0);
  });
});
