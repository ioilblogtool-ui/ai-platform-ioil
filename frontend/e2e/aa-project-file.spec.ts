// 단계·근거 표시 → 프로젝트 파일 내보내기 → 새 프로젝트로 가져오기 → 커리어 프로젝트 연결. 회사와 프로젝트는 [aa-test] 가상 이름만 쓴다.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { API_URL, TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

const created: { id: string; name: string }[] = [];
const COMPANY = `${TEST_PREFIX} 가상회사`, WORK = `${TEST_PREFIX} 주문 전환`;
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
const idOf = (page: Page) => page.url().match(/projects\/([0-9a-f-]{36})/)![1];

async function headersOf(page: Page) {
  const seen = page.waitForRequest((r) => r.url() === `${API_URL}/api/my-ai/career` && r.method() === 'GET');
  await page.goto('/my-ai/career?tab=projects');
  return { authorization: (await seen).headers().authorization };
}
async function cleanCareer(page: Page, headers: Record<string, string>) {
  const { data } = await (await page.request.get(`${API_URL}/api/my-ai/career`, { headers })).json();
  for (const e of data.employments.filter((x: { company: string }) => x.company === COMPANY)) await page.request.delete(`${API_URL}/api/my-ai/career/employments/${e.id}`, { headers });
}

test('구분을 적어 내보내고, 가져와서, 경력에 잇는다', async ({ page }) => {
  test.setTimeout(180_000);
  await page.route('**/api/my-ai/modules', (route) => route.fulfill({ json: { data: [{ module_key: 'career', is_active: true }] } }));
  const headers = await headersOf(page);
  await cleanCareer(page, headers);
  try {
    // 1. 샘플 프로젝트에 단계와 근거를 적는다
    const name = `${TEST_PREFIX} file ${new Date().toISOString().slice(0, 19)}`;
    await page.goto('/aa/projects');
    await page.getByRole('button', { name: '새 프로젝트' }).first().click();
    const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
    await dialog.getByTestId('aa-template-sample-migration').click();
    await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
    await dialog.getByRole('button', { name: '만들기' }).click();
    await expect(page).toHaveURL(/\/architecture/, { timeout: 60_000 });
    created.push({ id: idOf(page), name });
    await page.locator('.react-flow__node').filter({ hasText: '조회 API' }).first().click();
    await page.getByTestId('aa-basis').selectOption('check');
    await expect(page.getByTestId('aa-node-basis')).toHaveText('확인 필요');
    await page.getByTestId('aa-view-tab-deployment').click();
    const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/draft') && r.ok());
    await page.getByTestId('aa-view-stage').selectOption('asis');
    await expect(page.getByTestId('aa-view-tabs')).toContainText('(당시 이전)');
    await saved;
    await shot(page, 'stage');

    // 2. 내려받는다
    await page.goto('/aa/projects');
    await page.getByTestId(`aa-project-menu-${created[0].id}`).click();
    const download = page.waitForEvent('download');
    await page.getByTestId('aa-menu-file').click();
    const file = test.info().outputPath('project.aa-project.json');
    await (await download).saveAs(file);
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(json.model.views.some((v: { stage?: string }) => v.stage === 'asis')).toBe(true);

    // 3. 읽을 수 없는 파일은 이유를 보이고, 맞는 파일은 새 프로젝트가 된다
    await page.getByRole('button', { name: '새 프로젝트' }).first().click();
    await page.getByTestId('aa-import-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"x"}') });
    await expect(dialog.getByRole('alert')).toContainText('프로젝트 파일이 아닙니다');
    await page.getByTestId('aa-import-file').setInputFiles(file);
    await expect(page.getByTestId('aa-import-preview')).toContainText('컴포넌트');
    await shot(page, 'import');
    const copy = `${name} 사본`;
    await dialog.getByPlaceholder('예: AI Platform Reports').fill(copy);
    await dialog.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/(?!${created[0].id})[0-9a-f-]{36}/architecture`), { timeout: 60_000 });
    created.push({ id: idOf(page), name: copy });
    await expect(page.getByTestId('aa-node-basis')).toHaveText('확인 필요');

    // 4. 경력에 잇고, 경력에서 설계로 간다
    const company = await (await page.request.post(`${API_URL}/api/my-ai/career/employments`, { headers, data: { company: COMPANY, start_month: '2020-01' } })).json();
    const work = await (await page.request.post(`${API_URL}/api/my-ai/career/projects`, { headers, data: { employment_id: company.data.id, name: WORK, start_month: '2021-01', role: '설계', outcomes: ['가상 성과'] } })).json();
    await page.goto(`/aa/projects/${created[1].id}`);
    const card = page.getByTestId('aa-career');
    await card.getByTestId('aa-career-pick').click();
    await card.getByLabel('이을 커리어 프로젝트').selectOption({ label: WORK });
    await card.getByRole('button', { name: '연결', exact: true }).click();
    await expect(card).toContainText('가상 성과');
    await expect(card).toContainText(COMPANY);
    await shot(page, 'career');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await card.getByRole('link', { name: '커리어에서 보기' }).click();
    await page.getByRole('article', { name: WORK }).getByRole('link', { name: copy }).click();
    await expect(page).toHaveURL(new RegExp(`/aa/projects/${created[1].id}$`));

    // 5. 경력을 지워도 설계는 남는다
    await page.request.delete(`${API_URL}/api/my-ai/career/projects/${work.data.id}`, { headers });
    await page.reload();
    await expect(page.getByTestId('aa-career')).toContainText('경력에 적은 프로젝트와 이으면');
  } finally {
    await cleanCareer(page, headers);
  }
});

test.afterAll(async () => { for (const p of created) await deleteAaProject(p.id, p.name); });
