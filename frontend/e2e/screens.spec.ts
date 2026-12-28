// 늦게 온 응답·취소·비운 칸처럼 화면에서만 드러나는 동작을 확인한다.
// API 응답은 브라우저에서 가짜로 답한다 (데이터를 만들지 않고, 응답 순서를 정할 수 있다).
import { test, expect, type Page } from '@playwright/test';
import { API_URL, BASE_URL, skipReason } from './env';

test.skip(!!skipReason, skipReason || '');

const cors = {
  'access-control-allow-origin': BASE_URL,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
};

type Call = { method: string; path: string; query: URLSearchParams; body: any };
type Reply = (call: Call) => unknown | Promise<unknown>;

/** `메서드 경로` → 응답. 등록하지 않은 요청은 진짜 E2E 백엔드로 간다. 받은 요청 목록을 돌려준다 */
async function mockApi(page: Page, replies: Record<string, Reply>) {
  const calls: Call[] = [];
  await page.route(`${API_URL}/**`, async (route) => {
    const request = route.request();
    const { pathname: path, searchParams: query } = new URL(request.url());
    const reply = replies[`${request.method()} ${path}`];
    if (!reply) return route.fallback();
    const call = { method: request.method(), path, query, body: request.postDataJSON() };
    calls.push(call);
    try {
      await route.fulfill({ status: 200, headers: cors, json: await reply(call) });
    } catch {
      await route.fulfill({ status: 500, headers: cors, json: { error: '가짜 오류' } });
    }
  });
  return calls;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const saved = (id: string, content: string) => [{ id, role: 'user', content, created_at: '2026-12-01T00:00:00Z' }];
const answer = (conversation_id: string, message: string) => ({ conversation_id, message, tokens_used: 1 });
const chatReplies = {
  'GET /api/conversations/projects/list': () => [{ id: 'p1', name: '프로젝트 하나' }],
  'GET /api/conversations/stats': () => ({ total_tokens: 0, per_conversation: {} }),
  'GET /api/conversations': () => [{ id: 'a', title: '대화 가' }, { id: 'b', title: '대화 나' }],
  'GET /api/tasks': () => [],
  'GET /api/conversations/a/messages': () => saved('m1', '가의 글'),
  'GET /api/conversations/b/messages': () => saved('m2', '나의 글'),
};
// 버튼 이름에는 토큰 수가 붙을 수 있어 title로 찾는다
const openChat = (page: Page, title: string) => page.getByTitle(title, { exact: true }).click();
async function send(page: Page, text: string) {
  await page.getByLabel('메시지', { exact: true }).fill(text);
  await page.getByRole('button', { name: '보내기', exact: true }).click();
}

test('채팅: 답을 기다리다 다른 대화를 열면 그 화면에 답이 붙지 않고, 돌아가면 보인다', async ({ page }) => {
  const reply = deferred<unknown>();
  let answered = false;
  await mockApi(page, {
    ...chatReplies,
    'GET /api/conversations/a/messages': () => [...saved('m1', '가의 글'), ...(answered ? [{ id: 'm3', role: 'assistant', content: '늦은 답' }] : [])],
    'POST /api/chat': () => reply.promise,
  });
  await page.goto('/chat');
  await openChat(page, '대화 가');
  await expect(page.getByText('가의 글')).toBeVisible();
  await send(page, '질문');
  await expect(page.getByLabel('답변 작성 중')).toBeVisible();

  await openChat(page, '대화 나');
  await expect(page.getByText('나의 글')).toBeVisible();
  await expect(page.getByLabel('답변 작성 중')).toHaveCount(0);
  answered = true;
  const arrived = page.waitForResponse((r) => r.url().endsWith('/api/chat'));
  reply.resolve(answer('a', '늦은 답'));
  await arrived;
  await page.waitForTimeout(300);
  await expect(page.getByText('늦은 답')).toHaveCount(0);

  await openChat(page, '대화 가');
  await expect(page.getByText('늦은 답')).toHaveCount(1);
});

test('채팅: 새 대화의 답이 오기 전에 다른 대화를 열어도 보낼 대화가 바뀌지 않는다', async ({ page }) => {
  const reply = deferred<unknown>();
  const calls = await mockApi(page, {
    ...chatReplies,
    'POST /api/chat': ({ body }) => (body.conversation_id ? answer(body.conversation_id, '나의 답') : reply.promise),
  });
  await page.goto('/chat');
  await openChat(page, '프로젝트 하나');
  await send(page, '새 질문');
  await openChat(page, '대화 나');
  await expect(page.getByText('나의 글')).toBeVisible();
  const arrived = page.waitForResponse((r) => r.url().endsWith('/api/chat'));
  reply.resolve(answer('new', '새 대화의 답'));
  await arrived;
  await send(page, '이어서');
  await expect(page.getByText('나의 답')).toBeVisible();
  expect(calls.filter((c) => c.path === '/api/chat').map((c) => c.body.conversation_id)).toEqual([undefined, 'b']);
});

test('채팅: 새 대화에서 기다리면 답이 붙고 다음 글은 그 대화로 간다', async ({ page }) => {
  const calls = await mockApi(page, { ...chatReplies, 'POST /api/chat': ({ body }) => answer('new', `답: ${body.message}`) });
  await page.goto('/chat');
  await openChat(page, '프로젝트 하나');
  await send(page, '첫 글');
  await expect(page.getByText('답: 첫 글')).toBeVisible();
  await send(page, '둘째 글');
  await expect(page.getByText('답: 둘째 글')).toBeVisible();
  expect(calls.filter((c) => c.path === '/api/chat').map((c) => c.body.conversation_id)).toEqual([undefined, 'new']);
});

test('채팅: 먼저 연 대화가 늦게 와도 지금 대화를 덮지 않고, 실패하면 다시 시도할 수 있다', async ({ page }) => {
  const slow = deferred<unknown>();
  let fail = true;
  await mockApi(page, {
    ...chatReplies,
    'GET /api/conversations/a/messages': () => slow.promise,
    'GET /api/conversations/b/messages': () => { if (fail) throw new Error('fail'); return saved('m2', '나의 글'); },
  });
  await page.goto('/chat');
  await openChat(page, '대화 가');
  await openChat(page, '대화 나');
  await expect(page.getByText('대화를 불러오지 못했습니다')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByText('나의 글')).toBeVisible();
  const arrived = page.waitForResponse((r) => r.url().includes('/conversations/a/messages'));
  slow.resolve(saved('m1', '가의 글'));
  await arrived;
  await page.waitForTimeout(300);
  await expect(page.getByText('가의 글')).toHaveCount(0);
  await expect(page.getByText('나의 글')).toBeVisible();
});

test('배포: URL 입력을 취소하면 성공 처리하지 않고, 빈 칸으로 확인하면 처리한다', async ({ page }) => {
  const calls = await mockApi(page, {
    'GET /api/deployments': () => ({ total: 1, data: [{ id: 'd1', platform: 'vercel', environment: 'prod', status: 'pending', created_at: '2026-12-01T00:00:00Z', content_items: { id: 'c1', title: '가상 배포 콘텐츠' } }] }),
    'POST /api/deployments/d1/mark-success': () => ({ success: true }),
  });
  await page.goto('/deployments');
  await expect(page.getByText('가상 배포 콘텐츠')).toBeVisible(); // 목록이 뜬 뒤에야 마지막 '성공'이 행의 버튼이다 (앞은 필터)
  const button = page.getByRole('button', { name: '성공', exact: true }).last();
  let cancel = true;
  let dialogs = 0;
  page.on('dialog', (d) => { dialogs += 1; return cancel ? d.dismiss() : d.accept(''); });
  await button.click();
  expect(dialogs).toBe(1);
  await page.waitForTimeout(1500); // 취소했는데도 보내는 요청이 있으면 도착할 시간
  expect(calls.filter((c) => c.method === 'POST')).toEqual([]);

  cancel = false;
  await button.click();
  await expect.poll(() => calls.filter((c) => c.method === 'POST').length).toBe(1);
});

test('부동산: 지운 칸은 null로 보낸다', async ({ page }) => {
  const calls = await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: [{ module_key: 'realestate', is_active: true }] }),
    'GET /api/my-ai/realestate': () => ({ data: [{ id: 'r1', name: '가상 매물', address: '예전 주소', area_sqm: 84, interest: 'buy', price: 100, note: '예전 메모' }] }),
    'PUT /api/my-ai/realestate/r1': () => ({ data: {} }),
  });
  await page.goto('/my-ai/realestate');
  await page.getByText('편집', { exact: true }).first().click();
  await page.getByPlaceholder('예: 서울 서초구 반포동').fill('');
  await page.getByPlaceholder('84', { exact: true }).fill('');
  await page.getByPlaceholder('예: 실거주 목적, 역세권 중요').fill('');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect.poll(() => calls.find((c) => c.method === 'PUT')?.body).toEqual({
    name: '가상 매물', address: null, area_sqm: null, interest: 'buy', price: 100, note: null,
  });
});

test('관심 단지: 지역에서 단지를 골라 등록하고, 상세에서 그래프와 해제된 거래를 본다', async ({ page }) => {
  const complex = { id: 'c1', name: '가상단지', umd: '가상동', jibun: '1', district: '가상시 가상구', build_year: 2000, areas: [59, 84], ready: true, running: false, last_success_at: null, error: '' };
  const summary = { lastSale: { price: 8e8, date: '2026-11-10', floor: 5 }, lastJeonse: null, jeonseRatio: null, saleChange: null, jeonseChange: null, newTrades: 1 };
  const watch = { id: 'w1', role: 'interest', area_group: 84, target_kind: 'sale', target_price: 780_000_000, note: '', complex, summary };
  const trade = { id: 't1', kind: 'sale', deal_date: '2026-11-10', area: 84.9, floor: 5, price: 8e8, monthly_rent: 0, canceled: false, contract: '', renewal_right: false, dealing: '중개거래' };
  let watches: unknown[] = [];
  const calls = await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: [{ module_key: 'realestate', is_active: true }] }),
    'GET /api/my-ai/apartments': () => ({ data: { enabled: true, watches } }),
    'GET /api/my-ai/apartments/districts': () => ({ data: [{ code: '00000', sido: '가상시', name: '가상구' }] }),
    'GET /api/my-ai/apartments/complexes': () => ({ data: [{ key: 'k1', umd: '가상동', jibun: '1', name: '가상단지', build_year: 2000, areas: [59, 84], sales: 3, rents: 5, last_date: '2026-11-10' }] }),
    'POST /api/my-ai/apartments': () => { watches = [watch]; return { data: { id: 'w1' } }; },
    'GET /api/my-ai/apartments/w1': () => ({ data: { ...watch, monthly: [{ ym: '2026-11', sale: 8e8, jeonse: null, sales: 1, jeonses: 0, wolses: 0 }], trades: [trade, { ...trade, id: 't2', price: 9e8, canceled: true }] } }),
  });
  await page.goto('/my-ai/realestate');
  await page.getByRole('button', { name: '단지 추가' }).click();
  await page.getByLabel('시·도').selectOption('가상시');
  await page.getByLabel('시·군·구').selectOption('00000');
  await page.getByRole('button', { name: /가상단지/ }).click();
  await page.getByLabel('전용면적').selectOption('84');
  await page.getByLabel('목표가 (억, 선택)').fill('7.8');
  await page.getByRole('button', { name: '추가', exact: true }).click();
  await expect(page.getByText('2,000만 높음')).toBeVisible();
  expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
    lawd_cd: '00000', umd: '가상동', jibun: '1', key: 'k1', area_group: 84, role: 'interest', target_kind: 'sale', target_price: 780_000_000, note: '',
  });
  await page.getByRole('link', { name: '가상단지' }).click();
  await expect(page.getByRole('img', { name: /실거래가 추이/ }).locator('circle')).toHaveCount(1);
  await expect(page.getByRole('row', { name: /9억/ })).toContainText('해제');
});

const planItem = { id: 'c1', title: '가상 콘텐츠', status: 'idea', content_type: 'report', category: '생활' };
const planReplies = {
  'GET /api/contents/c1': () => planItem,
  'GET /api/ideas': () => [],
};

test('기획 문서를 불러오지 못하면 빈 편집기 대신 오류를 보이고, 다시 시도하면 열린다', async ({ page }) => {
  let fail = true;
  const calls = await mockApi(page, {
    ...planReplies,
    'GET /api/documents': () => { if (fail) throw new Error('fail'); return { data: [{ id: 'd1', content: '저장된 기획', status: 'draft', version: 'v1' }] }; },
    'GET /api/jobs': () => ({ data: [] }),
  });
  await page.goto('/contents/c1/plan');
  await expect(page.getByText('기획 문서를 불러오지 못했습니다')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0); // 저장하면 문서가 하나 더 생긴다
  fail = false;
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByRole('textbox')).toHaveValue('저장된 기획');
  expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
});

test('문서가 이미 있어도 다시 생성 중이면 그 작업에 이어 붙고, 끝나면 새 문서를 보인다', async ({ page }) => {
  let done = false;
  await mockApi(page, {
    ...planReplies,
    'GET /api/documents': () => ({ data: [{ id: 'd1', content: done ? '새 기획' : '예전 기획', status: 'draft', version: 'v1' }] }),
    'GET /api/jobs': () => ({ data: [
      { id: 'j0', job_type: 'design_gen', status: 'running' },
      { id: 'j1', job_type: 'plan_gen', status: done ? 'done' : 'running' },
    ] }),
    'GET /api/jobs/j1': () => ({ id: 'j1', status: done ? 'done' : 'running' }),
  });
  await page.goto('/contents/c1/plan');
  await expect(page.getByText('기획 문서를 생성 중입니다...')).toBeVisible();
  await expect(page.getByRole('button', { name: '생성 중' })).toBeDisabled();
  done = true;
  await expect(page.getByRole('textbox')).toHaveValue('새 기획');
});

test('목록을 불러오지 못하면 비었다고 하지 않는다 (작업·배포·템플릿·프롬프트·대시보드)', async ({ page }) => {
  const fail = () => { throw new Error('fail'); };
  await mockApi(page, Object.fromEntries(
    ['jobs', 'jobs/stats', 'deployments', 'templates', 'prompts', 'contents', 'contents/stats', 'documents'].map((p) => [`GET /api/${p}`, fail]),
  ));
  for (const [path, message, empty] of [
    ['/jobs', '작업을 불러오지 못했습니다', '작업이 없습니다'],
    ['/deployments', '배포 이력을 불러오지 못했습니다', '배포 이력이 없습니다'],
    ['/templates', '템플릿을 불러오지 못했습니다', '템플릿이 없습니다'],
    ['/prompt-library', '프롬프트를 불러오지 못했습니다', '프롬프트가 없습니다'],
    ['/dashboard', '일부 정보를 불러오지 못했습니다', '실패한 작업이 없습니다'],
  ]) {
    await page.goto(path);
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByText(empty)).toHaveCount(0);
  }
});

test('가계부: 달을 빠르게 옮기면 먼저 부른 달의 늦은 응답이 지금 달을 덮지 않는다', async ({ page }) => {
  const slow = deferred<unknown>();
  let firstMonth: string | null = null;
  const month = (memo: string) => ({ data: [{ id: memo, record_type: 'expense', category: '식비', amount: 1000, memo, recorded_at: '2026-01-05' }], summary: { income: 0, expense: 1000, balance: -1000 } });
  await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: [{ module_key: 'budget', is_active: true }] }),
    'GET /api/my-ai/budget': ({ query }) => {
      firstMonth ??= query.get('month');
      return query.get('month') === firstMonth ? slow.promise : month('지금 달 내역');
    },
    'GET /api/my-ai/budget/compare': () => ({ prev: { income: 0, expense: 0, balance: 0 }, lastYear: { income: 0, expense: 0, balance: 0 } }),
    'GET /api/my-ai/reports': () => ({ data: [] }),
  });
  const started = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/my-ai/budget');
  await page.goto('/my-ai/budget');
  await started;
  await page.getByRole('button', { name: '‹' }).click();
  await expect(page.getByText('지금 달 내역')).toBeVisible();
  slow.resolve(month('늦은 달 내역'));
  await page.waitForTimeout(500);
  await expect(page.getByText('늦은 달 내역')).toHaveCount(0);
  await expect(page.getByText('지금 달 내역')).toBeVisible();
});

test('가계부: 카테고리는 달과 금액 순위가 바뀌어도 같은 색이고 모두 보인다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T03:00:00Z'));
  const names = ['주거', '식비', '보험료', '생활비', '개인활동', '교통비', '문화·여가', '통신비', '의료', '교육', '쇼핑', '기타'];
  await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: [{ module_key: 'budget', is_active: true }] }),
    'GET /api/my-ai/budget': ({ query }) => {
      const order = query.get('month') === '12' ? names : [...names].reverse();
      const data = order.map((category, i) => ({ id: category, record_type: 'expense', category, amount: (12 - i) * 100_000, memo: `가상 ${category}`, recorded_at: '2026-12-01' }));
      return { data, summary: { income: 0, expense: 7_800_000, balance: -7_800_000 } };
    },
    'GET /api/my-ai/budget/compare': () => ({ prev: { income: 0, expense: 0, balance: 0 }, lastYear: { income: 0, expense: 0, balance: 0 } }),
    'GET /api/my-ai/reports': () => ({ data: [] }),
    'GET /api/my-ai/budget/overview': () => ({ data: {
      target: null, provisional: true, insights: [], trend: [{ month: '2026-12', income: 0, expense: 7_800_000, balance: -7_800_000 }],
      composition: { income: 0, expense: 7_800_000, fixed: 0, variable: 7_800_000, saving: -7_800_000 },
      categories: names.map((category, i) => ({ category, spent: (12 - i) * 100_000, budget: i % 3 ? 500_000 : null, source: i % 3 ? 'set' : null })),
    } }),
  });
  await page.goto('/my-ai/budget');
  const card = page.getByRole('region', { name: '카테고리별 지출' });
  const colorOf = (name: string) => card.getByText(name, { exact: true }).locator('span').evaluate((el) => getComputedStyle(el).backgroundColor);
  for (const name of names) await expect(card.getByText(name, { exact: true })).toBeVisible();
  await expect(card.locator('svg path')).toHaveCount(names.length);
  const december = await Promise.all(names.map(colorOf));
  expect(new Set(december).size).toBe(names.length);
  await page.getByRole('button', { name: '‹' }).click();
  await expect(card.getByText('15.4% · 120만')).toBeVisible();
  await expect(card.getByText('기타', { exact: true }).locator('xpath=..')).toContainText('120만');
  expect(await Promise.all(names.map(colorOf))).toEqual(december);
});

test('가계부: 저축 목표·핵심 분석·누적 추이를 보이고, 목표를 정한다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T03:00:00Z'));
  const trend = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, income: 7_000_000, expense: 4_000_000, balance: 3_000_000 }));
  let target: number | null = null;
  let failOverview = true;
  const saved: unknown[] = [];
  await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: [{ module_key: 'budget', is_active: true }] }),
    'GET /api/my-ai/budget': () => ({ data: [{ id: 'r', record_type: 'expense', category: '문화', amount: 4_000_000, memo: '가상 지출', recorded_at: '2026-12-01' }], summary: { income: 7_000_000, expense: 4_000_000, balance: 3_000_000 } }),
    'GET /api/my-ai/budget/compare': () => ({ prev: { income: 5_000_000, expense: 3_000_000, balance: 2_000_000 }, lastYear: { income: 0, expense: 0, balance: 0 } }),
    'GET /api/my-ai/reports': () => ({ data: [] }),
    'GET /api/my-ai/budget/overview': () => ({ data: {
      target, provisional: true, trend,
      composition: { income: 7_000_000, expense: 4_000_000, fixed: 1_000_000, variable: 3_000_000, saving: 3_000_000 },
      categories: [{ category: '문화', spent: 4_000_000, budget: 3_800_000, source: 'fixed' }],
      insights: [{ kind: 'over', tone: 'bad', text: '문화 예산보다 20만원 초과' }],
    } }),
    'GET /api/my-ai/budget/goal': () => ({ data: null }),
    'PUT /api/my-ai/budget/goal': ({ body }) => {
      saved.push(body);
      target = 5_000_000;
      return { data: { year: 2026, annual_amount: 60_000_000, month_amounts: { 2: 16_000_000 }, targets: [] } };
    },
    'GET /api/my-ai/budget/yearly': () => ({
      year: 2026, months: trend.map((m, i) => ({ ...m, month: i + 1 })), total: { income: 84_000_000, expense: 48_000_000, balance: 36_000_000 },
      progress: { through: 12, provisional: true, saved: 36_000_000, savings_rate: 42.9, forecast: 36_000_000, annual_amount: 60_000_000, targets: Array(12).fill(5_000_000), planned: 60_000_000, gap: -24_000_000, achieved_rate: 60, needed_per_month: null },
    }),
  });
  await page.route(`${API_URL}/api/my-ai/budget/overview?*`, (route) => (failOverview ? route.fulfill({ status: 500, headers: cors, json: { error: '가상 오류' } }) : route.fallback()));
  await page.goto('/my-ai/budget');

  // 요약을 못 불러와도 내역은 보인다
  await expect(page.getByText('목표와 분석을 불러오지 못했습니다')).toBeVisible();
  await expect(page.getByText('가상 지출')).toBeVisible();
  failOverview = false;
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByText('문화 예산보다 20만원 초과')).toBeVisible();
  await expect(page.getByText('+100만원', { exact: true })).toBeVisible();
  await expect(page.getByText('+2.9%p')).toBeVisible();

  // 목표 정하기: 한 달만 다르게
  await page.getByRole('region', { name: '월간 저축 목표' }).getByRole('button', { name: '목표 정하기' }).click();
  const form = page.getByRole('region', { name: '저축 목표 설정' });
  await form.getByRole('button', { name: '6,000만' }).click();
  await expect(form.getByText('500만원', { exact: true })).toBeVisible();
  await expect(form.getByText('60.0%')).toBeVisible();
  await form.getByLabel('2월', { exact: true }).fill('7000');
  await expect(form.getByRole('alert')).toContainText('1,000만원 많습니다');
  await expect(form.getByRole('button', { name: '목표 저장' })).toBeDisabled();
  await form.getByLabel('2월', { exact: true }).fill('1600');
  await expect(form.getByLabel('1월', { exact: true })).toHaveAttribute('placeholder', '400 (자동)');
  await form.getByRole('button', { name: '목표 저장' }).click();
  await expect(form.getByRole('status')).toHaveText('저장했습니다.');
  expect(saved).toEqual([{ year: 2026, annual_amount: 60_000_000, month_amounts: { 2: 16_000_000 } }]);

  // 월별로 돌아오면 새 목표로 다시 보인다
  await page.getByRole('button', { name: '월별', exact: true }).click();
  await expect(page.getByText('60.0% 달성')).toBeVisible();
  await expect(page.getByText('목표까지 200만원 남음')).toBeVisible();

  await page.getByRole('button', { name: '연간 요약' }).click();
  await expect(page.getByRole('img', { name: '2026년 누적 저축 추이' })).toBeVisible();
  await expect(page.getByText('−2,400만원', { exact: true })).toBeVisible();
});

test('가계부: 지난달 리포트는 지난달에 보이고, 앞날 내역도 볼 수 있다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T03:00:00Z'));
  const months: Record<string, { type: string; amount: number }[]> = {
    11: [{ type: 'income', amount: 1000 }, { type: 'expense', amount: 1000 }],
    12: [{ type: 'income', amount: 1200 }, { type: 'expense', amount: 1500 }],
    1: [{ type: 'expense', amount: 700 }],
  };
  const total = (month: string, type: string) => (months[month] ?? []).filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0);
  const summary = (month: string) => ({ income: total(month, 'income'), expense: total(month, 'expense'), balance: total(month, 'income') - total(month, 'expense') });
  await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: [{ module_key: 'budget', is_active: true }] }),
    'GET /api/my-ai/budget': ({ query }) => {
      const month = query.get('month')!;
      return {
        data: (months[month] ?? []).map((r, i) => ({ id: `${month}-${i}`, record_type: r.type, category: '식비', amount: r.amount, memo: `${month}월 ${r.type}`, recorded_at: '2026-12-01' })),
        summary: summary(month),
      };
    },
    'GET /api/my-ai/budget/compare': ({ query }) => ({ prev: summary(query.get('month') === '1' ? '12' : String(Number(query.get('month')) - 1)), lastYear: summary('0') }),
    'GET /api/my-ai/reports': () => ({ data: [{ id: 'r11', module_key: 'budget', report_type: 'monthly', title: 't', period: '2026-11', generated_at: '2026-12-10T00:00:00Z' }] }),
    'GET /api/my-ai/reports/r11': () => ({ data: { id: 'r11', content: '십일월 리포트 본문' } }),
  });
  await page.goto('/my-ai/budget');

  // 수입 증가는 좋은 색, 지출 증가는 나쁜 색
  const tone = (text: string) => page.getByText(text, { exact: true }).evaluate((el) => (el as HTMLElement).style.color);
  expect(await tone('20%')).toBe('var(--success)');
  expect(await tone('50%')).toBe('var(--danger)');
  // 카테고리가 하나여도 도넛이 그려진다
  const ring = page.locator('svg[width="180"] path');
  await expect(ring).toHaveCount(1);
  expect(await ring.evaluate((el) => (el as SVGPathElement).getBBox().width)).toBeGreaterThan(140);

  // 12월에 만들었어도 11월 리포트다
  await page.getByRole('button', { name: 'AI 리포트', exact: true }).click();
  await expect(page.getByText('다른 달 리포트')).toBeVisible();
  await page.getByRole('button', { name: '‹' }).click();
  await expect(page.getByText('2026년 11월', { exact: true })).toBeVisible();
  await expect(page.getByText('다른 달 리포트')).toHaveCount(0);

  await page.getByRole('button', { name: '월별', exact: true }).click();
  await page.getByRole('button', { name: '›' }).click();
  await page.getByRole('button', { name: '›' }).click();
  await expect(page.getByText('2027.01')).toBeVisible();
  await expect(page.getByText('1월 expense', { exact: true })).toBeVisible();
});

test('모든 화면에 끼워 넣기를 막는 보안 헤더가 붙는다', async ({ request }) => {
  for (const path of ['/auth', '/chat']) {
    const headers = (await request.get(`${BASE_URL}${path}`)).headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-powered-by']).toBeUndefined();
  }
});

test('뉴스: 자료 기간과 출처를 보이고, 만들지 못한 이유를 알린다', async ({ page }, info) => {
  const report = {
    id: 'n1', module_key: 'news', report_type: 'daily', title: '2026-12-27 뉴스 브리핑', content: '가상 소식입니다. [1]', generated_at: '2026-12-27T00:00:00Z',
    basis: {
      key: '2026-12-27', from: '2026-12-25', to: '2026-12-27', provisional: true, version: 1, notes: ['웹 검색으로 찾은 소식입니다.'],
      sources: [{ url: 'https://news.test/1', title: `가상 기사 ${'아주긴제목'.repeat(30)}`, page_age: null }],
    },
  };
  await page.route(`${API_URL}/api/my-ai/reports/generate`, (route) => route.fulfill({ status: 422, headers: cors, json: { error: '출처가 있는 소식을 찾지 못해 저장하지 않았습니다.' } }));
  await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: [{ module_key: 'news', is_active: true }] }),
    'GET /api/my-ai/keywords': () => ({ data: [{ id: 'k', keyword: '가상 키워드', category: '경제' }] }),
    'GET /api/my-ai/reports': () => ({ data: [report], total: 1 }),
    'GET /api/my-ai/reports/n1': () => ({ data: report }),
  });
  await page.goto('/my-ai/news');
  await expect(page.getByText('자료 기간 2026.12.25 ~ 2026.12.27')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('잠정', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /가상 기사/ })).toHaveAttribute('href', 'https://news.test/1');
  await page.screenshot({ path: info.outputPath('news-desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: info.outputPath('news-phone.png'), fullPage: true });

  const said = page.waitForEvent('dialog').then(async (d) => { const text = d.message(); await d.accept(); return text; });
  await page.getByRole('button', { name: 'AI 브리핑 생성' }).click();
  expect(await said).toContain('출처가 있는 소식을 찾지 못해');
});

test('통합 입력: 나눈 결과를 고쳐 저장하고, 실패한 줄만 남긴다', async ({ page }) => {
  let failLearning = true;
  const calls = await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: ['budget', 'learning', 'career'].map((module_key) => ({ module_key, is_active: true })) }),
    'GET /api/my-ai/home': () => ({ data: { groups: [], failed: [], trends: { assets: [], budget: [] }, widgets: {}, numbers: { netWorth: null, goal: null, month: { income: 0, expense: calls.some((c) => c.method === 'POST' && c.path === '/api/my-ai/budget') ? 12_000 : 0, saving: 0, target: null, budget: null } } } }),
    'POST /api/my-ai/quick-entry/parse': () => ({ data: {
      entries: [
        { module: 'budget', date: '2026-12-28', source: '점심 먹음', type: 'expense', category: '식비', amount: 0, memo: '점심' },
        { module: 'learning', date: '2026-12-27', source: '어제 CKA 40분', subject: 'CKA', study_min: 40, progress: '', memo: '' },
      ],
      skipped: [{ text: '설계 발표 끝', reason: '종류를 알 수 없음' }], more: 0,
      categories: { expense: ['식비'], income: ['월급'] }, subjects: ['CKA'], children: [],
    } }),
    'POST /api/my-ai/budget': () => ({ data: {} }),
    'POST /api/my-ai/records': ({ body }) => {
      if (failLearning && (body as { module_key: string }).module_key === 'learning') throw new Error('실패');
      return { data: {} };
    },
  });
  const posts = (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path).map((c) => c.body);
  await page.goto('/my-ai');
  const box = page.getByRole('region', { name: '통합 입력' });
  await box.getByLabel('무엇을 기록할까요?').fill('점심 먹음, 어제 CKA 40분, 설계 발표 끝');
  await box.getByRole('button', { name: '기록 나누기' }).click();
  const row = (n: number) => box.getByRole('group', { name: `기록 ${n}`, exact: true });
  await expect(row(2).getByLabel('시간(분)')).toHaveValue('40');

  // 모르는 금액은 비어 있고, 채우기 전에는 아무것도 저장하지 않는다
  await box.getByRole('button', { name: '2건 저장' }).click();
  await expect(row(1)).toContainText('금액을 적으세요.');
  expect(posts('/api/my-ai/records')).toEqual([]);
  await row(1).getByLabel('금액(원)').fill('12000');

  // 나누지 못한 글도 종류를 골라 넣는다
  await box.getByRole('button', { name: '직접 넣기' }).click();
  await row(3).getByLabel('종류').selectOption('career');
  await expect(row(3).getByLabel('제목')).toHaveValue('설계 발표 끝');
  await page.screenshot({ path: test.info().outputPath('quick-entry.png'), fullPage: true });

  await box.getByRole('button', { name: '3건 저장' }).click();
  await expect(box.getByText('2건을 저장했습니다.')).toBeVisible();
  await expect(row(1)).toContainText('어제 CKA 40분');
  await expect(row(1)).toContainText('저장하지 못했습니다.');
  await expect(row(2)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /이번 달 지출 1만 원/ })).toBeVisible();   // 이번 달 지출을 다시 읽는다

  // 다시 누르면 남은 줄만 보낸다
  failLearning = false;
  await box.getByRole('button', { name: '1건 저장' }).click();
  await expect(box.getByRole('link', { name: '학습 보기' })).toBeVisible();
  expect(posts('/api/my-ai/budget')).toEqual([{ record_type: 'expense', category: '식비', amount: 12000, memo: '점심', recorded_at: '2026-12-28' }]);
  expect(posts('/api/my-ai/records')).toHaveLength(3);
  await expect(box.getByLabel('무엇을 기록할까요?')).toHaveValue('');
});

test('통합 입력: 휴대폰 폭에서도 칸이 화면 밖으로 나가지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: ['budget', 'health'].map((module_key) => ({ module_key, is_active: true })) }),
    'POST /api/my-ai/quick-entry/parse': () => ({ data: {
      entries: [
        { module: 'budget', date: '2026-12-28', source: '점심 12,000원', type: 'expense', category: '식비', amount: 12000, memo: '점심' },
        { module: 'health', date: '2026-12-28', source: '저녁에 30분 걷기', weight: 0, sleep: 0, exercise_type: '걷기', exercise_min: 30, memo: '' },
      ],
      skipped: [], more: 0, categories: { expense: [], income: [] }, subjects: [], children: [],
    } }),
  });
  await page.goto('/my-ai');
  await page.getByLabel('무엇을 기록할까요?').fill('점심 12,000원, 저녁에 30분 걷기');
  await page.getByRole('button', { name: '기록 나누기' }).click();
  await expect(page.getByLabel('운동 시간(분)')).toHaveValue('30');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('quick-entry-phone.png'), fullPage: true });
});

test('나만의 AI 홈: 확인할 일을 맨 위에 급한 순서로 보이고, 못 불러온 모듈을 알린다', async ({ page }, info) => {
  let state: 'down' | 'partial' | 'clear' = 'down';
  const numbers = {
    netWorth: { value: 523_000_000, date: '2026-11-30', mom: 1.24 }, goal: { name: '올해', target: 580_000_000, rate: 90.17, achieved: false },
    month: { income: 6_000_000, expense: 2_940_000, saving: 3_060_000, target: 3_500_000, budget: { total: 3_200_000, spent: 2_600_000 } },
  };
  const trends = {
    assets: [470, 474, null, 481, 490, 488, 497, 505, 512, 517, 523].map((v, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, value: v && v * 1_000_000 })),
    budget: [[560, 410], [560, 330], [0, 0], [580, 640], [600, 350], [600, 294]].map(([a, b], i) => ({ month: `2026-${String(i + 7).padStart(2, '0')}`, income: a * 10_000, expense: b * 10_000, balance: (a - b) * 10_000 })),
  };
  const widgets = {
    learning: { minutes: 0, days: 0, before: 160 }, recruit: { interested: 7, fresh: 0 }, career: { year: 9, last: { date: '2026-12-20', title: '아주 긴 발표 제목이 한 줄을 넘으면 잘려서 보인다' } },
    health: { exerciseDays: 2, sleep: 6.8, weight: 70.5 }, news: null, portfolio: { count: 3, value: 12_000_000, profit: 380_000, rate: 3.27 },
  };
  const groups = [
    { kind: 'snapshot_due', total: 1, items: [{ month: '2026-12', last: '2026-11-30', closing: true }] },
    { kind: 'budget_over', total: 1, items: [{ category: '식비', over: 84_000, count: 2 }] },
    { kind: 'record_gap', total: 1, items: [{ module: 'learning', last: '2026-12-18', days: 10 }] },
    { kind: 'recruit_deadline', total: 4, items: [{ id: 'j1', title: '예시회사: 이름이 아주 긴 클라우드 플랫폼 아키텍트 경력 채용 공고', deadline: '2026-12-30', daysLeft: 2 }] },
  ];
  await mockApi(page, {
    'GET /api/my-ai/modules': () => ({ data: ['assets', 'budget', 'learning', 'recruit', 'career', 'health', 'realestate', 'news', 'portfolio'].map((module_key) => ({ module_key, is_active: true })) }),
    'GET /api/my-ai/reports': () => ({ data: [{ id: 'r1', module_key: 'assets', report_type: 'monthly', title: '2026년 11월 자산 리포트', generated_at: '2026-12-01T00:00:00Z' }], total: 1 }),
    'GET /api/my-ai/home': () => {
      if (state === 'down') throw new Error('실패');
      return { data: state === 'clear' ? { groups: [], numbers, trends, widgets, failed: [] } : { groups, numbers, trends, widgets, failed: ['realestate'] } };
    },
  });
  await page.goto('/my-ai');
  // 실패를 '확인할 일이 없다'고 하지 않는다
  await expect(page.getByText('확인할 일을 불러오지 못했습니다')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('지금 확인할 일이 없습니다.')).toHaveCount(0);
  state = 'partial';
  await page.getByRole('button', { name: '다시 시도' }).click();

  const todo = page.getByRole('region', { name: '확인할 일' });
  await expect(todo.getByRole('link')).toHaveText([/마감 2일 전/, /외 3건/, /예산 초과.*식비 8만 원 초과/, /자산 정산/, /학습 기록이 10일째 없습니다/]);
  await expect(todo.getByRole('link', { name: /학습 기록/ })).toHaveAttribute('href', '/my-ai/learning');
  await expect(todo.getByRole('alert')).toContainText('불러오지 못한 모듈: 부동산');
  await expect(page.getByRole('link', { name: /올해 자산 목표 90.2%/ })).toBeVisible();
  const life = page.getByRole('region', { name: '나의 생활 현황' });
  await expect(life.getByRole('link', { name: /투자.*\+3.3%/ })).toHaveAttribute('href', '/my-ai/portfolio');
  await expect(life.getByRole('link', { name: /부동산.*불러오지 못했습니다/ })).toBeVisible();
  await expect(life.getByRole('link', { name: /뉴스 브리핑.*아직 만든 브리핑이 없습니다/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /순자산 추이.*2026년 11월 5.2억 원/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /수입·지출·저축 추이/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('my-home-desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath('my-home-phone.png'), fullPage: true });

  state = 'clear';
  await todo.getByRole('button', { name: '다시 시도' }).click();
  await expect(todo.getByText('지금 확인할 일이 없습니다.')).toBeVisible();
});
