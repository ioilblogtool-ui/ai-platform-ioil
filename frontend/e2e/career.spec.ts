// 커리어 이력: 이력서 가져오기 → 고치기 → 내보내기를 실제 백엔드와 로컬 DB로 확인한다.
// 회사 이름은 [aa-test]로 시작하는 가상의 이름만 쓰고 끝나면 지운다.
import { test, expect, type Page } from '@playwright/test';
import { API_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const SHOP = '[aa-test] 가상상점';
const BANK = '[aa-test] 예시은행';
const RESUME = `## 상세 경력
### ${SHOP} (2021.04 ~ 재직 중) — 상품개발팀 과장
주문 서비스를 만들고 운영한다.
> 연봉 1,234만원
#### 가상유통 주문 개편 (2023.08 ~ 2024.08)
**담당 업무**
- 주문 API 설계
**주요 성과**
- 응답 3초 → 1초
**기술**: Java 21, Kafka
#### 통계 화면 (2026.03 ~ )
**담당 업무**: 수집 / 집계
### ${BANK} (2017.02 ~ 2019.04) — 서비스팀 사원
| 기간 | 프로젝트 | 내용 | 개발환경 |
| --- | --- | --- | --- |
| 2019.01~04 | 화면 개편 | 분석 및 개발 | Spring |
`;

/** 로그인한 화면의 토큰으로 이 테스트가 만든 회사와 업무 기록만 지운다 */
async function clean(page: Page) {
  const seen = page.waitForRequest((r) => r.url() === `${API_URL}/api/my-ai/career` && r.method() === 'GET');
  await page.goto('/my-ai/career');
  const headers = { authorization: (await seen).headers().authorization };
  const { data } = await (await page.request.get(`${API_URL}/api/my-ai/career`, { headers })).json();
  for (const e of data.employments.filter((x: { company: string }) => x.company.startsWith('[aa-test]'))) {
    await page.request.delete(`${API_URL}/api/my-ai/career/employments/${e.id}`, { headers });
  }
  const records = await (await page.request.get(`${API_URL}/api/my-ai/records?module_key=career`, { headers })).json();
  for (const r of records.data.filter((x: { data: { detail?: string } }) => x.data.detail?.startsWith('[aa-test]'))) {
    await page.request.delete(`${API_URL}/api/my-ai/records/${r.id}`, { headers });
  }
}

test.beforeEach(async ({ page }) => {
  // 고른 모듈이 없는 새 DB(CI)에서는 설정 화면으로 옮겨 간다
  await page.route('**/api/my-ai/modules', (route) => route.fulfill({ json: { data: [{ module_key: 'career', is_active: true }] } }));
  await clean(page);
  await page.reload();
});
test.afterEach(async ({ page }) => { page.on('dialog', (d) => d.accept()); await clean(page); });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });

test('이력서를 가져와 고치고, 공개용 이름으로 내보낸다', async ({ page }) => {
  await page.getByRole('button', { name: '이력서에서 가져오기' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('파일 (.md, .txt)').setInputFiles({ name: 'resume.md', mimeType: 'text/markdown', buffer: Buffer.from(RESUME) });
  await expect(dialog.getByLabel('찾은 이력')).toContainText('가상유통 주문 개편');
  await dialog.getByRole('checkbox', { name: /통계 화면/ }).uncheck();
  await shot(page, 'import');
  await dialog.getByRole('button', { name: '4개 등록' }).click();
  await expect(page.getByText('등록했습니다: 회사 2곳, 프로젝트 2개')).toBeVisible();

  const shop = page.getByRole('region', { name: SHOP });
  await expect(shop).toContainText('상품개발팀 · 과장');
  await expect(page.getByRole('main').or(page.locator('body')).first()).not.toContainText('1,234');
  await shop.getByText('가상유통 주문 개편').click();
  await expect(shop.getByText('응답 3초 → 1초')).toBeVisible();
  await shot(page, 'timeline');

  // 다시 가져오면 있던 것은 고를 수 없고 빠진 것만 들어간다
  await page.getByRole('button', { name: '이력서에서 가져오기' }).click();
  await dialog.getByLabel('또는 붙여넣기').fill(RESUME);
  await expect(dialog.getByRole('checkbox', { name: /주문 개편/ })).toBeDisabled();
  await dialog.getByRole('button', { name: '1개 등록' }).click();
  await expect(shop.getByText('통계 화면')).toBeVisible();

  await shop.getByRole('button', { name: '가상유통 주문 개편 고치기' }).click();
  await dialog.getByLabel('공개용 이름').fill('유통사 주문 개편');
  await dialog.getByLabel('종료 월').fill('2023-01');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog.getByRole('alert')).toContainText('빠릅니다');
  await dialog.getByLabel('종료 월').fill('2024-09');
  await shot(page, 'edit');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: '내보내기' }).click();
  const text = dialog.getByLabel('내보낼 글');
  await expect(text).toHaveValue(/#### 유통사 주문 개편 \(2023\.08 ~ 2024\.09\)/);
  expect(await text.inputValue()).not.toContain('가상유통');
  await shot(page, 'export');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Markdown 받기' }).click();
  expect((await download).suggestedFilename()).toMatch(/^경력기술서_공개용_.*\.md$/);
  await dialog.getByLabel(/본래 이름으로/).check();
  await expect(text).toHaveValue(/#### 가상유통 주문 개편/);
});

test('회사를 직접 추가하고 지우고, 기록 탭으로 바로 들어간다', async ({ page }) => {
  await page.getByRole('button', { name: '회사 추가' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: '저장' })).toBeDisabled();
  await dialog.getByLabel('회사 (필수)').fill(SHOP);
  await dialog.getByLabel('입사 월 (필수)').fill('2020-01');
  await dialog.getByRole('button', { name: '저장' }).click();
  const shop = page.getByRole('region', { name: SHOP });
  await shop.getByRole('button', { name: `${SHOP}에 프로젝트 추가` }).click();
  await dialog.getByLabel('프로젝트 이름 (필수)').fill('직접 넣은 일');
  await dialog.getByLabel('시작 월 (필수)').fill('2020-02');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(shop.getByText('직접 넣은 일')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'phone');

  await shop.getByRole('button', { name: `${SHOP} 고치기`, exact: true }).click();
  const asked = page.waitForEvent('dialog').then(async (d) => { const m = d.message(); await d.accept(); return m; });
  await dialog.getByRole('button', { name: '지우기' }).click();
  expect(await asked).toContain('프로젝트 1개를 함께 지웁니다');
  await expect(shop).toHaveCount(0);

  await page.goto('/my-ai/career?tab=records');
  await expect(page.getByRole('button', { name: '업무 기록하기' })).toBeVisible();
});

test('업무를 적어 AI로 정리하고, 확인한 문장만 이력에 넣는다', async ({ page }) => {
  await page.getByRole('button', { name: '회사 추가' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('회사 (필수)').fill(SHOP);
  await dialog.getByLabel('입사 월 (필수)').fill('2020-01');
  await dialog.getByRole('button', { name: '저장' }).click();
  const shop = page.getByRole('region', { name: SHOP });
  await shop.getByRole('button', { name: `${SHOP}에 프로젝트 추가` }).click();
  await dialog.getByLabel('프로젝트 이름 (필수)').fill('[aa-test] 정산');
  await dialog.getByLabel('시작 월 (필수)').fill('2020-02');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(shop.getByText('[aa-test] 정산')).toBeVisible();

  await page.getByRole('button', { name: '업무 기록과 AI 리포트' }).click();
  await page.getByRole('button', { name: '업무 기록하기' }).click();
  const work = dialog.getByLabel('한 일');
  await work.fill('[aa-test] 서버 10.20.30.40의 배치를 나눴다');
  await dialog.getByRole('button', { name: 'AI로 정리' }).click();
  await expect(dialog.getByRole('alert')).toContainText('서버 IP');
  await work.fill('[aa-test] Spring Batch 배치를 나눠 30분이 10분이 됐다');
  await dialog.getByRole('button', { name: 'AI로 정리' }).click();
  await expect(dialog.getByLabel('제목')).toHaveValue('배치 처리 시간 단축');
  await expect(dialog.getByLabel('기술 (쉼표로 나눔)')).toHaveValue('Spring Batch');
  await expect(dialog.getByRole('status')).toContainText('적은 글에 없는 숫자가 들어 있습니다: 40.');
  await shot(page, 'log-dialog');

  await dialog.getByRole('textbox', { name: '처리 대상은 몇 건이었나요?' }).fill('1,200건');
  await dialog.getByLabel('경력기술서 문장').fill('배치 작업 분리로 처리 시간 30분 → 10분 단축');
  await dialog.getByLabel('프로젝트').selectOption({ label: '[aa-test] 정산' });
  await dialog.getByRole('button', { name: '저장' }).click();
  const log = page.getByRole('article', { name: '배치 처리 시간 단축' });
  await expect(log).toContainText('확인할 것 1개: 검토한 다른 방법이 있었나요?');
  await shot(page, 'logs');

  await log.getByRole('button', { name: /이력에 넣기/ }).click();
  await expect(dialog.getByLabel('넣을 문장')).toHaveValue('배치 작업 분리로 처리 시간 30분 → 10분 단축');
  await shot(page, 'apply');
  await dialog.getByRole('button', { name: '넣기' }).click();
  await expect(log).toContainText('이력에 넣음: [aa-test] 정산 · 성과');

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await log.getByRole('button', { name: /고치기/ }).click();
  await expect(dialog.getByLabel('한 일')).toHaveValue(/처리 대상은 몇 건이었나요\? 1,200건$/);
  await shot(page, 'log-phone');
  await dialog.getByRole('button', { name: '취소' }).click();
  await page.getByRole('button', { name: '이력', exact: true }).click();
  await shop.getByText('[aa-test] 정산').click();
  await expect(shop.getByText('배치 작업 분리로 처리 시간 30분 → 10분 단축')).toBeVisible();
});
