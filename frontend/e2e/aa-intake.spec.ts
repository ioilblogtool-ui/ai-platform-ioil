// 요구사항 자료로 시작: 파일 올리기 → 읽은 글 확인 → 분석(가짜 Claude) → 확인·수정 → 등록 → Studio.
// 만든 프로젝트를 지우면 자료 파일도 함께 지워진다.
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject, discardIntake } from './api';

test.skip(!!skipReason, skipReason || '');
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const created: { id: string; name: string }[] = [];
const intakes: string[] = [];
test.afterAll(async () => {
  for (const id of intakes) await discardIntake(id);
  for (const p of created) await deleteAaProject(p.id, p.name);
});

async function uploadAndAnalyze(page: Page, kind: 'pdf' | 'docx') {
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  await page.getByTestId('aa-start-intake').click();
  await expect(page).toHaveURL(/\/aa\/intakes\/new/);

  const read = page.getByRole('button', { name: '자료 읽기' });
  await page.getByTestId('aa-intake-file').setInputFiles(path.resolve(__dirname, `../../backend/test/fixtures/intake-main.${kind}`));
  await expect(read).toBeDisabled(); // 권한 확인 전에는 올리지 않는다
  await page.getByLabel(/외부 저장소에 올려도 되는지/).check();
  await read.click();

  await expect(page).toHaveURL(/\/aa\/intakes\/[0-9a-f-]{36}/);
  intakes.push(page.url().split('/').pop()!);
  await expect(page.getByTestId('aa-intake-text')).toContainText('FUN-001');
  const start = page.getByRole('button', { name: '분석 시작' });
  await expect(start).toBeDisabled();
  await page.getByLabel(/Claude API\(Anthropic\)로 보내는 것에 동의/).check();
  await start.click();
  await expect(page.getByTestId('aa-intake-register').or(page.getByTestId('aa-intake-scan'))).toBeVisible();
  if (await page.getByTestId('aa-intake-scan').isVisible()) await page.getByRole('button', { name: /확인했습니다/ }).click();
  await expect(page.getByTestId('aa-intake-register')).toBeVisible();
}

for (const kind of ['docx', 'pdf'] as const) {
  test(`${kind}를 올려 분석하고, 고친 내용대로 프로젝트를 등록한다`, async ({ page }) => {
    const name = `${TEST_PREFIX} intake ${kind} ${new Date().toISOString().slice(0, 19)}`;
    await uploadAndAnalyze(page, kind);

    // 근거를 찾은 항목만 골라져 있고, 원문이 강조된다
    await expect(page.getByLabel('통합 주문 접수 등록')).toBeChecked();
    await expect(page.getByLabel('근거 없는 항목 등록')).not.toBeChecked();
    await expect(page.getByTestId('aa-intake-evidence').locator('mark')).toContainText('온라인몰, 매장 단말');
    await expect(page.getByTestId('aa-intake-checks')).toContainText('FUN-002');

    // 고치고, 새로고침해도 남아 있다
    await page.getByLabel('프로젝트 이름').fill(name);
    await page.getByLabel('제목').fill('주문 접수 통합');
    await page.getByRole('button', { name: 'FUN-002 직접 더하기' }).click();
    await page.reload();
    await expect(page.getByLabel('프로젝트 이름')).toHaveValue(name);
    await expect(page.getByTestId('aa-intake-requirement')).toHaveCount(3);
    await page.getByRole('button', { name: /^구성도/ }).click();
    await expect(page.getByTestId('aa-intake-canvas')).toContainText('주문 서비스');

    await page.getByTestId('aa-intake-register').click();
    await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/);
    const id = page.url().match(/projects\/([0-9a-f-]{36})/)![1];
    created.push({ id, name });
    await expect(page.locator('.react-flow__node')).toHaveCount(2);

    // 원문에 없는 구성요소에는 'AI 제안'이 붙고, 확인하면 사라져 새로고침해도 돌아오지 않는다
    const suggested = page.getByTestId('aa-node').filter({ has: page.getByTestId('aa-node-ai') });
    await expect(suggested).toHaveCount(1);
    await suggested.click();
    await page.getByTestId('aa-inspector-ai').getByRole('button', { name: '확인함' }).click();
    await expect(page.getByTestId('aa-node-ai')).toHaveCount(0);
    const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/architecture/draft'));
    await page.getByRole('button', { name: '저장', exact: true }).click();
    expect((await saved).status()).toBe(200);
    await page.reload();
    await expect(page.locator('.react-flow__node')).toHaveCount(2);
    await expect(page.getByTestId('aa-node-ai')).toHaveCount(0);

    // 요구사항에 원문 번호와 근거가 남는다
    await page.goto(`/aa/projects/${id}/requirements`);
    await expect(page.getByTestId('aa-requirement-trace-link')).toHaveCount(2);
    await expect(page.getByTestId('aa-requirement-section')).toHaveText(['3.1 기능 요구사항 1건', '제목 없음 1건']);
    await expect(page.getByTestId('aa-requirement-source-number').first()).toHaveText('FUN-001');
    await page.getByRole('link', { name: '주문 접수 통합' }).click();
    await expect(page.getByTestId('aa-trace-source')).toContainText('FUN-001');
    await expect(page.getByTestId('aa-trace-source')).toContainText('온라인몰, 매장 단말');
    await expect(page.getByTestId('aa-trace-component')).toHaveCount(2);

    // 등록한 질문이 개요에 바로 보이고, 여기서 프로젝트 노트를 더할 수 있다
    await page.goto(`/aa/projects/${id}`);
    const board = page.getByRole('region', { name: '프로젝트 노트' });
    await expect(board.getByRole('button', { name: '프로젝트 전체 · 질문 1 · 할 일 0' })).toHaveAttribute('aria-pressed', 'true');
    await expect(board.getByRole('article')).toHaveCount(1);
    await expect(board.getByRole('article')).toContainText('목표 DBMS 미확정');
    await board.getByRole('button', { name: '+ 노트' }).click();
    await board.getByLabel('제목').fill('확인한 내용');
    await board.getByRole('button', { name: '노트 저장' }).click();
    await expect(board.getByRole('article')).toHaveCount(2);
    await board.getByRole('button', { name: /^설계/ }).click();
    await expect(board).toContainText('아직 노트가 없습니다.');

    // 개요에서 원본을 지운다
    const source = page.getByTestId('aa-project-source');
    await source.getByRole('button', { name: '원본 삭제' }).click();
    await source.getByRole('button', { name: '지우기' }).click();
    await expect(source).toContainText('원본 지움');
  });
}

test('읽을 수 없는 형식은 올리기 전에 알려 주고, 버린 자료는 목록에서 사라진다', async ({ page }) => {
  await page.goto('/aa/intakes/new');
  await page.getByTestId('aa-intake-file').setInputFiles({ name: '제안요청서.hwp', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  await expect(page.getByRole('main').getByRole('alert')).toContainText('이 형식은 읽을 수 없습니다');

  await page.getByRole('button', { name: '글 붙여넣기' }).click();
  await page.getByLabel('요구사항 자료', { exact: true }).fill('가상 문서\n서버 주소 10.0.0.1');
  await page.getByLabel(/외부 저장소에 올려도 되는지/).check();
  await page.getByRole('button', { name: '자료 읽기' }).click();
  await expect(page).toHaveURL(/\/aa\/intakes\/[0-9a-f-]{36}/);
  const id = page.url().split('/').pop()!;
  intakes.push(id);
  await page.getByLabel(/동의합니다/).check();
  await page.getByRole('button', { name: '분석 시작' }).click();
  await expect(page.getByTestId('aa-intake-scan')).toContainText('2줄 · IP 주소');

  await page.goto('/aa/projects');
  await page.getByTestId('aa-open-intake').filter({ hasText: '붙여넣은 글' }).first().click();
  await expect(page).toHaveURL(new RegExp(id));
  await page.getByRole('button', { name: '버리기' }).click();
  await page.getByRole('button', { name: '지우기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects$/);
  await expect(page.getByRole('heading', { name: '프로젝트' })).toBeVisible();
  await page.goto(`/aa/intakes/${id}`);
  await expect(page.getByText('자료를 찾을 수 없습니다.')).toBeVisible();
});
