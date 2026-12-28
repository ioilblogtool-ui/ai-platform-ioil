// 커리어 이력: 기간 계산, Markdown 읽기와 내보내기. 회사·프로젝트는 모두 가상이다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countMonths, coverage, gaps, isLate, linesOf, mainTechs, missingOf, showMonths, showPeriod, sortGoals, techsOf, timeline } from '../../lib/my-ai/career.ts';
import { careerMarkdown, compareImport, leakedNames, parseCareer, readPeriod } from '../../lib/my-ai/career-markdown.ts';

const SAMPLE = `# 경력기술서
> 연봉: 1,234만원

## 인적사항
| 항목 | 내용 |
| --- | --- |
| 휴대폰 | 010-0000-0000 |

## 경력 요약
| 기간 | 회사 | 직급/파트 |
| --- | --- | --- |
| 2021.04 ~ 재직중 | 가상상점 | 개발팀 과장 |

## 상세 경력

### 1. 가상상점 (2021.04 ~ 재직 중) — 상품개발팀 과장(개발3팀)

주문 서비스를 만들고 운영한다.

> 입사 시 연봉: 9,999만원

#### 1-1. 주문 API/Admin 개편 (2023.08 ~ 2024.08)

**개요**: 주문 구조를 바꾼다.

**담당 업무**
- API/Admin 설계 / 개발
- 배포 자동화(빌드 / 배포)

**주요 성과**: 응답 3초 → 1초 / 장애 없이 전환

**기술**: Java 21, Kafka(발행, 소비), Redis, java 21

#### 1-2. 통계 (2026.03 ~ )

**담당 업무**: 수집 / 집계
**관련 링크**
- 사내 문서

### 2. 예시은행 (2017.02 ~ 2019.04, 2년 3개월) — 서비스팀 사원

| 기간 | 프로젝트 | 내용 | 개발환경 |
| --- | --- | --- | --- |
| 2019.01~04 | 화면 개편 | 분석 및 개발 | Spring 3.2, JSP |
| 2017.11~2018.03 | 커뮤니티 | 웹 개발 | Node.js |
| 미정 | 기간 없음 | 개발 | - |

## 학력·자격증

| 구분 | 내용 |
| --- | --- |
| 학력 | 가상대학교 전자공학과 졸업 (2010.03~2016.02) |
| 자격증 | 가상기사 (2016.05, 가상공단) |
| 병역 | 군필 2012.04~2014.01 |
`;

const parsed = parseCareer(SAMPLE);
const career = (p = parsed) => {
  const employments = p.employments.map(({ projects: _p, ...e }, i) => ({ ...e, id: `e${i}` }));
  return {
    profile: { headline: '', goal: '', stages: [], stage: '' }, goals: [], employments,
    projects: p.employments.flatMap((e, i) => e.projects.map((x, j) => ({ ...x, id: `p${i}${j}`, employment_id: `e${i}` }))),
    credentials: p.credentials.map((c, i) => ({ ...c, id: `c${i}` })),
  };
};

describe('기간', () => {
  it('여러 표기를 읽고, 잘못된 달과 거꾸로 된 기간은 읽지 않는다', () => {
    const read = (t) => { const p = readPeriod(t); return p && [p.start_month, p.end_month]; };
    assert.deepEqual(read('2019.01~04'), ['2019-01', '2019-04']);
    assert.deepEqual(read('2019.05 ~ 2021.03, 1년 11개월'), ['2019-05', '2021-03']);
    assert.deepEqual(read('2021년 4월 ~ 현재'), ['2021-04', null]);
    assert.deepEqual(read('2026.03 ~ '), ['2026-03', null]);
    for (const bad of ['2019.13 ~ 2020.01', '2021.03 ~ 2019.05', '2019년', '경력 10년']) assert.equal(read(bad), null, bad);
  });
  it('겹친 달은 한 번만 세고 빈 기간은 빼며, 앞날은 세지 않는다', () => {
    assert.equal(countMonths([{ start_month: '2020-01', end_month: '2020-12' }, { start_month: '2020-12', end_month: '2021-01' }], '2026-12'), 13);
    assert.equal(countMonths([{ start_month: '2020-01', end_month: '2020-01' }, { start_month: '2026-11', end_month: null }], '2026-12'), 3);
    assert.equal(countMonths([{ start_month: '2027-01', end_month: null }], '2026-12'), 0);
    assert.deepEqual([0, 5, 12, 119].map(showMonths), ['0개월', '5개월', '1년', '9년 11개월']);
    assert.equal(showPeriod('2020-01', null), '2020.01 ~ 현재');
  });
});

describe('Markdown 읽기', () => {
  it('회사와 프로젝트를 나누고, 요약 표를 중복으로 넣지 않는다', () => {
    assert.deepEqual(parsed.employments.map((e) => [e.company, e.department, e.position, e.start_month, e.end_month, e.projects.map((p) => p.name)]), [
      ['가상상점', '상품개발팀', '과장(개발3팀)', '2021-04', null, ['주문 API/Admin 개편', '통계']],
      ['예시은행', '서비스팀', '사원', '2017-02', '2019-04', ['화면 개편', '커뮤니티']],
    ]);
    assert.equal(parsed.employments[0].summary, '주문 서비스를 만들고 운영한다.');
  });
  it('담당 업무·성과·기술을 제자리에 넣는다', () => {
    const [p, stats] = parsed.employments[0].projects;
    assert.equal(p.overview, '주문 구조를 바꾼다.');
    assert.deepEqual(p.duties, ['API/Admin 설계 / 개발', '배포 자동화(빌드 / 배포)']);
    assert.deepEqual(p.outcomes, ['응답 3초 → 1초', '장애 없이 전환']);
    assert.deepEqual(p.techs, ['Java 21', 'Kafka(발행, 소비)', 'Redis']);
    assert.deepEqual([stats.duties, stats.end_month], [['수집', '집계'], null]);
    assert.deepEqual(parsed.employments[1].projects[0].techs, ['Spring 3.2', 'JSP']);
  });
  it('연봉과 인적사항은 어디에도 넣지 않는다', () => {
    const all = JSON.stringify(parsed);
    for (const secret of ['1,234', '9,999', '010-0000']) assert.ok(!all.includes(secret), secret);
    const inline = parseCareer('### 가상상점 (2020.01 ~ 2020.02)\n계약연봉은 7,777만원이다');
    assert.ok(!JSON.stringify(inline).includes('7,777'));
    assert.equal(inline.skipped.length, 1);
  });
  it('읽지 못한 줄은 이유와 함께 남긴다', () => {
    assert.deepEqual(parsed.skipped.map((s) => s.text.split(' | ')[0]), ['관련 링크', '사내 문서', '미정', '병역']);
  });
  it('학력과 자격증을 읽는다', () => {
    assert.deepEqual(parsed.credentials.map((c) => [c.kind, c.name, c.issuer, c.start_month, c.end_month]), [
      ['education', '가상대학교 전자공학과 졸업', '', '2010-03', '2016-02'], ['certificate', '가상기사', '가상공단', null, '2016-05'],
    ]);
  });
  it('상세 경력이 없으면 요약 표를 쓰고, 관계없는 글이면 비어 있다', () => {
    const only = parseCareer('| 기간 | 회사 | 직급 |\n|---|---|---|\n| 2020.01 ~ 2021.02 | 가상상점 | 개발팀 대리 |');
    assert.deepEqual(only.employments.map((e) => [e.company, e.department, e.position]), [['가상상점', '개발팀', '대리']]);
    assert.deepEqual(parseCareer('오늘은 비가 왔다.\n- 우산'), { employments: [], credentials: [], skipped: [] });
  });
});

describe('있는 이력과 견주기', () => {
  it('같은 회사·프로젝트를 찾아 다시 넣지 않게 한다', () => {
    const mine = career();
    mine.projects.pop();
    const result = compareImport(parsed, mine);
    assert.deepEqual(result.employments, [{ existingId: 'e0', projects: [true, true] }, { existingId: 'e1', projects: [true, false] }]);
    assert.deepEqual(result.credentials, [true, true]);
  });
});

describe('내보내기', () => {
  const detailed = () => {
    const mine = career();
    Object.assign(mine.projects[0], {
      category: '구축', scope: '설계 전부 / 개발 일부', own_techs: ['Kafka(발행, 소비)'],
      decisions: [{ title: '메시지 큐', options: 'A / B', choice: 'A', reason: '이유: 순서 보장', result: '' }, { title: '저장소', options: '', choice: '', reason: '', result: '역할: 분리' }],
      problems: [{ title: '배치 지연', action: '묶음 처리', result: '30분 → 10분' }],
      evidence: ['설계서 v1.2', '부하 시험 결과표'], retro: '먼저 재고 나서 고친다', interview: [{ question: '왜 A였나요?', answer: '순서가 중요했다' }, { question: '다시 한다면?', answer: '' }],
    });
    return mine;
  };
  it('의사결정·문제 해결·근거도 내보냈다 다시 읽으면 같다', () => {
    const again = parseCareer(careerMarkdown(detailed(), { open: false }));
    assert.deepEqual(again.skipped, []);
    const { id: _id, employment_id: _e, ...want } = detailed().projects[0];
    assert.deepEqual(again.employments[0].projects.find((p) => p.name === want.name), want);
  });
  it('공개용에는 의사결정과 문제 해결만 싣고 근거·회고·면접 준비는 뺀다', () => {
    const text = careerMarkdown(detailed());
    assert.match(text, /\*\*기술적 의사결정\*\*\n- 정한 것: 메시지 큐\n  - 대안: A \/ B/);
    for (const hidden of ['설계서', '먼저 재고', '왜 A였나요']) assert.ok(!text.includes(hidden), hidden);
  });
  it('굵게 쓰지 않은 "문제 해결:"은 하던 칸에 둔다', () => {
    const [e] = parseCareer('### 가상상점 (2020.01 ~ 2020.02)\n#### 하나 (2020.01 ~ 2020.02)\n**담당 업무**\n- 문제 해결: 배치 지연').employments;
    assert.deepEqual([e.projects[0].duties, e.projects[0].problems], [['문제 해결: 배치 지연'], []]);
  });
  it('내보낸 글을 다시 읽으면 같은 이력이 된다', () => {
    const mine = career();
    mine.projects[0].public_name = '유통사 주문 개편';
    mine.projects[0].role = '백엔드 리딩';
    mine.employments[0].job = '백엔드 개발';
    const again = parseCareer(careerMarkdown(mine, { open: false }));
    assert.deepEqual(again.skipped, []);
    const shape = (c) => timeline(c).map((t) => [{ ...t.employment, id: 0 }, t.projects.map((p) => ({ ...p, id: 0, employment_id: 0 }))]);
    assert.deepEqual(shape(career(again)), shape(mine));
    assert.deepEqual(again.credentials, parsed.credentials);
  });
  it('공개용이면 본래 이름을 싣지 않고, 글에 남아 있으면 알린다', () => {
    const mine = career();
    mine.projects[0].public_name = '유통사 주문 개편';
    assert.ok(!careerMarkdown(mine).includes('주문 API/Admin 개편'));
    assert.deepEqual(leakedNames(mine), []);
    mine.projects[0].overview = '주문 API/Admin 개편을 맡았다';
    assert.deepEqual(leakedNames(mine), ['주문 API/Admin 개편']);
  });
});

describe('표시', () => {
  it('진행 중인 것이 먼저 온다', () => {
    assert.deepEqual(timeline(career()).map((t) => [t.employment.company, t.projects.map((p) => p.name)]), [['가상상점', ['통계', '주문 API/Admin 개편']], ['예시은행', ['화면 개편', '커뮤니티']]]);
  });
  it('채울 것을 알린다', () => {
    const mine = career();
    mine.employments[0].basis = 'check';
    mine.projects[0].basis = 'guess';
    mine.employments[1].end_month = null;
    assert.deepEqual(gaps(mine), ['확인 필요로 표시한 항목 1개', '추정으로 표시한 항목 1개', '재직 중인 회사가 2곳 — 퇴사 월을 확인하세요']);
    assert.deepEqual(gaps({ profile: {}, employments: [], projects: [], credentials: [] }), []);
  });
  it('프로젝트마다 비어 있는 것과 전체 현황을 센다', () => {
    const { projects } = career();
    const found = Object.fromEntries(coverage(projects).map((c) => [c.key, `${c.done}/${c.total}`]));
    assert.deepEqual([found.outcomes, found.numbers, found.techs, found.decisions], ['1/4', '1/4', '3/4', '0/4']);
    assert.deepEqual(missingOf(projects[0]).map((m) => m.key), ['role', 'decisions', 'problems', 'evidence']);
    assert.deepEqual(missingOf({ ...projects[0], outcomes: ['빨라짐'] }).map((m) => m.key).includes('numbers'), true);
  });
  it('자주 쓴 기술보다 직접 설계한 기술을 앞에 둔다', () => {
    const p = (techs, own_techs = []) => ({ techs, own_techs });
    assert.deepEqual(mainTechs([p(['Java', 'Redis']), p(['Java']), p(['Kafka'], ['Kafka'])], 2), ['Kafka', 'Java']);
    assert.deepEqual(mainTechs([]), []);
  });
  it('목표는 기한이 가까운 것부터, 달성한 것은 뒤에 둔다', () => {
    const g = (title, due_month, status = 'planned') => ({ id: title, title, due_month, status, note: '' });
    assert.deepEqual(sortGoals([g('끝', '2026-01', 'done'), g('중장기', null), g('여름', '2027-06'), g('봄', '2027-03')]).map((x) => x.title), ['봄', '여름', '중장기', '끝']);
    assert.deepEqual([g('a', '2026-11'), g('b', '2026-12'), g('c', '2026-11', 'done'), g('d', null)].map((x) => isLate(x, '2026-12-28')), [true, false, false, false]);
  });
  it('여러 줄과 쉼표를 나눈다', () => {
    assert.deepEqual(linesOf('- 하나\n\n 둘 \n* 셋'), ['하나', '둘', '셋']);
    assert.deepEqual(techsOf('A, B(1, 2)\nC, a, (열린'), ['A', 'B(1, 2)', 'C', '(열린']);
  });
});
