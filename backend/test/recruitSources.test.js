// 채용 출처: 사이트 응답을 공고로 바꾸는 규칙. 실제 사이트는 부르지 않는다 (응답은 가상의 값)
const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { SOURCES, companyIn, tossLines, jobTables } = require('../lib/recruit/sources');
const { toLines } = require('../lib/recruit/text');
const { sections } = require('../lib/recruit/judge');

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

describe('한화그룹', () => {
  const ok = (data) => ({ success: true, data });
  const job = (rtSeq, sdNm, over = {}) => ({ rtSeq, sdNm, rtNm: `[${sdNm}]  서버 개발`, rtAcptEndDttm: '2999.01.04 15:00', tagList: [], ...over });
  const detail = async (item) => { reply(ok({ item })); return source('hanwha').detail({ externalId: '1' }); };
  it('여러 쪽을 이어 읽고 회사 이름의 (주)를 뺀다', async () => {
    reply(ok({ list: [job(1, '예시오션(주)', { tagList: [{ rttgNm: '서울' }] })], totalCount: 2, hasNext: true }), ok({ list: [job(2, '(주)예시 글로벌부문')], totalCount: 2, hasNext: false }));
    const { total, items } = await source('hanwha').list();
    assert.equal(total, 2);
    assert.deepEqual(items.map((i) => [i.externalId, i.company, i.title, i.location, i.deadline]), [['1', '예시오션', '[예시오션(주)] 서버 개발', '서울', '2999-01-04'], ['2', '예시 글로벌부문', '[(주)예시 글로벌부문] 서버 개발', '', '2999-01-04']]);
    assert.equal(items[0].url, 'https://www.hanwhain.com/portal/apply/recruit/detail?rtSeq=1');
  });
  it('모집단위마다 업무와 근무지를 읽는다', async () => {
    const lines = await detail({ rtMdeCont: null, rtExmQlf: '- 병역필', unitDt: [{ ruNm: '서버', ruDtlJob: '- API 개발\r\n\n[우대사항]\n- 금융 경험', ruWorkpl: '서울\n여의도' }] });
    assert.deepEqual(lines, ['[서버]', '담당업무', '- API 개발', '[우대사항]', '- 금융 경험', '근무지: 서울 여의도', '지원자격', '- 병역필']);
  });
  it('본문이 이미지뿐이면 실패로 둔다', async () => {
    await assert.rejects(detail({ rtMdeCont: '<p><img src="a.png"></p>', rtExmQlf: '- 병역필', unitDt: [{ ruNm: '서버', ruDtlJob: null }] }), /본문을 찾지 못함/);
  });
  it('응답 형식이 바뀌면 실패로 둔다', async () => {
    reply(ok({}));
    await assert.rejects(source('hanwha').list(), /형식이 바뀜/);
  });
});

describe('롯데그룹', () => {
  const card = (id) => `<div class="job-card-group"><p class="bage-group"><span class="ico-bage-anncmtype">경력</span></p><div class="cmp-name">예시마트</div>
    <div class="card-tit"><a href="/apply/announcement/detail/${id}">서버 개발 &amp; 운영</a></div><p class="date">2026.12.15 ~ 2999.01.06</p></div>`;
  it('카드에서 공고를 읽는다', async () => {
    reply(`<ul><li><span class="hide-txt">선택됨</span>전체(3)</li></ul>${card(1)}${card(2)}`);
    const { total, items } = await source('lotte').list();
    assert.equal(total, 3);
    assert.deepEqual(items[0], { externalId: '1', company: '예시마트', title: '서버 개발 & 운영', category: '', location: '', employment: '', careerText: '경력', deadline: '2999-01-06', url: 'https://recruit.lotte.co.kr/apply/announcement/detail/1' });
    assert.equal(items.length, 2);
  });
  it('전체 0건은 정상이고, 전체 건수가 없으면 실패다', async () => {
    reply('<li><span class="hide-txt">선택됨</span>전체(0)</li>');
    assert.deepEqual(await source('lotte').list(), { total: 0, emptyOk: true, items: [] });
    reply('<html>오류</html>');
    await assert.rejects(source('lotte').list(), /구조가 바뀜/);
  });
  const table = `<table><tr><th>모집직무</th><th>주요업무</th><th>자격요건 및<br>우대사항</th><th>근무지</th></tr>
    <tr><td>개발</td><td>- 서버 개발</td><td>- 경력 3년 이상<br>[우대사항]<br>- 자격증</td><td rowspan="2">서울<br>송파구</td></tr>
    <tr><td>운영</td><td>- 서버 운영</td><td>- 경력 5년 이상</td></tr></table>`;
  it('모집부문 표를 업무·자격·우대로 나눈다 (합친 칸 포함)', () => {
    const lines = toLines(jobTables(table));
    const s = sections(lines);
    assert.deepEqual([s.duty, s.require, s.prefer], [['- 서버 개발', '- 서버 운영'], ['- 경력 3년 이상', '- 경력 5년 이상'], ['- 자격증']]);
    assert.deepEqual(lines.filter((l) => /^근무지/.test(l)), ['근무지: 서울 송파구']);
  });
  it('다른 표는 그대로 둔다', () => {
    const other = '<table><tr><th>전형</th><th>일정</th></tr><tr><td>서류</td><td>1월</td></tr></table>';
    assert.equal(jobTables(other), other);
  });
  it('상세는 공고 본문만 읽는다', async () => {
    reply(`<p>메뉴</p><p>접수중</p>${table}<p>관련 채용공고</p><p>바닥글</p>`);
    const lines = await source('lotte').detail({ url: 'https://recruit.lotte.co.kr/x' });
    assert.ok(lines.includes('- 서버 개발') && !lines.includes('메뉴') && !lines.includes('바닥글'));
  });
});
