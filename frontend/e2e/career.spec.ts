// 커리어: 이력서 가져오기 → 고치기 → 내보내기, 대시보드와 프로젝트 상세를 실제 백엔드와 로컬 DB로 확인한다.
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
  await page.goto('/my-ai/career?tab=history');
  const headers = { authorization: (await seen).headers().authorization };
  const { data } = await (await page.request.get(`${API_URL}/api/my-ai/career`, { headers })).json();
  for (const e of data.employments.filter((x: { company: string }) => x.company.startsWith('[aa-test]'))) {
    await page.request.delete(`${API_URL}/api/my-ai/career/employments/${e.id}`, { headers });
  }
  const docs = await (await page.request.get(`${API_URL}/api/my-ai/career/documents`, { headers })).json();
  for (const d of docs.data.filter((x: { title: string }) => x.title.startsWith('[aa-test]'))) {
    await page.request.delete(`${API_URL}/api/my-ai/career/documents/${d.id}`, { headers });
  }
  await page.request.put(`${API_URL}/api/my-ai/career/skills/application`, { headers, data: { level: null, target: null, note: '' } });
  await page.request.put(`${API_URL}/api/my-ai/career/profile`, { headers, data: { stages: [], stage: '' } });
  for (const g of data.goals.filter((x: { title: string }) => x.title.startsWith('[aa-test]'))) {
    await page.request.delete(`${API_URL}/api/my-ai/career/goals/${g.id}`, { headers });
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
  await shot(page, 'timeline');

  // 다시 가져오면 있던 것은 고를 수 없고 빠진 것만 들어간다
  await page.getByRole('button', { name: '이력서에서 가져오기' }).click();
  await dialog.getByLabel('또는 붙여넣기').fill(RESUME);
  await expect(dialog.getByRole('checkbox', { name: /주문 개편/ })).toBeDisabled();
  await dialog.getByRole('button', { name: '1개 등록' }).click();
  await expect(shop.getByText('통계 화면')).toBeVisible();

  await shop.getByRole('link', { name: '가상유통 주문 개편' }).click();
  const project = page.getByRole('article', { name: '가상유통 주문 개편' });
  await expect(project).toContainText('응답 3초 → 1초');
  await project.getByRole('button', { name: '가상유통 주문 개편 고치기' }).click();
  await dialog.getByLabel('공개용 이름').fill('유통사 주문 개편');
  await dialog.getByLabel('종료 월').fill('2023-01');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog.getByRole('alert')).toContainText('빠릅니다');
  await dialog.getByLabel('종료 월').fill('2024-09');
  await shot(page, 'edit');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(project).toContainText('유통사 주문 개편');
  await page.goBack();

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

test('이력에서 이력서 초안을 만들고, AI 소개 글을 확인해 넣고, 저장해 Word로 받는다', async ({ page }) => {
  await page.getByRole('button', { name: '이력서에서 가져오기' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('또는 붙여넣기').fill(RESUME);
  await dialog.getByRole('button', { name: '5개 등록' }).click();
  await expect(page.getByText('등록했습니다: 회사 2곳, 프로젝트 3개')).toBeVisible();

  await page.getByRole('button', { name: '문서', exact: true }).click();
  await page.getByRole('button', { name: '새 문서' }).click();
  await page.getByRole('checkbox', { name: /화면 개편/ }).uncheck();
  await page.getByRole('button', { name: '초안 만들기' }).click();
  const text = page.getByLabel('문서 내용');
  await expect(text).toHaveValue(/\*\*가상유통 주문 개편\*\* \(2023\.08 ~ 2024\.08\)\n\n- 응답 3초 → 1초/);
  expect(await text.inputValue()).not.toContain('화면 개편');
  await expect(page.getByRole('region', { name: '확인할 것' })).toContainText('통계 화면 — 공개용 이름이 없어 본래 이름이 들어감 / 비어 있음: 역할, 성과');
  await page.getByLabel('문서 이름').fill('[aa-test] 이력서');

  await page.getByRole('button', { name: 'AI로 소개 글 쓰기' }).click();
  await dialog.getByRole('button', { name: 'AI로 쓰기' }).click();
  await expect(dialog.getByRole('alert')).toContainText('자료에 없는 숫자가 들어 있습니다: 77.');
  await expect(dialog.getByRole('checkbox')).toHaveCount(1);
  await dialog.getByLabel('소개', { exact: true }).fill('주문 서비스를 설계했습니다.');
  await shot(page, 'doc-intro');
  await dialog.getByRole('button', { name: '글에 넣기' }).click();
  await expect(text).toHaveValue(/## 소개\n\n주문 서비스를 설계했습니다\.\n\n## 핵심 역량\n\n- 주문 API를 설계했습니다\./);

  // 저장하기 전에 다시 열어도 고치던 글이 남아 있다
  await page.reload();
  await expect(page.getByText('저장하지 않은 내용을 다시 불러왔습니다.')).toBeVisible();
  const draft = await text.inputValue();
  await text.fill(`${draft}\n연락처 010-1234-5678`);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByText(/저장하지 못했습니다: 전화번호/)).toBeVisible();
  await text.fill(draft);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page).toHaveURL(/doc=[0-9a-f-]{36}/);
  await expect(text).toHaveValue(draft);
  await expect(page.getByRole('button', { name: '저장', exact: true })).toBeDisabled();
  await shot(page, 'doc-editor');
  await page.getByRole('button', { name: '미리보기' }).click();
  await expect(page.getByRole('heading', { name: '핵심 역량' })).toBeVisible();

  await page.getByRole('button', { name: '파일로 받기' }).click();
  await dialog.getByLabel('이름').fill('홍길동');
  await dialog.getByLabel('연락처 (한 줄에 하나)').fill('hong@example.com');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Word 받기' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('[aa-test] 이력서.docx');
  await file.saveAs(test.info().outputPath('resume.docx'));
  await dialog.getByRole('button', { name: '닫기' }).click();

  await page.getByRole('button', { name: '새 버전으로 저장' }).click();
  await expect(page.getByLabel('문서 이름')).toHaveValue('[aa-test] 이력서 v2');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'doc-phone');
  await page.getByRole('link', { name: '문서 목록' }).click();
  const list = page.getByRole('list', { name: '저장한 문서' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: '[aa-test] 이력서 v2 지우기' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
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

  await page.getByRole('button', { name: '업무 기록', exact: true }).click();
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
  await expect(dialog.getByLabel('프로젝트')).toHaveValue(/.+/);
  await expect(dialog.getByRole('note')).toContainText('AI가 고른 프로젝트');
  await expect(dialog.getByRole('checkbox', { name: 'Application Architecture' })).toBeChecked();
  await expect(dialog.getByRole('region', { name: '의사결정' }).getByLabel('선택')).toHaveValue('작업 단위로 나눔');
  await dialog.getByRole('button', { name: '저장' }).click();
  const log = page.getByRole('article', { name: '배치 처리 시간 단축' });
  await expect(log).toContainText('확인할 것 1개: 검토한 다른 방법이 있었나요?');
  await shot(page, 'logs');

  await log.getByRole('button', { name: /이력에 넣기/ }).click();
  await expect(dialog.getByLabel('넣을 문장')).toHaveValue('배치 작업 분리로 처리 시간 30분 → 10분 단축');
  await shot(page, 'apply');
  await dialog.getByRole('button', { name: '넣기' }).click();
  await expect(log).toContainText('이력에 넣음: [aa-test] 정산 · 성과');
  await log.getByRole('button', { name: /이력에 넣기/ }).click();
  await dialog.getByLabel('넣을 곳').selectOption('decisions');
  await expect(dialog.getByRole('radio', { name: /배치 분리/ })).toBeChecked();
  await dialog.getByRole('button', { name: '넣기' }).click();
  await expect(log).toContainText('이력에 넣음: [aa-test] 정산 · 의사결정');

  // 역량: 추천은 저장되지 않고, 확인하고 저장한 것만 남는다
  await page.getByRole('button', { name: '역량', exact: true }).click();
  const area = page.getByRole('region', { name: 'Application Architecture' });
  await expect(area).toContainText('관련 업무 기록 1건');
  await page.getByRole('button', { name: 'AI 추천 받기' }).click();
  await expect(area).toContainText('AI 추천: L3 프로젝트 적용');
  await expect(area.getByRole('list', { name: '근거' }).getByRole('listitem')).toHaveCount(1);
  await expect(area).toContainText('지금 수준을 정하지 않음');
  await area.getByRole('button', { name: /확인하고 저장/ }).click();
  await expect(dialog.getByLabel('지금 수준')).toHaveValue('3');
  await dialog.getByLabel('목표 수준').selectOption('5');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(area).toContainText('지금 L3 프로젝트 적용 · 목표 L5 (2단계 남음)');
  await shot(page, 'skills');
  await page.getByRole('button', { name: '대시보드' }).click();
  await expect(page.getByRole('region', { name: '역량' })).toContainText('Application Architecture');
  await page.goBack();
  await expect(area).toContainText('목표 L5');

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'skills-phone');
  await page.getByRole('button', { name: '업무 기록', exact: true }).click();
  await log.getByRole('button', { name: /고치기/ }).click();
  await expect(dialog.getByLabel('한 일')).toHaveValue(/처리 대상은 몇 건이었나요\? 1,200건$/);
  await shot(page, 'log-phone');
  await dialog.getByRole('button', { name: '취소' }).click();
  await page.getByRole('button', { name: '이력', exact: true }).click();
  await shop.getByRole('link', { name: '[aa-test] 정산' }).click();
  const project = page.getByRole('article', { name: '[aa-test] 정산' });
  await expect(project.getByText('배치 작업 분리로 처리 시간 30분 → 10분 단축')).toBeVisible();
  await expect(project.getByRole('region', { name: '연결된 업무 기록' })).toContainText('배치 처리 시간 단축');
});

test('대시보드에서 빈 것을 찾아 의사결정을 적고, 목표를 관리한다', async ({ page }) => {
  await page.getByRole('button', { name: '이력서에서 가져오기' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('또는 붙여넣기').fill(RESUME);
  await dialog.getByRole('button', { name: '5개 등록' }).click();
  await expect(page.getByText('등록했습니다: 회사 2곳, 프로젝트 3개')).toBeVisible();

  await page.getByRole('button', { name: '대시보드' }).click();
  await expect(page.getByRole('region', { name: '성장 과정' })).toContainText(SHOP);
  await page.getByRole('button', { name: '프로필 고치기' }).click();
  await dialog.getByLabel('커리어 경로').fill('백엔드 개발자\n아키텍트');
  await dialog.getByLabel('지금 단계').selectOption('아키텍트');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('list', { name: '커리어 경로' }).locator('[aria-current=step]')).toHaveText('아키텍트 (지금)');
  const goals = page.getByRole('region', { name: '목표' });
  await goals.getByRole('button', { name: '목표 추가' }).click();
  await dialog.getByLabel('목표 (필수)').fill('[aa-test] 자격증 취득');
  await dialog.getByLabel('기한').fill('2020-03');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(goals).toContainText('2020.03까지 · 예정 · 기한 지남');
  await goals.getByRole('button', { name: '[aa-test] 자격증 취득 고치기' }).click();
  await dialog.getByLabel('학습 과목').fill('[aa-test] 시험');
  await dialog.getByLabel('목표 공부 시간').fill('60');
  await dialog.getByLabel('키울 역량').selectOption('infra');
  await dialog.getByLabel('상태').selectOption('done');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(goals).toContainText('2020.03까지 · 달성');
  await expect(goals).toContainText('0시간 / 60시간 (공부 시간 기준 0%) · 아직 학습 기록이 없습니다');
  await expect(goals).toContainText('키울 역량: Infrastructure');
  await expect(goals).not.toContainText('기한 지남');
  await shot(page, 'dashboard');

  await page.getByRole('link', { name: /^의사결정 빈 프로젝트/ }).click();
  await expect(page.getByLabel('비어 있는 것')).toHaveValue('decisions');
  await page.getByLabel(/^회사/).selectOption({ label: SHOP });
  await expect(page.getByText('프로젝트 2개')).toBeVisible();
  await shot(page, 'projects');
  await page.getByRole('link', { name: '가상유통 주문 개편' }).click();
  const project = page.getByRole('article', { name: '가상유통 주문 개편' });

  await project.getByRole('button', { name: '기술적 의사결정 고치기' }).click();
  await dialog.getByLabel('이유').fill('순서를 지켜야 했다');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog.getByRole('alert')).toContainText("'정한 것' 칸이 비어 있는");
  await dialog.getByLabel('정한 것 (필수)').fill('주문 이벤트 전달 방식');
  await dialog.getByLabel('검토한 대안').fill('DB 폴링, 메시지 큐');
  await dialog.getByRole('button', { name: '의사결정 더하기' }).click();
  await shot(page, 'decision-dialog');
  await dialog.getByRole('button', { name: '의사결정 2 빼기' }).click();
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(project.getByRole('region', { name: '기술적 의사결정' })).toContainText('순서를 지켜야 했다');

  await project.getByRole('button', { name: '근거와 회고 고치기' }).click();
  await dialog.getByLabel('근거').fill('https://wiki.example.com/1');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog.getByRole('alert')).toContainText('인터넷 주소');
  await dialog.getByLabel('근거').fill('성능 시험 결과표');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(project).toContainText('성능 시험 결과표');
  await shot(page, 'project');

  // 의사결정을 적었으니 거른 목록에서 빠진다
  await page.getByRole('link', { name: '프로젝트 목록' }).click();
  await expect(page.getByText('프로젝트 1개')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, path] of [['dashboard', ''], ['projects', '?tab=projects']]) {
    await page.goto(`/my-ai/career${path}`);
    await expect(page.getByText('프로젝트 2개').or(page.getByRole('link', { name: '가상유통 주문 개편' })).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await shot(page, `${name}-phone`);
  }
});

test('달을 골라 월간 리포트를 만들고, 계산한 숫자와 글을 나눠 본다', async ({ page }) => {
  // 리포트는 지우는 기능이 없어 DB에 남기지 않고 가짜 응답을 쓴다
  const report = (id: string, period: string, over = {}) => ({
    id, module_key: 'career', report_type: 'monthly', title: period, period, generated_at: '2026-12-29T01:00:00Z',
    basis: { key: period, from: `${period}-01`, to: `${period}-30`, provisional: false, notes: ['가상 기록으로 만들었습니다.'], version: 1, sources: [] }, ...over,
  });
  const full = (id: string, period: string) => report(id, period, {
    content: `## 이달의 요약\n${period}의 **가상 요약**`,
    metadata: { facts: { logs: 4, prev_logs: 2, outcomes: 1, questions: 1, decisions: 2, types: [{ name: '업무', count: 4 }], projects: [], areas: [{ area: 'infra', count: 2, level: 2, target: 4 }], study: { minutes: 90, prev_minutes: 0, subjects: [{ subject: 'CKA', minutes: 90 }] }, goals: [], gap: null } },
  });
  await page.route('**/api/my-ai/records?module_key=career*', (route) => route.fulfill({ json: { data: ['2026-11-03', '2026-10-05'].map((recorded_at, i) => ({ id: `r${i}`, record_type: '업무', recorded_at, data: { title: `가상 업무 ${i}` } })) } }));
  await page.route('**/api/my-ai/reports?*', (route) => route.fulfill({ json: { data: [report('old', '2026-10')], total: 1 } }));
  await page.route('**/api/my-ai/reports/*', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: { data: route.request().url().endsWith('/old') ? full('old', '2026-10') : full('new', '2026-11') } });
    expect(route.request().postDataJSON()).toEqual({ module_key: 'career', year: 2026, month: 11 });
    return route.fulfill({ status: 201, json: { data: full('new', '2026-11') } });
  });
  await page.goto('/my-ai/career?tab=records');
  const month = page.getByLabel('리포트 달');
  await expect(month).toHaveValue('2026-11');
  await expect(page.getByText('2026년 11월 리포트를 아직 만들지 않았습니다.')).toBeVisible();
  await month.selectOption('2026-10');
  await expect(page.getByText('2026-10의 가상 요약')).toBeVisible();
  await month.selectOption('2026-11');
  await page.getByRole('button', { name: 'AI 리포트 만들기' }).click();
  await expect(page.getByRole('heading', { name: '이달의 요약' })).toBeVisible();
  await expect(page.getByText('2026-11의 가상 요약')).toBeVisible();
  await expect(page.getByRole('region', { name: '기록에서 계산한 숫자' })).toContainText('4건 (전월 2건)');
  await shot(page, 'report');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'report-phone');
});

test('공고가 바라는 것과 견주고, 없는 것을 목표로 더한다', async ({ page }) => {
  const kafka = { name: 'Kafka', count: 3, have: null };
  const gap = (scope: string) => ({
    scope, counts: { marked: 3, good: 12 }, total: 3, unread: 1, more: 0,
    areas: [
      { area: 'integration', must: 2, prefer: 1, level: 2, target: 4, status: 'short', words: [kafka, { name: '메시징', count: 1, have: { kind: 'study', count: 1, names: ['가상 강의'] } }] },
      { area: 'application', must: 2, prefer: 0, level: 4, target: null, status: 'ok', words: [{ name: 'Java', count: 2, have: { kind: 'project', count: 5, names: ['정산', '주문', '통계'] } }] },
      { area: 'ai', must: 0, prefer: 0, level: null, target: null, status: 'none', words: [] },
    ],
    jobs: [{ id: 'j1', company: '예시회사', title: '플랫폼 아키텍트', url: 'https://example.test/1', mark: 'interest', deadline: '2027-01-15', closed: false, score: 80, need: [{ area: 'integration', words: ['Kafka'], quote: '- Kafka 기반 이벤트 처리 경험' }], prefer: [] }],
  });
  await page.route('**/api/my-ai/career/gap*', (route) => route.fulfill({ json: { data: gap(new globalThis.URL(route.request().url()).searchParams.get('scope') ?? 'marked') } }));
  await page.goto('/my-ai/career?tab=gap');
  const area = page.getByRole('region', { name: 'Integration' });
  await expect(area).toContainText('내 수준 L2 실습 및 학습 경험 · 실무 수준에 못 미침 · 기록에 없는 것 1개');
  await expect(area).toContainText('메시징 1곳 — 학습·자격증만: 가상 강의');
  await expect(page.getByRole('region', { name: 'AI Architecture' })).toHaveCount(0);
  await expect(page.getByText('3곳 중 1곳은 본문의 요구를 읽지 못해 뺐습니다.')).toBeVisible();
  await expect(page.getByRole('article', { name: '플랫폼 아키텍트' })).toContainText('- Kafka 기반 이벤트 처리 경험');
  await shot(page, 'gap');

  await area.getByRole('button', { name: 'Integration 목표 추가' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('목표 (필수)')).toHaveValue('Integration: Kafka 경험 쌓기');
  await expect(dialog.getByLabel('키울 역량')).toHaveValue('integration');
  await dialog.getByLabel('목표 (필수)').fill('[aa-test] Kafka 경험');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(area).toContainText('목표: [aa-test] Kafka 경험');

  await page.getByRole('button', { name: '추천·검토 공고 12' }).click();
  await expect(page).toHaveURL(/scope=good/);
  await expect(page.getByRole('button', { name: '추천·검토 공고 12' })).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'gap-phone');
});
