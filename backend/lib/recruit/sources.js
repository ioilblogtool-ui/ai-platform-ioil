// 각 회사 공식 채용 사이트의 공개 목록과 상세를 읽는다.
// 로그인·차단 우회 없이 익명으로 응답하는 곳만, robots.txt가 허용한 경로만 넣는다. 한 사이트에는 한 번에 하나씩 요청한다.
//   list()   → { total, items: [{ externalId, company, title, category, location, employment, careerText, minYears?, deadline, url }] }
//   detail() → 본문 줄 배열. null이면 목록만 읽는 출처
const { toLines, between, decode } = require('./text');

const UA = 'personal-job-radar/1.0';
const PAGE_DELAY_MS = 700;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, opt = {}) {
  const res = await fetch(url, { ...opt, headers: { 'User-Agent': UA, ...opt.headers }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { httpStatus: res.status });
  return res;
}
const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' }, body: new URLSearchParams(o).toString() });
const kstDate = (d) => new Date(new Date(d).getTime() + 9 * 3600e3).toISOString().slice(0, 10);
function enDate(s) {
  const d = new Date(`${String(s).replace(/\(.*\)/, '')} UTC`);
  if (isNaN(d)) throw new Error(`날짜 형식을 읽지 못함: ${s}`);
  return d.toISOString().slice(0, 10);
}
function nextData(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('페이지 구조가 바뀜(__NEXT_DATA__ 없음)');
  return JSON.parse(m[1]).props.pageProps.dehydratedState.queries;
}
const plain = (s) => String(s || '').split('\n').flatMap(toLines);
function need(lines) {
  if (!lines?.length) throw new Error('상세 본문을 찾지 못함');
  return lines;
}
const ymd = (s) => (/^\d{8}$/.test(s || '') ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : null);

const SOURCES = [
  {
    key: 'sk', name: 'SK그룹', page: 'https://www.skcareers.com/Recruit',
    async list() {
      const j = await (await get('https://www.skcareers.com/Recruit/GetRecruitList', form({ sort: 1, searchText: '', corpCode: '', jobRole: '', recruitType: '', workingType: '', workingRegion: '' }))).json();
      return { total: j.totalCount, items: j.list.map((x) => ({
        externalId: String(x.noticeID), company: x.corpName, title: x.title.trim(), category: x.jobRole, location: x.workingArea,
        employment: x.workingType, careerText: x.recruitType, deadline: enDate(x.end), url: `https://www.skcareers.com/Recruit/Detail/${x.noticeID}`,
      })) };
    },
    async detail(p) { return need(between(toLines(await (await get(p.url)).text()), /^About the job/, /^같은 회사 공고|^비슷한 직무 공고/)); },
  },
  {
    key: 'cj', name: 'CJ그룹', page: 'https://recruit.cj.net/recruit/ko/recruit/recruit/list.fo',
    async list() {
      const j = await (await get('https://recruit.cj.net/recruit/ko/recruit/recruit/searchNewGonggoList.fo', form({ pageVal: 1, pageIndex: 500, orderDesc: 1, sch_title: '', arrGubun: '', arrRecBu: '', arrRecJob: '', arrRecArea: '', schArea: 'N' }))).json();
      const l = j.ds_newRecruitList;
      return { total: l[0]?.tot_cnt ?? 0, items: l.map((x) => ({
        externalId: String(x.zz_jo_num), company: x.compnm, title: toLines(x.zz_title).join(' '), category: x.job_cd_nm, location: x.location_cd_nm,
        employment: '', careerText: '', deadline: x.zz_till_hire === 'Y' || !x.zz_end_dt_str ? null : x.zz_end_dt_str.replaceAll('.', '-'),
        url: `https://recruit.cj.net/recruit/ko/recruit/recruit/${x.zz_gbn === 'G' ? 'detail.fo?' : 'bestDetail.fo?direct=N&'}zz_jo_num=${encodeURIComponent(x.zz_jo_num)}`,
      })) };
    },
    async detail(p) { return need(between(toLines(await (await get(p.url)).text()), /^LOGIN$/, /^목록가기|^지원하기/)); },
  },
  {
    key: 'hyundai', name: '현대자동차', page: 'https://talent.hyundai.com/apply/applyList.hc',
    async list() {
      const all = [];
      let total = 0;
      for (let page = 1; page <= 20; page++) {
        const j = await (await get(`https://talent.hyundai.com/api/rec/AP-HM-FO-02700?hgrCd=1&lang=ko&page=${page}&pageblock=100&searchFieldList=&searchOccupList=&searchPlaceList=&searchSectorList=&searchText=&jdSec=&srcOrd=`)).json();
        total = j.data.listCnt;
        all.push(...j.data.list);
        if (all.length >= total || !j.data.list.length) break;
        await sleep(PAGE_DELAY_MS);
      }
      return { total, items: all.map((x) => ({
        externalId: `${x.recuYy}-${x.recuType}-${x.recuCls}`, company: '현대자동차', title: x.recuNoticeNm.trim(), category: `${x.secCodeNm}/${x.fldCodeNm}`,
        location: x.workPlaceCodeNm, employment: x.channelCodeNm, careerText: x.channelCodeNm, deadline: ymd(x.applyEndDt),
        url: `https://talent.hyundai.com/apply/applyView.hc?recuYy=${x.recuYy}&recuType=${x.recuType}&recuCls=${x.recuCls}`,
      })) };
    },
    detail: null, // 상세는 익명 요청을 거부한다
  },
  greeting('autoever', '현대오토에버', 'https://career.hyundai-autoever.com/ko/apply'),
  {
    key: 'samsung', name: '삼성그룹', page: 'https://www.samsungcareers.com/hr/',
    async list() {
      const all = [];
      for (let page = 1, max = 1; page <= max && page <= 30; page++) {
        const html = await (await get('https://www.samsungcareers.com/hr/list.data', form({ currentPageNo: page, intNo: 0, strVal: '', strTxt: '', strKey: '', strOrderBy: '', strEntity: '' }))).text();
        max = +(html.match(/class="divCnt"[^>]*data-max="(\d+)"/)?.[1] || 1);
        for (const li of html.split('<li>').slice(1)) {
          const seq = li.match(/<a [^>]*data-value="([\d,]+)"/)?.[1]?.replace(/,/g, '');
          if (!seq) continue;
          const txt = (re) => toLines(li.match(re)?.[1] || '').join(' ');
          const period = li.match(/(\d{4})\.(\d{2})\.(\d{2})\s*~\s*(\d{4})\.(\d{2})\.(\d{2})/);
          const flags = [...li.matchAll(/class="flag grey">([^<]*)</g)].map((m) => m[1].trim()).filter(Boolean);
          all.push({
            externalId: seq, company: txt(/class="company">([\s\S]*?)<\/p>/), title: txt(/class="title">([\s\S]*?)<\/h3>/), category: flags.join(', '),
            location: '', employment: '', careerText: txt(/class="info">\s*<span>([\s\S]*?)<\/span>/),
            deadline: period ? `${period[4]}-${period[5]}-${period[6]}` : null, url: `https://www.samsungcareers.com/hr/?no=${seq}`,
          });
        }
        if (page < max) await sleep(PAGE_DELAY_MS);
      }
      return { total: all.length, items: all };
    },
    async detail(p) {
      const d = (await (await get(`https://www.samsungcareers.com/recruit/detail.data?seqno=${p.externalId}`, { headers: { 'X-Requested-With': 'XMLHttpRequest' } })).json()).data;
      const r = d?.result || {};
      const lines = [];
      for (const it of d?.items || []) lines.push(`[${it.titleKr || ''}]`, '담당업무', ...plain(it.taskKr), '자격요건', ...plain(it.qlfctKr), '우대사항', ...plain(it.favorKr), ...(it.workPlaceKr ? [`근무지: ${it.workPlaceKr}`] : []));
      lines.push('지원자격', ...plain(r.qlfctKr), ...plain(r.etcKr));
      const text = lines.filter(Boolean);
      return need(text.length > 3 ? text : null);
    },
  },
  {
    // robots.txt가 /v1/ 가운데 apply_list만 허용하므로 목록만 읽는다
    key: 'hdec', name: '현대건설', page: 'https://recruit.hdec.co.kr/#/',
    async list() {
      const j = await (await get('https://recruit.hdec.co.kr/v1/apply_list/search01?reClass=&reDtlClass=')).json();
      if (!j.success) throw new Error('목록 응답 실패');
      const l = j.response.filter((x) => x.STATUS_CD === 'A');
      return { total: l.length, items: l.map((x) => ({
        externalId: String(x.RE_NO), company: '현대건설', title: decode(x.TITLE).trim(),
        category: [x.RE_DTL_CLASS_NM, decode(x.JOB_SRC_KEYWORD || '').replace(/#/g, '')].filter(Boolean).join(' / '),
        location: decode(x.LOC_SRC_KEYWORD || '').replace(/#/g, '').trim(), employment: '', careerText: x.RE_CLASS_NM,
        deadline: x.RCP_END_YMD ? x.RCP_END_YMD.replaceAll('.', '-') : null, url: `https://recruit.hdec.co.kr/#/Recruit/${x.RE_NO}`,
      })) };
    },
    detail: null,
  },
  {
    key: 'hanwha', name: '한화그룹', page: 'https://www.hanwhain.com/portal/apply/recruit',
    async list() {
      const all = [];
      let total = 0;
      for (let page = 0; page < 10; page++) {
        const d = await getHanwha('search-rcrt', { page, size: 100, langCd: 'ko' });
        if (!Array.isArray(d.list)) throw new Error('목록 응답 형식이 바뀜');
        total = d.totalCount;
        all.push(...d.list);
        if (!d.hasNext) break;
        await sleep(PAGE_DELAY_MS);
      }
      return { total, items: all.map((x) => ({
        externalId: String(x.rtSeq), company: x.sdNm.replace(/\(주\)/g, '').trim(), title: x.rtNm.replace(/\s+/g, ' ').trim(), category: '',
        location: (x.tagList || []).map((g) => g.rttgNm).join(', '), employment: '', careerText: '',
        deadline: x.rtAcptEndDttm ? x.rtAcptEndDttm.slice(0, 10).replaceAll('.', '-') : null, url: `https://www.hanwhain.com/portal/apply/recruit/detail?rtSeq=${x.rtSeq}`,
      })) };
    },
    async detail(p) {
      const { item } = await getHanwha('get-rcrt', { rtSeq: Number(p.externalId), hidnKey: null, langCd: 'ko' });
      const lines = toLines(item.rtMdeCont); // 직접 꾸민 본문. 이미지뿐인 공고가 많다
      for (const u of item.unitDt || []) if (u.ruDtlJob?.trim()) lines.push(`[${u.ruNm}]`, '담당업무', ...plain(u.ruDtlJob), ...(u.ruWorkpl ? [`근무지: ${plain(u.ruWorkpl).join(' ')}`] : []));
      need(lines);
      return item.rtExmQlf ? [...lines, '지원자격', ...plain(item.rtExmQlf)] : lines;
    },
  },
  {
    key: 'lotte', name: '롯데그룹', page: 'https://recruit.lotte.co.kr/apply/announcement',
    async list() {
      const html = await (await get('https://recruit.lotte.co.kr/apply/announcement')).text();
      const total = toLines(html).map((l) => l.match(/^(?:선택됨)?전체 ?\((\d+)\)$/)?.[1]).find(Boolean);
      if (!total) throw new Error('페이지 구조가 바뀜(전체 건수 없음)');
      const items = html.split('<div class="job-card-group">').slice(1).flatMap((card) => {
        const txt = (re) => toLines(card.match(re)?.[1]).join(' ');
        const id = card.match(/href="\/apply\/announcement\/detail\/(\d+)"/)?.[1];
        const end = txt(/class="date">([\s\S]*?)<\/p>/).match(/~\s*(\d{4})\.(\d{2})\.(\d{2})/);
        return id ? [{
          externalId: id, company: txt(/class="cmp-name">([\s\S]*?)<\/div>/), title: txt(/class="card-tit">([\s\S]*?)<\/div>/), category: '', location: '', employment: '',
          careerText: txt(/class="ico-bage-anncmtype">([\s\S]*?)<\/span>/), deadline: end ? end.slice(1).join('-') : null, url: `https://recruit.lotte.co.kr/apply/announcement/detail/${id}`,
        }] : [];
      });
      return { total: +total, emptyOk: total === '0', items };
    },
    async detail(p) { return need(between(toLines(jobTables(await (await get(p.url)).text())), /^접수중/, /^관련 채용공고/)); },
  },
  // 같은 채용 시스템(recruiter.co.kr)의 공개 API. 로그인 없이 응답하는 회사만 넣는다
  recruiter('hi', '현대해상', 'hi.recruiter.co.kr'),
  recruiter('kbinsure', 'KB손해보험', 'kbinsure.recruiter.co.kr'),
  recruiter('shinhanlife', '신한라이프', 'shinhan-life.recruiter.co.kr'),
  recruiter('dbgroup', 'DB그룹', 'dbgroup.recruiter.co.kr'),
  recruiter('hyundaicard', '현대카드·현대커머셜', 'careerhyundai.recruiter.co.kr'),
  recruiter('meritzcapital', '메리츠캐피탈', 'meritzcapital.recruiter.co.kr'),
  recruiter('bnkcapital', 'BNK캐피탈', 'bnkcapital.recruiter.co.kr'),
  recruiter('kbank', '케이뱅크', 'kbank.recruiter.co.kr'),
  recruiter('shinhanbank', '신한은행', 'shinhan.recruiter.co.kr'),
  recruiter('busanbank', '부산은행', 'busanbank.recruiter.co.kr'),
  recruiter('jbbank', '전북은행', 'jbbank.recruiter.co.kr'),
  recruiter('bnksys', 'BNK시스템', 'bnksys.recruiter.co.kr'),
  recruiter('nhqv', 'NH투자증권', 'nhqv.recruiter.co.kr'),
  recruiter('kdblife', 'KDB생명', 'kdblife.recruiter.co.kr'),
  recruiter('abl', 'ABL생명', 'abl.recruiter.co.kr'),
  recruiter('lotteins', '롯데손해보험', 'lotteins.recruiter.co.kr'),
  greeting('kakaopay', '카카오페이', 'https://careers.kakaopay.com/ko/main'),
  greeting('kakaopayins', '카카오페이손해보험', 'https://career.kakaopayinscorp.co.kr/ko/intro'),
  {
    key: 'kakaobank', name: '카카오뱅크', page: 'https://recruit.kakaobank.com/jobs',
    async list() {
      const all = [];
      let total = 0;
      for (let page = 1, pages = 1; page <= pages && page <= 20; page++) {
        const j = await (await get('https://recruit.kakaobank.com/api/notices/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pageNumber: page, pageSize: 20 }) })).json();
        ({ totalPages: pages, totalElements: total } = j.paging);
        all.push(...j.list);
        if (page < pages) await sleep(PAGE_DELAY_MS);
      }
      // 마감된 공고까지 돌려준다. 다 읽었는데 접수 중이 없으면 0건이 정상이다
      const today = kstDate(Date.now());
      const open = all.filter((x) => !x.receiveEndDatetime || x.receiveEndDatetime.slice(0, 10) >= today);
      return { total: open.length + Math.max(0, total - all.length), emptyOk: all.length > 0 && all.length >= total, items: open.map((x) => ({
        externalId: String(x.recruitNoticeSn), company: '카카오뱅크', title: x.recruitNoticeName.trim(), category: x.recruitClassName, location: '',
        employment: '', careerText: '', deadline: x.receiveEndDatetime?.slice(0, 10) ?? null, url: `https://recruit.kakaobank.com/jobs/${x.recruitNoticeSn}`,
      })) };
    },
    async detail(p) { return need(toLines((await (await get(`https://recruit.kakaobank.com/api/notices/${p.externalId}`)).json()).contents)); },
  },
  toss(),
];

/** 한화인 화면이 로그인 없이 부르는 공개 API */
async function getHanwha(path, body) {
  const j = await (await get(`https://hwadm.hanwhain.com/new-backend/portal/api/rcRecruit/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  if (!j.success || !j.data) throw new Error('응답 실패');
  return j.data;
}

/** 모집부문 표(직무·주요업무·자격요건·근무지)를 칸 제목 → 내용 순서로 푼다. 그대로 두면 칸 제목이 한데 모여 업무와 자격이 섞인다 */
function jobTables(html) {
  return html.replace(/<table\b(?:(?!<table\b)[\s\S])*?<\/table>/gi, (table) => {
    const grid = [];
    [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].forEach(([, tr], y) => {
      grid[y] ||= [];
      let x = 0;
      for (const [, attrs, cell] of tr.matchAll(/<t[hd]\b([^>]*)>([\s\S]*?)<\/t[hd]>/gi)) {
        const span = (name) => Math.min(50, +(attrs.match(new RegExp(`${name}="?(\\d+)`, 'i'))?.[1] || 1) || 1);
        while (grid[y][x]) x++;
        for (let dy = 0; dy < span('rowspan'); dy++) for (let dx = 0; dx < span('colspan'); dx++) (grid[y + dy] ||= [])[x + dx] = { cell, first: !dy && !dx };
      }
    });
    const heads = (grid[0] || []).map((c) => toLines(c?.cell).join(' '));
    if (!heads.some((h) => /업무/.test(h)) || !heads.some((h) => /자격/.test(h))) return table;
    return grid.slice(1).map((row) => heads.map((h, x) => {
      const c = row[x];
      if (!c?.first) return '';
      if (/근무지|location/i.test(h)) return `<p>근무지: ${toLines(c.cell).join(' ')}</p>`;
      return `<p>${/자격/.test(h) ? '자격요건' : /업무/.test(h) ? '주요업무' : '기타 안내'}</p><p>${c.cell}</p>`;
    }).join('')).join('');
  });
}

// 토스 채용 화면이 쓰는 공개 목록. 계열사(토스뱅크·토스증권 등) 공고와 본문이 한 응답에 모두 들어 있다
const TOSS = { employment: 4112432003, company: 4169410003, category: 51060902003, subCategory: 51382465003, body: 4155730003, hidden: 5038345003, deadline: 11431213003 };
function toss() {
  let bodies = new Map(); // 상세를 다시 요청하지 않게 목록에서 받은 본문을 둔다
  return {
    key: 'toss', name: '토스', page: 'https://toss.im/career/jobs',
    async list() {
      const j = await (await get('https://api-public.toss.im/api/v3/ipd-eggnog/career/jobs')).json();
      if (!Array.isArray(j.success)) throw new Error('목록 응답 형식이 바뀜');
      const all = j.success.map((x) => ({ x, field: (id) => x.metadata.find((m) => m.id === id)?.value ?? '' }));
      const open = all.filter((r) => String(r.field(TOSS.hidden)) !== 'true'); // 회사가 채용 화면에서 숨긴 공고
      bodies = new Map(open.map((r) => [String(r.x.id), tossLines(r.field(TOSS.body))]));
      return { total: open.length, items: open.map(({ x, field }) => ({
        externalId: String(x.id), company: field(TOSS.company) || '토스', title: x.title.trim(),
        category: [field(TOSS.category), field(TOSS.subCategory)].filter(Boolean).join('/'), location: x.location?.name === 'Seoul' ? '서울' : x.location?.name,
        employment: field(TOSS.employment), careerText: '', deadline: field(TOSS.deadline) || null, url: x.absolute_url,
      })) };
    },
    async detail(p) { return need(bodies.get(p.externalId)); },
  };
}
/** 토스 본문(Markdown) → 줄. 이력서 작성 요령은 자격요건으로 읽히지 않게 뺀다 */
function tossLines(body) {
  const out = [];
  let skip = false;
  for (const line of plain(body)) {
    const heading = line.match(/^#+\s*(.+)$/)?.[1];
    if (heading) skip = /이력서/.test(heading);
    if (skip) continue;
    if (!heading) out.push(line);
    else out.push(/업무|함께하고 싶|이런 분|우대/.test(heading) ? heading : '기타 안내');
  }
  return out;
}

// 같은 채용 시스템(그리팅)의 공개 페이지. 목록과 상세가 페이지 안 데이터로 들어 있다
function greeting(key, name, page) {
  const { origin } = new URL(page);
  return {
    key, name, page,
    async list() {
      const l = nextData(await (await get(page)).text()).find((q) => q.queryKey[0] === 'openings').state.data;
      return { total: l.length, items: l.map((x) => {
        const ps = x.openingJobPosition?.openingJobPositions || [];
        return {
          externalId: String(x.openingId), company: name, title: x.title.trim(), category: ps[0]?.workspaceOccupation?.occupation,
          location: [...new Set(ps.map((q) => q.workspacePlace?.place).filter(Boolean))].join(' / '),
          employment: ps[0]?.jobPositionEmployment?.employmentType, careerText: '', minYears: ps[0]?.jobPositionCareer?.careerFrom ?? null,
          deadline: x.dueDate ? kstDate(x.dueDate) : null, url: `${origin}/ko/o/${x.openingId}`,
        };
      }) };
    },
    async detail(p) { return need(toLines(nextData(await (await get(p.url)).text()).find((q) => q.queryKey[1] === 'getOpeningById').state.data.data.openingsInfo.detail)); },
  };
}

/** 제목 앞 [회사 이름]. [경력직 채용]처럼 회사가 아닌 말은 버린다 */
function companyIn(title) {
  const tag = title.match(/^\[([^\]]+)\]/)?.[1];
  return tag && !/채용|모집|경력|신입|인턴|계약|정규|수시|상시/.test(tag) ? tag : null;
}

// recruiter.co.kr은 여러 회사가 한 서버를 쓰므로 회사가 달라도 한 번에 하나씩 요청한다
let recruiterTurn = Promise.resolve();
function getRecruiter(url, opt) {
  const res = recruiterTurn.then(() => get(url, opt));
  recruiterTurn = res.catch(() => {}).then(() => sleep(300));
  return res;
}
function recruiter(key, name, host) {
  const api = 'https://api-recruiter.recruiter.co.kr/position';
  const career = { NEW: '신입', CAREER: '경력', NEW_CAREER: '신입/경력', IRRELEVANT: '경력무관' };
  return {
    key, name, page: `https://${host}/career/recruit`,
    async list() {
      const all = [];
      for (let page = 1, pages = 1; page <= pages && page <= 10; page++) {
        const body = { pageableRq: { page, size: 100, sort: ['JOBFLEX_SORT'] }, filter: { keyword: '', tagSnList: [], jobGroupSnList: [], careerTypeList: [], regionSnList: [], submissionStatusList: [], openStatusList: [], resumeLanguageTypeList: [] } };
        const j = await (await getRecruiter(`${api}/v1/jobflex`, { method: 'POST', headers: { prefix: host, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })).json();
        if (!Array.isArray(j.list)) throw new Error('목록 응답 형식이 바뀜');
        pages = j.pagination?.totalPages || 1;
        all.push(...j.list);
        if (page < pages) await sleep(PAGE_DELAY_MS);
      }
      const open = all.filter((x) => x.submissionStatus === 'IN_SUBMISSION');
      // 지난 공고까지 돌려주므로, 접수 중이 0건이어도 전체가 있으면 정상이다
      return { total: open.length, emptyOk: all.length > 0, items: open.map((x) => {
        const title = String(x.title || '').replace(/\s+/g, ' ').trim();
        return {
          externalId: String(x.positionSn), company: companyIn(title) || name, title,
          category: (x.tagList || []).map((t) => t.tagName).join(', '), location: '', employment: '', careerText: career[x.careerType] || '',
          deadline: x.endDateTime ? x.endDateTime.slice(0, 10) : null, url: `https://${host}/career/jobs/${x.positionSn}`,
        };
      }) };
    },
    async detail(p) {
      const d = await (await getRecruiter(`${api}/v2/jobflex/${p.externalId}`, { headers: { prefix: host, Accept: 'application/json' } })).json();
      const text = need(/</.test(d.jobDescription || '') ? toLines(d.jobDescription) : plain(d.jobDescription)); // 본문이 이미지뿐이면 실패로 둔다
      return [...text, ...(d.tagList?.length ? [`직무 태그: ${d.tagList.map((t) => t.tagName).join(', ')}`] : [])];
    },
  };
}

module.exports = { SOURCES, sleep, enDate, companyIn, tossLines, jobTables };
