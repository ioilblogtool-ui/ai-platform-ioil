// 콘텐츠 스튜디오: 브랜드를 만들고 소재를 직접 넣어 관리하는 흐름(실제 로컬 DB)과 트렌드 발굴의 담기·버리기(가짜 응답)
import { test, expect } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const BRAND = `[aa-test] 예시 브랜드 ${Date.now()}`;

test('브랜드를 만들고 소재를 넣어 상태와 메모를 바꾸고 지운다', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('/my-ai/content/brands');
  const addBrand = page.getByRole('button', { name: '새 브랜드' });
  await expect(page.getByLabel('이름', { exact: true })).toBeVisible();
  if (await addBrand.isVisible()) await addBrand.click();
  await page.getByLabel('이름', { exact: true }).fill(BRAND);
  await page.getByLabel('색', { exact: true }).fill('#F5F4EE, #181818');
  await page.getByLabel(/자동으로 모으기/).uncheck();
  await page.getByRole('button', { name: '채널 추가', exact: true }).click();
  await page.getByLabel('채널 이름', { exact: true }).fill('@example');
  await page.getByRole('button', { name: '브랜드 만들기' }).click();
  await expect(page).toHaveURL(/\/my-ai\/content$/);
  await expect(page.getByRole('heading', { name: BRAND })).toBeVisible();

  const menu = page.getByRole('navigation', { name: '콘텐츠 스튜디오 메뉴' });
  await menu.getByRole('link', { name: '소재함' }).click();
  await page.getByRole('button', { name: '직접 넣기' }).click();
  await page.getByLabel('제목', { exact: true }).fill('사진으로 상자 접기');
  await page.getByLabel('주소 (없어도 됩니다)').fill('https://example.test/box?utm_source=x');
  await page.getByRole('button', { name: '소재함에 넣기' }).click();
  await page.getByLabel('상태: 사진으로 상자 접기').selectOption('testing');
  await page.getByRole('button', { name: '메모 고치기: 사진으로 상자 접기' }).click();
  await page.getByLabel('해볼 것').fill('직접 찍은 사진으로 접어 보기');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByText('직접 찍은 사진으로 접어 보기')).toBeVisible();

  // 새로 불러와도 남아 있다. 브랜드가 여럿이면 처음 것이 골라지므로 다시 고른다
  await page.goto('/my-ai/content');
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
  const picker = page.getByLabel('브랜드 고르기');
  if (await picker.isVisible()) await picker.selectOption({ label: BRAND });
  await expect(page.getByText('직접 찍은 사진으로 접어 보기')).toBeVisible();

  await menu.getByRole('link', { name: '브랜드' }).click();
  await page.getByRole('button', { name: '브랜드 지우기' }).click();
  await expect(page.getByText(BRAND)).toHaveCount(0);
});

test('트렌드 발굴: 점수 순으로 보고 담기·버리기·되돌리기, 저장에 실패하면 제자리로 돌아온다', async ({ page }) => {
  const topic = (id: string, title: string, score: number) => ({
    id, brand_id: 'b1', origin: 'collected', source: 'Show HN', title, url: `https://example.test/${id}`, popularity: 45, popularity_unit: '점',
    published_at: '2027-01-01T00:00:00Z', score, status: 'new', note: '', plan: '', first_seen_at: '2027-01-01T00:00:00Z',
  });
  const brand = {
    id: 'b1', name: '예시 브랜드', tagline: '해외 소재를 짧게', stage: 'preparing', colors: ['#F5F4EE', '#181818', '#FF4B2B'], rules: '', keywords: [], youtube: [],
    channels: [{ platform: 'youtube', name: '@example', url: 'https://example.test/c', status: 'preparing' }], auto_collect: true, running: false,
    source_results: [{ name: 'Wired', count: 0, error: 'HTTP 503' }], last_try_at: '2027-01-01T00:00:00Z', last_success_at: '2027-01-01T00:00:00Z',
  };
  const topics = [topic('t1', '낮은 점수의 소재', 40), topic('t2', '아주 긴 제목이어도 줄을 바꿔 모두 보이는 점수 높은 새 소재: open-source motion graphics for humans and AI agents', 99), topic('t3', '저장에 실패할 소재', 20)];
  const headers = { 'access-control-allow-origin': BASE_URL, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, PATCH' };
  await page.route(`${API_URL}/api/my-ai/content**`, (route) => route.fulfill({ headers, json: { data: { brands: [brand], topics, defaults: { keywords: [], youtube: [] } } } }));
  await page.route(`${API_URL}/api/my-ai/content/topics/*`, (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const found = topics.find((t) => request.url().endsWith(t.id))!;
    if (found.id === 't3') return route.fulfill({ status: 500, headers, json: { error: '가짜 오류' } });
    return route.fulfill({ headers, json: { data: { ...found, ...request.postDataJSON() } } });
  });

  await page.goto('/my-ai/content');
  await expect(page.getByText('읽지 못한 곳: Wired (HTTP 503)')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('dashboard.png'), fullPage: true });
  await page.goto('/my-ai/content/discovery');
  const rows = page.locator('main li');
  await expect(rows.first()).toContainText('99점');
  await page.screenshot({ path: test.info().outputPath('discovery.png'), fullPage: true });
  await page.getByRole('button', { name: '소재함에 담기: 낮은 점수의 소재' }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: '버리기: 저장에 실패할 소재' }).click();
  await expect(page.getByText('저장하지 못했습니다')).toBeVisible();
  await expect(rows).toHaveCount(3);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: test.info().outputPath('discovery-phone.png') });
  await page.goto('/my-ai/content/brands');
  await expect(page.getByLabel('이름', { exact: true })).toHaveValue('예시 브랜드');
  await page.screenshot({ path: test.info().outputPath('brands-phone.png'), fullPage: true });
});
