// 기술 현황: 설계에 적은 버전이 표로 모이고, 날짜 후보를 넣어 확인 기록을 남긴다. endoflife.date는 부르지 않는다.
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject, deleteTechRecords } from './api';

test.skip(!!skipReason, skipReason || '');

// 실제로 없는 버전이라 다른 데이터와 겹치지 않는다
const VERSION = '97.1';
let created: { id: string; name: string } | null = null;
test.afterEach(async () => {
  await deleteTechRecords(VERSION);
  if (created) await deleteAaProject(created.id, created.name);
  created = null;
});

const shot = (page: Page, name: string) => process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }) : undefined;

test('설계의 버전을 모아 지원 종료일을 확인하고 기록한다', async ({ page }) => {
  test.setTimeout(120_000);
  const asked: string[] = [];
  await page.route('**/api/aa/tech/releases/*', (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { data: {
      source: 'tomcat', label: 'Apache Tomcat', pageUrl: 'https://endoflife.date/tomcat', policyUrl: 'https://tomcat.apache.org/whichversion.html', supportLabel: 'Security Support', extendedLabel: null,
      releases: [{ name: '98.0', label: '98.0', supportEnd: null, extendedEnd: null, ended: false }, { name: VERSION, label: VERSION, supportEnd: '2020-03-31', extendedEnd: null, ended: true }],
    } } });
  });

  const name = `${TEST_PREFIX} tech ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 45_000 }); // 개발 서버가 Studio를 처음 컴파일하는 시간
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await page.locator('.react-flow__node').filter({ hasText: '조회 API' }).first().click();
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/draft'));
  await page.getByLabel('기술', { exact: true }).fill(`Tomcat ${VERSION}.3 / JDK 17`);
  await page.getByLabel('기술', { exact: true }).press('Enter');
  expect((await saved).ok()).toBe(true);

  // 메뉴에서 열고 프로젝트로 거른다
  await page.goto('/aa/projects');
  await page.getByRole('link', { name: '기술 현황' }).click();
  await page.getByTestId('aa-tech-project').selectOption(created.id);
  const row = page.getByTestId('aa-tech-row').filter({ hasText: `Apache Tomcat ${VERSION}` });
  await expect(row).toContainText('조회 API');
  await expect(row).toContainText('확인 필요');
  await expect(page.getByTestId('aa-tech-row').filter({ hasText: 'Java 17' })).toHaveCount(1);
  await shot(page, 'tech-list');
  await row.getByRole('cell').first().click();

  // 후보는 날짜와 출처만 채운다. 확인한 날은 사람이 적어야 판단을 고를 수 있다
  await expect(page.getByTestId('aa-tech-uses')).toContainText('이것을 부르는 쪽');
  await page.getByTestId('aa-tech-ask').click();
  await expect(page.getByTestId('aa-tech-release')).toHaveCount(1);
  await page.getByRole('button', { name: '이 날짜 넣기' }).click();
  await expect(page.getByTestId('aa-tech-support-end')).toHaveValue('2020-03-31');
  await expect(page.getByTestId('aa-tech-source')).toHaveValue('https://tomcat.apache.org/whichversion.html');
  await expect(page.getByTestId('aa-tech-checked')).toHaveValue('');
  await expect(page.getByTestId('aa-tech-status')).toBeDisabled();
  await page.getByTestId('aa-tech-checked-today').click();
  await page.getByTestId('aa-tech-status').selectOption('review');
  await page.getByTestId('aa-tech-check').first().getByRole('textbox').fill('소스 검색으로 확인');
  await page.getByTestId('aa-tech-save').click();
  await expect(page.getByTestId('aa-tech-notice')).toHaveText('저장했습니다.');
  await expect(page.getByTestId('aa-tech-support')).toContainText('지원 끝남');
  await shot(page, 'tech-detail');
  expect(asked).toEqual(['/api/aa/tech/releases/tomcat']);

  // 다시 열어도 남아 있고, 목록에서 종료된 것만 거를 수 있다
  await page.reload();
  await expect(page.getByTestId('aa-tech-check').first().getByRole('textbox')).toHaveValue('소스 검색으로 확인');
  await page.getByRole('button', { name: '목록', exact: true }).click();
  await page.getByTestId('aa-tech-project').selectOption(created.id);
  await page.getByTestId('aa-tech-filter-ending').click();
  await expect(row).toContainText('2020-03-31');
  await expect(row).toContainText('전환 검토');
  await expect(row.getByRole('link', { name: 'tomcat.apache.org' })).toBeVisible();

  // 휴대폰: 본문이 화면 밖으로 넘치지 않는다
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'tech-list-phone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await row.getByText(`Apache Tomcat ${VERSION}`).click();
  await expect(page.getByTestId('aa-tech-detail')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await shot(page, 'tech-detail-phone');

  // 컴포넌트를 누르면 그 설계로 간다
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('aa-tech-use').getByRole('link', { name: '조회 API' }).click();
  await expect(page).toHaveURL(new RegExp(`${created.id}/architecture\\?focus=`));
  await expect(page.getByLabel('기술', { exact: true })).toHaveValue(`Tomcat ${VERSION}.3 / JDK 17`);

  // 기록을 지우면 다시 확인 필요
  await page.goto(`/aa/tech?item=${encodeURIComponent(`tomcat@${VERSION}`)}`);
  page.on('dialog', (d) => void d.accept());
  await page.getByTestId('aa-tech-delete').click();
  await expect(page.getByTestId('aa-tech-support')).toContainText('확인 필요');
});
