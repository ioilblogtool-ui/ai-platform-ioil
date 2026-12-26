// 구성도를 PNG·SVG·PPTX로 내려받는다. 저장하지 않은 편집도 그대로 들어간다.
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

async function openStudio(page: Page) {
  const name = `${TEST_PREFIX} image ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-reports').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await expect(page.getByTestId('aa-node').first()).toBeVisible();
}

async function save(page: Page, ext: string) {
  const waiting = page.waitForEvent('download');
  await page.getByTestId('aa-image-download').click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(new RegExp(`\\d{4}-\\d{2}-\\d{2}\\.${ext}$`));
  await expect(page.getByTestId('aa-image-message')).toContainText('내려받았습니다');
  return readFileSync(await file.path());
}

test('PNG·SVG·PPTX로 내려받는다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openStudio(page);
  const nodes = await page.getByTestId('aa-node').count();
  const first = (await page.getByTestId('aa-node').first().locator('span').first().innerText()).trim();
  await page.getByTestId('aa-image-open').click();
  const dialog = page.getByTestId('aa-image-dialog');
  await expect(page.getByTestId('aa-image-preview')).toBeVisible();

  // PNG: 보이는 크기와 파일의 크기가 같다
  const png = await save(page, 'png');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  const size = `${png.readUInt32BE(16).toLocaleString('en-US')} × ${png.readUInt32BE(20).toLocaleString('en-US')}px`;
  await expect(page.getByTestId('aa-image-size')).toHaveText(size);
  await page.getByTestId('aa-image-copy').click();
  await expect(page.getByTestId('aa-image-message')).toContainText('복사했습니다');
  expect(await page.evaluate(async () => (await navigator.clipboard.read())[0].types)).toContain('image/png');

  // SVG: 이름이 글자로 들어가고 아이콘도 그려진다
  await page.getByTestId('aa-image-format-svg').click();
  const svg = (await save(page, 'svg')).toString('utf8');
  expect(svg).toContain(`>${first.split(' ')[0]}`);
  expect(svg.match(/stroke-linecap="round"/g)!.length).toBeGreaterThanOrEqual(nodes);
  expect(svg).not.toContain('var(');

  // PPTX: 모든 View를 한 장씩
  await page.getByTestId('aa-image-format-pptx').click();
  await expect(dialog).toContainText('연결선이 따라옵니다');
  await page.getByTestId('aa-image-scope-all').click();
  const slides = Number((await page.getByTestId('aa-image-scope-all').innerText()).match(/\d+/)![0]);
  expect(slides).toBeGreaterThan(1);
  const pptx = (await save(page, 'pptx')).toString('latin1');
  expect(pptx.startsWith('PK')).toBe(true);
  expect(pptx).toContain('<a:srgbClr val="FFFFFF">');
  for (const [, value] of pptx.matchAll(/srgbClr val="([^"]*)"/g)) expect(value).toMatch(/^[0-9A-F]{6}$/);
  expect(new Set(pptx.match(/ppt\/slides\/slide\d+\.xml/g)).size).toBe(slides);

  // 화면의 테마는 그대로다
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await page.locator('html > div').count()).toBe(0);
});
