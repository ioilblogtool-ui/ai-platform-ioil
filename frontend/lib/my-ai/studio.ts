// 콘텐츠 스튜디오의 종류·문구·거르기 규칙 (런타임 import 없음, Node 테스트 대상). 입력 한도는 backend/lib/studio/rules.js
export type BrandStage = 'preparing' | 'active' | 'paused';
export type Platform = 'youtube' | 'instagram' | 'tiktok' | 'blog' | 'other';
export type ChannelStatus = 'preparing' | 'active';
export type TopicStatus = 'new' | 'waiting' | 'testing' | 'done' | 'dropped';

export interface Channel { platform: Platform; name: string; url: string; status: ChannelStatus }
export interface YoutubeSource { name: string; id: string }
export interface BrandInput {
  name: string; tagline: string; stage: BrandStage; colors: string[]; rules: string; channels: Channel[];
  keywords: string[]; youtube: YoutubeSource[]; auto_collect: boolean;
}
export interface Brand extends BrandInput {
  id: string; source_results: { name: string; count: number; error: string }[];
  last_try_at: string | null; last_success_at: string | null; running: boolean;
}
export interface Topic {
  id: string; brand_id: string; origin: 'collected' | 'manual'; source: string; title: string; url: string | null;
  popularity: number | null; popularity_unit: string; published_at: string | null; score: number | null;
  status: TopicStatus; note: string; plan: string; first_seen_at: string;
}
export interface StudioData { brands: Brand[]; topics: Topic[]; defaults: { keywords: string[]; youtube: YoutubeSource[] } }
export type TopicPatch = Partial<Pick<Topic, 'status' | 'note' | 'plan'>>;
export interface TopicInput { brand_id: string; title: string; url: string; source: string; note: string; plan: string }

export const STAGE_LABEL: Record<BrandStage, string> = { preparing: '준비 중', active: '운영 중', paused: '쉬는 중' };
export const PLATFORM_LABEL: Record<Platform, string> = { youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok', blog: '블로그', other: '기타' };
export const CHANNEL_STATUS_LABEL: Record<ChannelStatus, string> = { preparing: '준비 중', active: '운영 중' };
export const STATUS_LABEL: Record<TopicStatus, string> = { new: '새 소재', waiting: '대기', testing: '실험 중', done: '완료', dropped: '버림' };
/** 소재함에 담은 것의 상태. 새 소재는 트렌드 발굴에서 고른다 */
export const KEPT: TopicStatus[] = ['waiting', 'testing', 'done', 'dropped'];

export function countBy(topics: Topic[]): Record<TopicStatus, number> {
  const counts = { new: 0, waiting: 0, testing: 0, done: 0, dropped: 0 };
  for (const t of topics) counts[t.status]++;
  return counts;
}

const byNewest = (a: Topic, b: Topic) => b.first_seen_at.localeCompare(a.first_seen_at);
/** 아직 고르지 않은 소재를 점수 순으로 */
export const freshTopics = (topics: Topic[]) => topics.filter((t) => t.status === 'new').sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || byNewest(a, b));
/** 담은 소재를 늦게 들어온 순으로. status가 없으면 버린 것만 뺀다 */
export const keptTopics = (topics: Topic[], status: TopicStatus | '') =>
  topics.filter((t) => t.status !== 'new' && (status ? t.status === status : t.status !== 'dropped')).sort(byNewest);

export function searchTopics(topics: Topic[], query: string, source = ''): Topic[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return topics.filter((t) => {
    const text = `${t.title} ${t.source} ${t.note} ${t.plan}`.toLowerCase();
    return (!source || t.source === source) && words.every((w) => text.includes(w));
  });
}

/** GitHub · 254별 · 12월 29일 */
export function topicMeta(t: Topic): string {
  const at = t.published_at ? new Date(t.published_at) : null;
  const trending = t.popularity_unit === '인기점수';
  return [
    t.source || (t.origin === 'manual' ? '직접 넣음' : ''),
    t.popularity !== null && `${trending ? '인기 ' : ''}${t.popularity.toLocaleString('ko-KR')}${trending ? '점' : t.popularity_unit}`,
    at && `${at.getMonth() + 1}월 ${at.getDate()}일`,
  ].filter(Boolean).join(' · ');
}

/** 쉼표나 줄바꿈으로 나눈 말 */
export const splitList = (text: string) => [...new Set(text.split(/[,\n]/).map((w) => w.trim()).filter(Boolean))];
