// 공고의 요구 찾기와 내 이력 비교. 공고와 이력은 모두 가상이다
const test = require('node:test');
const assert = require('node:assert/strict');
const { NEEDS, findNeeds } = require('../lib/recruit/needs');
const { careerGap } = require('../lib/careerGap');
const { AREA_KEYS } = require('../lib/careerSkills');

const lines = (over) => ({ require: [], duty: [], prefer: [], ...over });
const brief = (needs) => needs.map((n) => [n.area, n.must, n.words]);

test('영역이 역량과 같고, 말의 이름이 겹치지 않는다', () => {
  assert.deepEqual(Object.keys(NEEDS), AREA_KEYS);
  const names = Object.values(NEEDS).flat().map(([name]) => name);
  assert.equal(new Set(names).size, names.length);
});

test('자격요건·담당업무와 우대를 나누고, 필수에 있는 말은 우대에서 다시 세지 않는다', () => {
  const needs = findNeeds(lines({ require: ['- 쿠버네티스 운영 경험'], duty: ['- EKS 기반 배포 자동화'], prefer: ['- k8s, Terraform 경험', '- CKA 보유'] }));
  assert.deepEqual(brief(needs), [['cloud', false, ['Terraform·IaC']], ['infra', true, ['Kubernetes', 'CI/CD']]]);
  assert.equal(needs[1].quote, '쿠버네티스 운영 경험');
  assert.ok(findNeeds(lines({ duty: [`Kafka ${'가'.repeat(200)}`] }))[0].quote.length <= 91);
});

test('비슷하게 생긴 다른 말은 세지 않는다', () => {
  assert.deepEqual(findNeeds(lines({ require: ['하이브리드 근무', 'JavaScript 개발', 'it was a storage plan', '드래그 앤 드롭'] })), []);
});

const today = '2026-12-29';
const job = (id, needs, over) => ({ id, company: '예시회사', title: id, url: 'https://example.test', mark: 'interest', deadline: null, closed_at: null, judgement: { verdict: '추천', score: 80, needs }, ...over });
const need = (area, words, must = true) => ({ area, must, words, quote: words.join() });
const mine = (over) => ({ today, jobs: [], skills: [], projects: [], logs: [], credentials: [], study: [], ...over });

test('표시한 공고를 먼저 견주고, 없으면 열려 있는 추천·검토 공고를 본다', () => {
  const open = (id, over) => job(id, [], { mark: null, ...over });
  const jobs = [open('추천'), open('마감', { deadline: '2026-12-28' }), open('사라짐', { closed_at: 'x' }), open('낮음', { judgement: { verdict: '낮음', needs: [] } }), open('숨김', { mark: 'hidden' }), open('판단 없음', { judgement: null })];
  const good = careerGap(mine({ jobs }));
  assert.deepEqual([good.scope, good.jobs.map((j) => j.title)], ['good', ['추천']]);
  const marked = careerGap(mine({ jobs: [...jobs, job('지난 관심', [], { deadline: '2026-01-01' })] }));
  assert.deepEqual([marked.scope, marked.counts, marked.jobs[0].closed], ['marked', { marked: 1, good: 1 }, true]);
  assert.equal(careerGap(mine({ jobs, scope: 'constructor' })).scope, 'good');
});

test('실무 수준에 못 미치는 영역을 요구가 많은 순서로 앞에 둔다', () => {
  const gap = careerGap(mine({
    jobs: [job('a', [need('infra', ['Kubernetes']), need('data', ['RDB']), need('ai', ['LLM'], false)]), job('b', [need('infra', ['Kubernetes', 'Linux']), need('cloud', ['AWS'])])],
    skills: [{ area: 'infra', level: 2, target: 4 }, { area: 'data', level: 3 }, { area: 'cloud', level: 1 }, { area: 'ai', level: 1 }],
  }));
  assert.deepEqual(gap.areas.slice(0, 5).map((a) => [a.area, a.status, a.must, a.prefer]), [['infra', 'short', 2, 0], ['cloud', 'short', 1, 0], ['data', 'ok', 1, 0], ['ai', 'ok', 0, 1], ['application', 'none', 0, 0]]);
  assert.deepEqual(gap.areas[0].words.map((w) => [w.name, w.count]), [['Kubernetes', 2], ['Linux', 1]]);
  assert.equal(careerGap(mine({ jobs: [job('a', [need('infra', ['Linux'])])] })).areas[0].status, 'unset');
});

test('내 이력에 있는 말은 어디에 있는지, 학습뿐인지 알려 준다', () => {
  const gap = careerGap(mine({
    jobs: [job('a', [need('infra', ['Kubernetes', 'Linux', 'CI/CD']), need('integration', ['Kafka'])])],
    skills: [{ area: 'infra', level: 3 }, { area: 'integration', level: 3 }],
    projects: [{ name: '정산', techs: ['Kafka'], decisions: [{ title: '배포', choice: 'Jenkins' }] }, { name: '주문', duties: ['카프카 도입'] }],
    logs: [{ data: { title: '리눅스 점검' } }, { data: null }], credentials: [{ kind: 'education', name: 'AWS 학과' }], study: [{ subject: 'CKA', minutes: 60 }],
  }));
  const have = Object.fromEntries(gap.areas.flatMap((a) => a.words).map((w) => [w.name, w.have && [w.have.kind, w.have.names]]));
  assert.deepEqual(have, { Kubernetes: ['study', ['CKA']], Linux: ['log', ['리눅스 점검']], 'CI/CD': ['project', ['정산']], Kafka: ['project', ['정산', '주문']] });
  assert.deepEqual(gap.jobs[0].need, []);
});

test('본문을 읽지 못한 공고는 빼고 몇 곳인지 알린다. 부족한 것이 적은 공고가 먼저다', () => {
  const gap = careerGap(mine({ jobs: [job('많음', [need('ai', ['RAG']), need('cloud', ['AWS'])]), job('적음', [need('ai', ['RAG'])]), job('못 읽음', undefined)] }));
  assert.deepEqual([gap.total, gap.unread, gap.jobs.map((j) => j.title)], [3, 1, ['적음', '많음']]);
  assert.deepEqual(gap.jobs[0].need, [{ area: 'ai', quote: 'RAG', words: ['RAG'] }]);
});
