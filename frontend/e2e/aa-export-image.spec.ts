// 구성도를 PNG·SVG·PPTX로 내려받는다. 저장하지 않은 편집도 그대로 들어간다.
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

async function openStudio(page: Page, template = 'sample-reports') {
  const name = `${TEST_PREFIX} image ${new Date().toISOString().slice(0, 19)}`;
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
  const views = Number((await page.getByTestId('aa-image-scope-all').innerText()).match(/\d+/)![0]);
  expect(views).toBeGreaterThan(1);
  // 표지와 목록을 빼고 나누지 않으면 View 수와 같다
  await page.getByTestId('aa-image-cover').uncheck();
  await page.getByTestId('aa-image-split').uncheck();
  await expect(page.getByTestId('aa-image-page')).toHaveText(`1 / ${views}`);
  await page.getByTestId('aa-image-cover').check();
  await page.getByTestId('aa-image-split').check();
  const slides = Number((await page.getByTestId('aa-image-page').innerText()).split('/')[1]);
  expect(slides).toBeGreaterThanOrEqual(views + 2);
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

const shots = process.env.E2E_SHOTS;
const shot = (page: Page, name: string) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : undefined);

test('용도별로 선을 켜고 끄고, 범례·표지·목록이 있는 PPTX를 만든다', async ({ page }) => {
  await openStudio(page, 'sample-migration');
  // Studio: 용도별 개수의 합이 보이는 선의 수와 같고, 끄면 그만큼 사라진다
  const edges = page.locator('.react-flow__edge');
  const filter = page.getByTestId('aa-purpose-filter');
  await expect(filter).toBeVisible();
  const before = await edges.count();
  const dataBox = page.getByTestId('aa-purpose-data');
  const count = Number((await filter.locator('label').filter({ has: dataBox }).innerText()).match(/\d+/)![0]);
  expect(count).toBeGreaterThan(0);
  await dataBox.uncheck();
  await expect(edges).toHaveCount(before - count);
  await expect(page.getByTestId('aa-hidden-lines')).toHaveText(`연결선 ${count}개를 숨겼습니다`);
  await shot(page, 'purpose-off');

  // 내보내기 창은 화면에서 끈 상태로 시작하고, 여기서 다시 켤 수 있다
  await page.getByTestId('aa-image-open').click();
  await page.getByTestId('aa-image-format-pptx').click();
  await expect(page.getByTestId('aa-image-purpose-data')).not.toBeChecked();
  expect((await save(page, 'pptx')).toString('utf8')).toContain('숨긴 연결선: 데이터');
  await page.getByTestId('aa-image-purpose-data').check();
  await page.getByTestId('aa-image-scope-all').click();

  const pager = page.getByTestId('aa-image-page');
  await expect(pager).toHaveText(/^1 \/ \d+$/);
  const total = Number((await pager.innerText()).split('/')[1]);
  for (let i = 1; i <= total; i++) {
    await shot(page, `slide-${i}`);
    if (i < total) await page.getByRole('button', { name: '다음 장' }).click();
  }
  await expect(page.getByRole('button', { name: '다음 장' })).toBeDisabled();
  const file = await save(page, 'pptx');
  if (shots) writeFileSync(`${shots}/all.pptx`, file);
  const text = file.toString('utf8');
  expect(new Set(text.match(/ppt\/slides\/slide\d+\.xml/g)).size).toBe(total);
  for (const word of ['시스템 구성도', '목록', '범례', '동기 호출']) expect(text).toContain(word);
  expect(text).not.toContain('숨긴 연결선');

  // 그림에도 범례를 넣을 수 있다
  await page.getByTestId('aa-image-format-svg').click();
  await expect(page.getByTestId('aa-image-legend')).toBeChecked({ checked: false });
  await page.getByTestId('aa-image-legend').check();
  expect((await save(page, 'svg')).toString('utf8')).toContain('>범례<');
  await shot(page, 'svg-legend');
});

test('관계에 용도를 적으면 자동으로 정한 값 대신 쓴다', async ({ page }) => {
  await openStudio(page);
  const count = async (key: string) => Number((await page.getByTestId('aa-purpose-filter').locator('label').filter({ has: page.getByTestId(`aa-purpose-${key}`) }).innerText()).match(/\d+/)![0]);
  const data = await count('data'), business = await count('business');
  // 같은 곳에서 나가는 선은 앞부분을 함께 쓰므로 갈라진 뒤쪽을 누른다
  const at = await page.locator('.react-flow__edge-interaction').first().evaluate((el: SVGPathElement) => {
    const p = el.getPointAtLength(el.getTotalLength() * 0.75).matrixTransform(el.getScreenCTM()!);
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(at.x, at.y);
  const select = page.getByTestId('aa-relation-purpose');
  await expect(select).toHaveValue('');
  const guessed = (await select.locator('option').first().innerText()).match(/\((.+)\)/)![1];
  expect(guessed).toBe('업무');
  await select.selectOption('data');
  expect(await count('data')).toBe(data + 1);
  if (business > 1) expect(await count('business')).toBe(business - 1);
  await shot(page, 'purpose-select');
  await expect(page.getByTestId('aa-save-state')).toHaveText('저장됨', { timeout: 15_000 });
  await page.reload();
  await expect(page.getByTestId('aa-purpose-filter')).toBeVisible();
  expect(await count('data')).toBe(data + 1);
});
