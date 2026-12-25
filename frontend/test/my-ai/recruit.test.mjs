// 채용 화면의 검색·필터·정렬
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  careerLabel, daysLeft, deadlineLabel, indexJobs, isClosed, isNew, isSoon, isStale, kstToday, lastSuccess, markInitial, matches, passes, searchTerms, sortJobs, splitMatches, splitWords, toChosung,
} from '../../lib/my-ai/recruit.ts';

const NOW = Date.parse('2026-12-25T03:00:00Z');
const TODAY = '2026-12-25';
const job = (over = {}) => ({
  id: '1', source_key: 's', company: '예시그룹', title: '제과사 관리자', category: '주방', location: '서울', employment: '', career: 'experienced', min_years: 5, max_years: null,
  deadline: '2026-12-31', url: 'https://example.test', mark: null, changes: [], first_seen_at: '2026-12-01T00:00:00Z', last_seen_at: '', closed_at: null,
  judgement: { verdict: '추천', score: 80, known: 100, items: [], concerns: [], unknown: [], reason: '제과사 직무', techs: ['Oven', 'Grill'] }, ...over,
});
const find = (query, over) => matches(indexJobs([job(over)])[0], searchTerms(query));
const pass = (over, ...on) => passes(job(over), new Set(on), '', TODAY, NOW);

describe('검색', () => {
  const cases = [['제과사', true], ['제과사관리', true], ['ㅈㄱㅅ', true], ['ㅇㅅㄱㄹ', true], ['예시 oven', true], ['GRILL 서울', true], ['예시 steam', false], ['ㅋㅋ', false], ['5년', true], ['', true]];
  for (const [q, expected] of cases) it(`"${q}"`, () => assert.equal(find(q), expected));
  it('판단이 없는 공고도 찾는다', () => assert.equal(find('제과사', { judgement: null }), true));
  it('초성', () => assert.equal(toChosung('제과사 BBQ'), 'ㅈㄱㅅ BBQ'));
  it('맞는 부분을 나눈다', () => {
    assert.deepEqual(splitMatches('제과사 관리', ['ㄱㄹ']), [{ text: '제과사 ', hit: false }, { text: '관리', hit: true }]);
    assert.deepEqual(splitMatches('Oven', ['oven']), [{ text: 'Oven', hit: true }]);
    assert.deepEqual(splitMatches('Oven', []), [{ text: 'Oven', hit: false }]);
  });
});

describe('마감과 새 공고', () => {
  it('한국 날짜로 센다', () => {
    assert.equal(kstToday(Date.parse('2026-12-24T15:00:00Z')), '2026-12-25');
    assert.equal(kstToday(Date.parse('2026-12-24T14:59:00Z')), '2026-12-24');
    assert.equal(daysLeft('2027-01-01', TODAY), 7);
  });
  it('표시', () => {
    assert.equal(deadlineLabel(job(), TODAY), 'D-6');
    assert.equal(deadlineLabel(job({ deadline: TODAY }), TODAY), '오늘 마감');
    assert.equal(deadlineLabel(job({ deadline: null }), TODAY), '상시');
    assert.equal(deadlineLabel(job({ deadline: '2026-12-24' }), TODAY), '마감');
    assert.equal(deadlineLabel(job({ closed_at: '2026-12-24T00:00:00Z' }), TODAY), '마감');
  });
  it('구분', () => {
    assert.equal(isClosed(job({ deadline: TODAY }), TODAY), false);
    assert.equal(isSoon(job({ deadline: '2027-01-02' }), TODAY), false);
    assert.equal(isSoon(job({ deadline: null }), TODAY), false);
    assert.equal(isNew(job({ first_seen_at: '2026-12-23T00:00:00Z' }), NOW), true);
    assert.equal(isNew(job(), NOW), false);
  });
  it('출처의 첫 수집 묶음은 새 공고가 아니다', () => {
    const at = (source_key, first_seen_at) => job({ source_key, first_seen_at });
    const list = markInitial([at('a', '2026-12-24T00:00:00Z'), at('a', '2026-12-25T00:00:00Z'), at('b', '2026-12-25T00:00:00Z')]);
    assert.deepEqual(list.map((j) => isNew(j, NOW)), [false, true, false]);
  });
  it('경력', () => {
    assert.equal(careerLabel(job()), '경력 5년 이상');
    assert.equal(careerLabel(job({ min_years: 4, max_years: 8 })), '경력 4~8년');
    assert.equal(careerLabel(job({ min_years: null, career: 'unknown' })), '경력 표시 없음');
  });
});

describe('필터', () => {
  it('숨긴 공고와 마감된 공고는 그 필터에서만 보인다', () => {
    assert.equal(pass({ mark: 'hidden' }), false);
    assert.equal(pass({ mark: 'hidden' }, 'hidden'), true);
    assert.equal(pass({}, 'hidden'), false);
    assert.equal(pass({ deadline: '2026-12-01' }), false);
    assert.equal(pass({ deadline: '2026-12-01' }, 'closed'), true);
  });
  it('경력직만: 신입만 빼고 표시 없는 공고는 남긴다', () => {
    assert.equal(pass({ career: 'entry' }, 'career'), false);
    assert.equal(pass({ career: 'unknown' }, 'career'), true);
  });
  it('관심 공고는 마감되거나 맞지 않아도 관심 필터에서 보인다', () => {
    const j = { mark: 'interest', deadline: '2026-12-01', judgement: null };
    assert.equal(pass(j, 'interest', 'good'), true);
    assert.equal(pass({ mark: 'applied' }, 'interest', 'applied'), true);
    assert.equal(pass({}, 'interest'), false);
  });
  it('맞는 공고만·회사', () => {
    assert.equal(pass({ judgement: null }, 'good'), false);
    assert.equal(pass({ judgement: { verdict: '낮음' } }, 'good'), false);
    assert.equal(passes(job(), new Set(), '다른회사', TODAY, NOW), false);
  });
});

describe('정렬', () => {
  const a = job({ id: 'a', judgement: null, deadline: null, first_seen_at: '2026-12-24T00:00:00Z' });
  const b = job({ id: 'b', deadline: '2026-12-26' });
  const c = job({ id: 'c', judgement: { ...job().judgement, score: 90 } });
  const ids = (sort) => sortJobs([a, b, c], sort).map((j) => j.id).join('');
  it('점수·마감·새 공고', () => assert.deepEqual([ids('score'), ids('due'), ids('new')], ['cba', 'bca', 'acb']));
});

describe('수집 상태', () => {
  const src = (last_success_at) => ({ last_success_at });
  it('가장 늦은 성공 시각', () => assert.equal(lastSuccess([src(null), src('2026-12-24T00:00:00Z'), src('2026-12-25T00:00:00Z')]), '2026-12-25T00:00:00Z'));
  it('36시간이 넘으면 오래된 것', () => {
    assert.equal(isStale([src('2026-12-23T00:00:00Z')], NOW), true);
    assert.equal(isStale([src('2026-12-25T00:00:00Z')], NOW), false);
    assert.equal(isStale([], NOW), false);
  });
});

it('단어 나누기', () => assert.deepEqual(splitWords('가, 나 다,,\n가'), ['가', '나 다']));
