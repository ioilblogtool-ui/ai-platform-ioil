import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DOC_KINDS, MAX_CONTENT, checkDoc, fileName, halfYear, makeDraft, nextTitle, pickProjects, putIntro } from '../../lib/my-ai/career-docs.ts';
import { buildDocx } from '../../lib/my-ai/career-docx.ts';

const server = createRequire(import.meta.url)('../../../backend/lib/careerDocs.js');
const project = (id, over) => ({
  id, employment_id: 'e1', name: `고객사 ${id}`, public_name: `공개 ${id}`, role: '설계', start_month: '2024-01', end_month: '2024-06', overview: '', duties: [], outcomes: [], techs: [], basis: 'self',
  category: '', scope: '', own_techs: [], decisions: [], problems: [], evidence: [], retro: '', interview: [], ...over,
});
const career = (projects, over) => ({
  profile: { headline: '설계하는 사람', goal: '비밀 목표', stages: [], stage: '' }, projects, goals: [], skills: [], study: [], designs: [],
  employments: [{ id: 'e1', company: '가상상점', department: '개발팀', position: '과장', job: '', start_month: '2020-01', end_month: null, summary: '', basis: 'self' }],
  credentials: [{ id: 'c1', kind: 'certificate', name: '정보처리기사', issuer: '', start_month: null, end_month: '2016-05', note: '비밀 메모' }], ...over,
});
const settings = (over) => ({ project_ids: ['a', 'b'], open: true, from: null, to: null, job_id: null, ...over });
const log = (id, recorded_at, data, record_type = '업무') => ({ id, recorded_at, record_type, data });

test('종류와 글자 수 한도가 서버와 같다', () => {
  assert.deepEqual(DOC_KINDS, server.KINDS);
  assert.equal(MAX_CONTENT, server.MAX_CONTENT);
});

test('이력서는 고른 프로젝트만, 숫자가 있는 성과부터 3줄까지 넣는다', () => {
  const text = makeDraft('resume', settings({ project_ids: ['a'] }), career([
    project('a', { outcomes: ['안정화', '3초 → 1초', '표준 수립', '비용 20% 절감'], techs: ['Java'], evidence: ['비밀 근거'], retro: '비밀 회고' }), project('b'),
  ]), []);
  assert.match(text, /\*\*공개 a\*\* \(2024\.01 ~ 2024\.06\) · 설계\n\n- 3초 → 1초\n- 비용 20% 절감\n- 안정화\n\n/);
  assert.match(text, /## 기술\n\nJava\n/);
  assert.match(text, /- 자격증: 정보처리기사 \(2016\.05\)/);
  for (const hidden of ['표준 수립', '공개 b', '고객사', '비밀']) assert.ok(!text.includes(hidden), hidden);
});

test('경력기술서는 본래 이름으로 만들어도 근거와 회고를 넣지 않는다', () => {
  const text = makeDraft('experience', settings({ project_ids: ['a'], open: false }), career([project('a', { evidence: ['비밀 근거'], retro: '비밀 회고', decisions: [{ title: '분리', options: '', choice: '작업 단위', reason: '', result: '' }] }), project('b')]), []);
  assert.match(text, /#### 고객사 a .*- 정한 것: 분리/s);
  for (const hidden of ['비밀', '공개', '고객사 b']) assert.ok(!text.includes(hidden), hidden);
});

test('성과평가는 그 기간의 기록만 모으고, 피드백과 연봉은 넣지 않는다', () => {
  const c = career([project('a')], { goals: [{ id: 'g', title: 'CKA', due_month: '2026-09', status: 'done' }, { id: 'h', title: '예전 목표', due_month: '2025-01', status: 'planned' }] });
  const logs = [
    log('1', '2026-07-01', { title: '정산 개편', sentence: '정산을 나눴다', outcomes: ['30분 → 10분'], project_id: 'a', salary: 98765432 }), log('2', '2026-08-01', { title: '표준 정리', questions: ['몇 건?'] }),
    log('3', '2026-06-30', { title: '지난 일' }), log('4', '2026-08-02', { title: '팀장 의견' }, '피드백'),
  ];
  const s = settings({ from: '2026-07', to: '2026-12', open: false });
  const text = makeDraft('review', s, c, logs);
  assert.match(text, /^# 성과평가 자료 \(2026\.07 ~ 2026\.12\)\n\n## 주요 성과\n\n- 30분 → 10분 \(고객사 a, 2026\.07\)\n\n## 한 일\n\n### 고객사 a\n\n- 정산을 나눴다\n\n### 그 밖의 일\n\n- 표준 정리\n\n## 목표\n\n- CKA — 달성/);
  for (const hidden of ['지난 일', '팀장', '98765432', '예전 목표']) assert.ok(!text.includes(hidden), hidden);
  assert.deepEqual(checkDoc('review', s, c, logs, text).map((x) => x.text), ['확인할 질문이 남은 기록 1건', '성과를 적지 않은 기록 1건', '프로젝트를 잇지 않은 기록 1건', '넣지 않은 기록(피드백·네트워킹·목표) 1건']);
});

test('빠진 것, 추정으로 둔 것, 남은 본래 이름을 알린다', () => {
  const full = { outcomes: ['1초'], techs: ['Java'], decisions: [{}], evidence: ['설계서'] };
  const c = career([project('a', { ...full, basis: 'check' }), project('b', { ...full, public_name: '', outcomes: ['안정화'] }), project('z')]);
  const texts = checkDoc('experience', settings(), c, [], '고객사 a를 맡았다').map((x) => x.text);
  assert.deepEqual(texts, ['공개용 이름이 있는 프로젝트의 본래 이름이 글에 있습니다: 고객사 a', "고객사 a — '확인 필요'로 표시함", '고객사 b — 공개용 이름이 없어 본래 이름이 들어감 / 비어 있음: 성과의 숫자']);
});

test('공고를 고르면 맞는 프로젝트를 필수 기술이 많은 순서로 고른다', () => {
  const list = [project('a'), project('b', { outcomes: ['1초'] }), project('c')];
  const job = { words: [{ name: 'Kafka', must: false, project_ids: ['a'] }, { name: 'Java', must: true, project_ids: ['c'] }, { name: 'EAI', must: true, project_ids: [] }] };
  assert.deepEqual(pickProjects('resume', list, job), ['c', 'a']);
  assert.equal(pickProjects('resume', list)[0], 'b');
});

test('소개 글은 첫 항목 앞에 넣고, 다시 넣으면 바꾼다', () => {
  const start = '# 이력서\n\n한 줄\n\n## 경력\n\n- 일';
  const once = putIntro(start, 'resume', { summary: '첫 소개', points: ['강점 1'] });
  assert.equal(once, '# 이력서\n\n한 줄\n\n## 소개\n\n첫 소개\n\n## 핵심 역량\n\n- 강점 1\n\n## 경력\n\n- 일');
  assert.equal(putIntro(once, 'resume', { summary: '새 소개', points: ['강점 1'] }), once.replace('첫', '새'));
  assert.equal(putIntro(once, 'resume', { summary: '새 소개', points: [] }), once.replace('첫', '새'));
  assert.equal(putIntro(once, 'resume', { summary: '', points: ['강점 2'] }), once.replace('강점 1', '강점 2'));
  assert.equal(putIntro('제목 없음', 'review', { summary: '의견', points: [] }), '제목 없음\n\n## 종합 의견\n\n의견\n');
});

test('반기, 다음 버전 이름, 파일 이름', () => {
  assert.deepEqual([halfYear('2027-01-05').to, halfYear('2026-07-02').from, halfYear('2026-12-30').from], ['2026-12', '2026-01', '2026-07']);
  assert.deepEqual([nextTitle('이력서'), nextTitle('이력서 v2')], ['이력서 v2', '이력서 v3']);
  assert.equal(fileName('이력서: A/B', 'docx'), '이력서 A B.docx');
});

test('Word 파일에 제목·목록·표·굵게와 연락처가 들어가고, 특수 문자를 글자로 넣는다', () => {
  const text = new TextDecoder().decode(buildDocx('# 이력서\n\n## A & B\n\n- **굵게** <b>x</b>\n  - 안쪽 "인용"\n\n1. 하나\n\n| 가 | 나 |\n| - | - |\n| 1 | 가\u0001나 |', { name: '홍길동', contact: 'a@example.com\n\n010' }));
  assert.match(text, /Heading1"\/><\/w:pPr><w:r><w:t xml:space="preserve">이력서<\/w:t><\/w:r><\/w:p><w:p><w:pPr><\/w:pPr><w:r><w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">홍길동/);
  for (const part of ['A &amp; B', '<w:b/></w:rPr><w:t xml:space="preserve">굵게', '<w:ilvl w:val="1"/><w:numId w:val="1"/>', '<w:ilvl w:val="0"/><w:numId w:val="2"/>', '안쪽 &quot;인용&quot;', '<w:tblHeader/>', 'a@example.com', '가나']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('<b>'));
});
