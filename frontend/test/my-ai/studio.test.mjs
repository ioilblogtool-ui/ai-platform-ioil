// 콘텐츠 스튜디오의 거르기·문구 (lib/my-ai/studio.ts)와 백엔드 값 목록이 같은지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CHANNEL_STATUS_LABEL, KEPT, PLATFORM_LABEL, STAGE_LABEL, STATUS_LABEL, countBy, freshTopics, keptTopics, searchTopics, splitList, topicMeta } from '../../lib/my-ai/studio.ts';

const rules = createRequire(import.meta.url)('../../../backend/lib/studio/rules.js');
const topic = (title, over = {}) => ({ title, status: 'new', score: 50, source: 'GitHub', note: '', plan: '', origin: 'collected', popularity: null, popularity_unit: '', published_at: null, first_seen_at: '2027-01-01', ...over });
const titles = (list) => list.map((t) => t.title);

test('고를 수 있는 값이 백엔드와 같다', () => {
  const keys = [STAGE_LABEL, PLATFORM_LABEL, CHANNEL_STATUS_LABEL, STATUS_LABEL].map((o) => Object.keys(o));
  assert.deepEqual(keys, [rules.STAGES, rules.PLATFORMS, rules.CHANNEL_STATUSES, rules.TOPIC_STATUSES]);
  assert.deepEqual(['new', ...KEPT], rules.TOPIC_STATUSES);
});

test('새 소재는 점수 순, 담은 소재는 늦게 들어온 순이고 버린 것은 골라야 보인다', () => {
  const all = [topic('a', { score: 10 }), topic('b', { score: 90 }), topic('c', { status: 'waiting' }), topic('d', { status: 'done', first_seen_at: '2027-01-02' }), topic('e', { status: 'dropped' })];
  assert.deepEqual(titles(freshTopics(all)), ['b', 'a']);
  assert.deepEqual(titles(keptTopics(all, '')), ['d', 'c']);
  assert.deepEqual(titles(keptTopics(all, 'dropped')), ['e']);
  assert.deepEqual(countBy(all), { new: 2, waiting: 1, testing: 0, done: 1, dropped: 1 });
});

test('검색은 모든 낱말이 맞아야 하고 수집처로 거른다', () => {
  const all = [topic('AI Video tool', { plan: '따라 하기' }), topic('Video', { source: 'Wired' })];
  assert.deepEqual(titles(searchTopics(all, 'video 따라')), ['AI Video tool']);
  assert.deepEqual(titles(searchTopics(all, 'VIDEO', 'Wired')), ['Video']);
});

test('수집처·인기·날짜를 적는다', () => {
  assert.equal(topicMeta(topic('a', { popularity: 6871, popularity_unit: '회', published_at: '2026-12-28T05:00:00Z' })), 'GitHub · 6,871회 · 12월 28일');
  assert.equal(topicMeta(topic('a', { popularity: 64, popularity_unit: '인기점수' })), 'GitHub · 인기 64점');
  assert.equal(topicMeta(topic('a', { origin: 'manual', source: '' })), '직접 넣음');
  assert.deepEqual(splitList(' a, b\nb,, c '), ['a', 'b', 'c']);
});
