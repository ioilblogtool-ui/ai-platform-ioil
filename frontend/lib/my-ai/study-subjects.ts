/** 학습 기록을 과목마다 모은다 (화면과 무관한 순수 함수) */
import { withinDays } from './recent-days.ts';

type StudyRecord = { recorded_at: string; data: Record<string, any> };

export type SubjectTime = { subject: string; minutes: number; recent: number; last: string };

/** 띄어쓰기와 대소문자만 다르면 같은 과목이다 (backend/lib/careerSkills.js의 sameSubject와 같은 규칙) */
const subjectKey = (name: unknown) => String(name ?? '').replace(/\s/g, '').toLowerCase();
export const sameSubject = (a: unknown, b: unknown) => subjectKey(a) === subjectKey(b);
const minutesOf = (r: StudyRecord) => Math.max(0, Number(r.data.study_min) || 0);

/** 과목별 전체 시간과 최근 30일 시간. 최근에 공부한 과목부터, 이름은 마지막에 적은 것 */
export function studySubjects(records: StudyRecord[], today: string): SubjectTime[] {
  const recent = new Set(withinDays(records, today, 30));
  const byKey = new Map<string, SubjectTime>();
  for (const r of records) {
    const key = subjectKey(r.data.subject);
    if (!key) continue;
    const subject = String(r.data.subject).trim();
    const row = byKey.get(key) ?? { subject, minutes: 0, recent: 0, last: r.recorded_at };
    row.minutes += minutesOf(r);
    if (recent.has(r)) row.recent += minutesOf(r);
    if (r.recorded_at > row.last) { row.subject = subject; row.last = r.recorded_at; }
    byKey.set(key, row);
  }
  return [...byKey.values()].sort((a, b) => b.last.localeCompare(a.last));
}

export function ofSubject<T extends StudyRecord>(records: T[], subject: string): T[] {
  return records.filter((r) => sameSubject(r.data.subject, subject));
}

/** 45분, 2h 5m */
export function studyTime(minutes: number): string {
  return minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
