// 채용 공고 비교의 표시 규칙 (순수 함수). 계산은 backend/lib/careerGap.js가 한다
import { areaName, showLevel } from './career-skills.ts';

export type GapScope = 'marked' | 'good';
export type GapStatus = 'short' | 'unset' | 'ok' | 'none';
export interface GapWord { name: string; count: number; have: { kind: 'project' | 'log' | 'study'; count: number; names: string[] } | null }
export interface GapArea { area: string; must: number; prefer: number; level: number | null; target: number | null; words: GapWord[]; status: GapStatus }
export interface GapNeed { area: string; words: string[]; quote: string }
export interface GapJob { id: string; company: string; title: string; url: string; mark: 'interest' | 'applied' | null; deadline: string | null; closed: boolean; score: number | null; need: GapNeed[]; prefer: GapNeed[] }
export interface CareerGap { scope: GapScope; counts: Record<GapScope, number>; total: number; unread: number; areas: GapArea[]; jobs: GapJob[]; more: number }

export const SCOPE_LABEL: Record<GapScope, string> = { marked: '관심·지원 공고', good: '추천·검토 공고' };
export const STATUS_LABEL: Record<GapStatus, string> = { short: '실무 수준에 못 미침', unset: '내 수준을 정하지 않음', ok: '실무 수준', none: '요구하는 공고 없음' };
const HAVE_LABEL = { project: '프로젝트', log: '업무 기록', study: '학습·자격증만' };

/** 공고가 요구하는데 내 이력 어디에도 없는 말 */
export const missingWords = (words: GapWord[]) => words.filter((w) => !w.have);
export const showHave = ({ have }: GapWord) => {
  if (!have) return '내 기록에 없음';
  const rest = have.count - have.names.length;
  return `${HAVE_LABEL[have.kind]}: ${have.names.join(', ')}${rest > 0 ? ` 외 ${rest}개` : ''}`;
};
export const showDemand = (a: GapArea) => [a.must > 0 && `필수·담당업무 ${a.must}곳`, a.prefer > 0 && `우대 ${a.prefer}곳`].filter(Boolean).join(' · ');

/** 비어 있는 것으로 채운 목표. 저장하기 전에 사람이 고친다 */
export function goalFrom(a: GapArea) {
  const words = missingWords(a.words).slice(0, 3).map((w) => w.name);
  return { title: `${areaName(a.area)}: ${words.length ? `${words.join(', ')} 경험 쌓기` : `${showLevel(3)}까지 올리기`}`, area: a.area };
}
