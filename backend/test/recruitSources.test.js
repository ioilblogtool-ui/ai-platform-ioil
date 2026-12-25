// 채용 출처: 사이트 응답을 공고로 바꾸는 규칙. 실제 사이트는 부르지 않는다 (응답은 가상의 값)
const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { SOURCES, companyIn, tossLines } = require('../lib/recruit/sources');

const source = (key) => SOURCES.find((s) => s.key === key);
const reply = (...bodies) => {
  let n = 0;
  return mock.method(globalThis, 'fetch', async () => {
    const body = bodies[Math.min(n++, bodies.length - 1)];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body));
  });
};
afterEach(() => mock.restoreAll());

describe('출처 목록', () => {
  it('key가 겹치지 않고 주소는 https다', () => {
    assert.equal(new Set(SOURCES.map((s) => s.key)).size, SOURCES.length);
    for (const s of SOURCES) assert.match(s.page, /^https:\/\//);
  });
});

describe('제목 앞 회사 이름', () => {
  it('회사 이름만 쓰고 채용 구분은 버린다', () => {
    assert.equal(companyIn('[예시은행] 서버 개발'), '예시은행');
    assert.equal(companyIn('[경력직수시채용] 서버 개발'), null);
    assert.equal(companyIn('서버 개발 [예시은행]'), null);
  });
});

describe('카카오뱅크', () => {
  const notice = (id, end) => ({ recruitNoticeSn: id, recruitNoticeName: `공고 ${id}`, recruitClassName: 'Engineering', receiveEndDatetime: end });
  const page = (list, total = list.length) => ({ paging: { totalPages: 1, totalElements: total }, list });
  it('마감된 공고를 빼고, 마감일이 없으면 남긴다', async () => {
    reply(page([notice(1, '2020-01-01 23:59:59'), notice(2, '2999-01-01 23:59:59'), notice(3, null)]));
    const r = await source('kakaobank').list();
    assert.deepEqual(r.items.map((i) => [i.externalId, i.deadline]), [['2', '2999-01-01'], ['3', null]]);
    assert.equal(r.total, 2);
  });
  it('모두 마감됐으면 0건이 정상이다', async () => {
    reply(page([notice(1, '2020-01-01 23:59:59')]));
    assert.equal((await source('kakaobank').list()).emptyOk, true);
  });
  it('일부만 읽었으면 전체 건수가 읽은 건수보다 크다', async () => {
    reply(page([notice(1, '2999-01-01 23:59:59')], 5));
    const r = await source('kakaobank').list();
    assert.ok(r.total > r.items.length);
  });
});

describe('토스', () => {
  const job = (id, fields) => ({ id, title: ` 개발자 ${id} `, absolute_url: `https://toss.im/career/job-detail?gh_jid=${id}`, location: { name: 'Seoul' }, metadata: Object.entries(fields).map(([k, value]) => ({ id: +k, value })) });
  const [COMPANY, BODY, HIDDEN, DEADLINE] = [4169410003, 4155730003, 5038345003, 11431213003];
  it('숨긴 공고를 빼고 본문은 다시 요청하지 않는다', async () => {
    const fetched = reply({ success: [
      job(1, { [COMPANY]: '예시증권', [BODY]: '# 합류하면 함께할 업무예요\n- 서버를 개발해요', [HIDDEN]: false, [DEADLINE]: '2999-01-01' }),
      job(2, { [COMPANY]: '예시증권', [HIDDEN]: 'true' }),
      job(3, { [DEADLINE]: '' }),
    ] });
    const toss = source('toss');
    const { items, total } = await toss.list();
    assert.deepEqual(items.map((i) => [i.externalId, i.company, i.title, i.location, i.deadline]), [['1', '예시증권', '개발자 1', '서울', '2999-01-01'], ['3', '토스', '개발자 3', '서울', null]]);
    assert.equal(total, 2);
    assert.deepEqual(await toss.detail(items[0]), ['합류하면 함께할 업무예요', '- 서버를 개발해요']);
    await assert.rejects(toss.detail(items[1]), /본문을 찾지 못함/);
    assert.equal(fetched.mock.callCount(), 1);
  });
  it('응답 형식이 바뀌면 실패로 둔다', async () => {
    reply({ error: 'x' });
    await assert.rejects(source('toss').list(), /형식이 바뀜/);
  });
  it('이력서 작성 요령을 본문에서 뺀다', () => {
    assert.deepEqual(tossLines('# 이런 분과 함께하고 싶어요\n- 가\n# 이력서는 이렇게\n- 나\n# 합류 여정\n- 다'), ['이런 분과 함께하고 싶어요', '- 가', '기타 안내', '- 다']);
  });
});

describe('그리팅 채용 페이지', () => {
  const html = (queries) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { dehydratedState: { queries } } } })}</script>`;
  it('회사마다 자기 주소로 공고를 만든다', async () => {
    reply(html([{ queryKey: ['openings'], state: { data: [{ openingId: 7, title: ' 서버 개발자 ', dueDate: '2026-12-31T14:59:59Z', openingJobPosition: { openingJobPositions: [{ jobPositionCareer: { careerFrom: 5 }, workspacePlace: { place: '예시로 1' } }] } }] } }]));
    const { items: [item] } = await source('kakaopay').list();
    assert.deepEqual([item.company, item.title, item.minYears, item.location, item.deadline, item.url], ['카카오페이', '서버 개발자', 5, '예시로 1', '2026-12-31', 'https://careers.kakaopay.com/ko/o/7']);
  });
  it('페이지 구조가 바뀌면 실패로 둔다', async () => {
    reply('<html></html>');
    await assert.rejects(source('kakaopay').list(), /구조가 바뀜/);
  });
});

describe('recruiter.co.kr', () => {
  it('회사가 달라도 한 번에 하나씩 요청한다', async () => {
    let now = 0;
    let most = 0;
    mock.method(globalThis, 'fetch', async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 20));
      now--;
      return new Response(JSON.stringify({ list: [{ positionSn: 1, title: '[경력직채용] 개발', submissionStatus: 'IN_SUBMISSION' }], pagination: { totalPages: 1 } }));
    });
    const [a] = await Promise.all(['nhqv', 'kbank', 'abl'].map((k) => source(k).list()));
    assert.equal(most, 1);
    assert.equal(a.items[0].company, 'NH투자증권');
  });
});
