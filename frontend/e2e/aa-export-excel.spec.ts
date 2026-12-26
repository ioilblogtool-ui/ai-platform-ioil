// 설계 목록을 Excel로 내려받는다. 화면에 보인 행 수와 파일의 행 수가 같고, 저장하지 않은 편집도 들어간다.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });

test('VM 사양을 적으면 캔버스에 보이고, Excel 시트 5개로 내려받는다', async ({ page }) => {
  const name = `${TEST_PREFIX} excel ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };

  await page.getByTestId('aa-view-tab-deployment').click();
  const vm = page.locator('.react-flow__node').filter({ has: page.getByTestId('aa-container') }).filter({ hasText: 'VM 1' });
  await vm.click({ position: { x: 20, y: 12 } });
  const inspector = page.getByTestId('aa-inspector');
  for (const [label, value] of [['vCPU', '4'], ['메모리(GB)', '16'], ['대수', '3']]) {
    await inspector.getByLabel(label).fill(value);
    await inspector.getByLabel(label).press('Tab');
  }
  await expect(vm.getByTestId('aa-container-total')).toHaveText('4 vCPU · 16 GiB × 3대');

  await page.getByTestId('aa-excel-open').click();
  const sheets = page.getByTestId('aa-excel-sheet');
  await expect(sheets).toHaveCount(5);
  await expect(page.getByTestId('aa-excel-download')).toBeEnabled();
  const shown = (await sheets.allInnerTexts()).map((t) => Number(t.match(/(\d[\d,]*)행/)![1].replace(',', '')));
  const waiting = page.waitForEvent('download');
  await page.getByTestId('aa-excel-download').click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(/설계 목록_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const xlsx = readFileSync(await file.path()).toString('utf8');   // 압축하지 않으므로 글자가 그대로 보인다
  const rows = xlsx.split('<sheetData>').slice(1).map((s) => s.split('</sheetData>')[0].match(/<row /g)!.length - 1);
  expect(rows).toEqual(shown);
  expect(xlsx).toMatch(/<f>F\d+\*G\d+<\/f><v>12<\/v>/);
});
