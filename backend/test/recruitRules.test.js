// 채용 공고 판단 규칙. 관심 조건은 모두 시험용 예시 값이다 (실제 조건은 DB에만 있다)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCriteria, compileCriteria, toRegExp, CriteriaError } = require('../lib/recruit/criteria');
const { judge, careerOf, yearsOf } = require('../lib/recruit/judge');
const { toLines, between } = require('../lib/recruit/text');

const CRITERIA = {
  years: 8, fields: ['요리', '주방'],
  roles: [{ name: '한식', keywords: ['한식'], fit: 100 }, { name: '제과', keywords: ['제과'], fit: 60, core: true }],
  others: [{ name: '홀', keywords: ['서빙'] }],
  techs: [{ name: '칼질', keywords: ['칼질'], points: 25 }],
  places: [{ name: '가까움', keywords: ['1번가'], fit: 100 }, { name: '멂', keywords: ['9번가'], fit: 10 }],
  avoid: { duties: ['설거지'], titles: ['세척'], except: ['식기세척기'] },
};
const c = compileCriteria(CRITERIA);
const job = (over = {}) => ({ title: '한식 요리사', company: '예시식당', category: '', location: '1번가', employment: '', career: 'experienced', ...over });
const BODY = ['담당업무', '- 한식 조리', '- 메뉴 관리', '자격요건', '- 경력 5년 이상', '- 칼질 경험'];

describe('관심 조건 검사', () => {
  it('빠진 값은 기본값으로 채운다', () => {
    const n = normalizeCriteria({});
    assert.deepEqual([n.years, n.fields, n.weights.role, n.thresholds.recommend], [null, [], 35, 70]);
  });
  it('조건이 없으면 판단하지 않는다', () => {
    assert.equal(compileCriteria(undefined), null);
    assert.equal(compileCriteria({}), null);
  });
  const bad = [
    ['객체가 아님', []], ['연차가 글자', { years: '열' }], ['점수 범위 밖', { roles: [{ name: 'a', keywords: ['b'], fit: 101 }] }],
    ['단어 없는 줄', { techs: [{ name: 'a', keywords: [] }] }], ['*만 있는 단어', { fields: ['*'] }], ['* 세 번', { fields: ['a*b*c*d'] }],
    ['http 링크', { links: [{ name: 'a', url: 'http://example.test' }] }], ['javascript 링크', { links: [{ name: 'a', url: 'javascript:alert(1)' }] }],
    ['검토가 추천보다 높음', { thresholds: { recommend: 40, consider: 60 } }], ['단어가 너무 많음', { fields: Array.from({ length: 81 }, (_, i) => `w${i}`) }],
  ];
  for (const [name, input] of bad) it(`거부: ${name}`, () => assert.throws(() => normalizeCriteria(input), CriteriaError));
});

describe('단어 비교', () => {
  const cases = [
    ['oven', 'Oven 조리', true], ['oven', 'Ovenware 판매', false], ['BBQ', 'BBQ요리', true], ['BBQ', 'ABBQ 요리', false],
    ['주방 관리', '주방관리자', true], ['메뉴*개발', '메뉴 및 소스 개발', true], ['메뉴*개발', '메뉴를 아주 길게 설명한 뒤에 개발', false], ['A/B', 'A/B 구역', true], ['a++', 'A++ 등급', true],
  ];
  for (const [word, text, expected] of cases) it(`${word} / ${text}`, () => assert.equal(toRegExp([word]).test(text), expected));
  it('빈 목록은 아무것도 맞지 않는다', () => assert.equal(toRegExp([]).test('무엇이든'), false));
});

describe('판단', () => {
  it('조건에 맞으면 추천하고 근거를 붙인다', () => {
    const v = judge(job(), BODY, c);
    assert.equal(v.verdict, '추천');
    assert.equal(v.score, 100);
    assert.deepEqual(v.years, { min: 5, max: null });
    assert.deepEqual([v.techs, v.needs], [['칼질'], []]);
    assert.deepEqual(judge(job(), [...BODY, '- Kafka 경험'], c).needs, [{ area: 'integration', must: true, words: ['Kafka'], quote: 'Kafka 경험' }]);
    assert.equal(v.items.find((i) => i.name === '경력').quote, '- 경력 5년 이상');
  });
  it('관심 직군이 아니면 제외', () => assert.equal(judge(job({ title: '운전 기사' }), null, c).verdict, '제외'));
  it('직무가 없는 통합 공고는 확인 필요', () => assert.equal(judge(job({ title: '2026년 예시식당 경력채용' }), null, c).verdict, '확인 필요'));
  it('신입 공고는 제외', () => assert.equal(judge(job({ career: 'entry' }), BODY, c).verdict, '제외'));
  it('상세를 못 읽으면 점수 없이 확인 필요', () => {
    const v = judge(job(), null, c);
    assert.deepEqual([v.verdict, v.score, v.needs], ['확인 필요', null, undefined]);
  });
  it('요구 연차가 내 경력보다 높으면 추천하지 않는다', () => {
    const v = judge(job(), BODY.map((l) => l.replace('5년', '12년')), c);
    assert.notEqual(v.verdict, '추천');
    assert.match(v.concerns.join(), /12년/);
  });
  it('피할 업무가 절반 이상이면 제외, 일부면 확인 필요, 예외 단어가 있으면 무시', () => {
    const withDuty = (...d) => judge(job(), ['담당업무', ...d, '자격요건', '- 칼질 경험'], c).verdict;
    assert.equal(withDuty('- 설거지', '- 한식 조리'), '제외');
    assert.equal(withDuty('- 설거지', '- 한식 조리', '- 메뉴 관리'), '확인 필요');
    assert.equal(withDuty('- 식기세척기 설거지 관리', '- 한식 조리'), '추천');
  });
  it('제목에 다른 직무가 섞이면 낮추되 우선 직무는 덜 낮춘다', () => {
    const role = (title) => judge(job({ title }), BODY, c).items[0].got;
    assert.ok(role('한식 요리 서빙') < role('제과 한식 요리 서빙'));
  });
  it('목록만 읽는 출처: 다른 직무면 낮음, 아니면 확인 필요', () => {
    assert.equal(judge(job({ title: '주방 서빙' }), null, c, { listOnly: true }).verdict, '낮음');
    assert.equal(judge(job(), null, c, { listOnly: true }).verdict, '확인 필요');
  });
});

describe('경력 표시', () => {
  const cases = [
    [{ title: 'A', careerText: 'Experienced' }, 'experienced'], [{ title: 'A', careerText: 'Entry-Level' }, 'entry'], [{ title: 'A', careerText: 'Any Experience Level' }, 'any'],
    [{ title: 'A', careerText: '신입/경력' }, 'any'], [{ title: 'A', careerText: '경력무관' }, 'any'], [{ title: '하계 인턴' }, 'entry'], [{ title: '[경력] 담당자' }, 'experienced'],
    [{ title: 'A', minYears: 3 }, 'experienced'], [{ title: 'A' }, 'unknown'],
  ];
  for (const [p, expected] of cases) it(`${JSON.stringify(p)} → ${expected}`, () => assert.equal(careerOf(p), expected));
  it('요구 연차 범위를 읽는다', () => {
    assert.deepEqual(yearsOf(['경력 4~8년'])?.max, 8);
    assert.equal(yearsOf(['설립 20년 이상 기업']), null);
  });
});

describe('본문 글', () => {
  it('태그를 줄로 나누고 스크립트를 뺀다', () => {
    assert.deepEqual(toLines('<p>가&amp;나</p><script>x</script><li>다</li>'), ['가&나', '다']);
    assert.deepEqual(toLines('&#99999999999;가'), ['가']);
  });
  it('시작이나 끝 문구가 없으면 null', () => {
    assert.deepEqual(between(['a', 'b', 'c'], /a/, /c/), ['b']);
    assert.equal(between(['a', 'b'], /a/, /c/), null);
  });
});
