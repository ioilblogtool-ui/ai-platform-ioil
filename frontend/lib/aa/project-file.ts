// 프로젝트 파일 가져오기 화면의 규칙. 파일 검사는 서버(backend/lib/aa/project-file.js)가 하고, 여기서는 읽을 수 있는지만 본다.
import type { FileIssue, ProjectFilePreview } from './architecture-types';

export const FILE_MAX_BYTES = 4 * 1024 * 1024 - 1024;   // 서버 본문 한도 4MB

/** 고른 파일의 글 → JSON. 못 읽으면 이유 */
export function parseProjectFile(text: string): { file: unknown } | { error: string } {
  if (new TextEncoder().encode(text).length > FILE_MAX_BYTES) return { error: '파일이 너무 큽니다. 4MB보다 작아야 합니다.' };
  try {
    const file = JSON.parse(text.replace(/^\uFEFF/, ''));
    return { file };
  } catch {
    return { error: '파일을 읽지 못했습니다. AA Workbench에서 내보낸 .aa-project.json 파일을 골라 주세요.' };
  }
}

export function previewLine({ counts: c }: ProjectFilePreview): string {
  return ([['컴포넌트', c.components], ['관계', c.relations], ['구성도', c.views], ['API Flow', c.flows], ['요구사항', c.requirements], ['결정 기록', c.decisions]] as const)
    .filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}개`).join(' · ') || '빈 설계';
}

/** 서버가 알려 준 고칠 곳. 모양이 다르면 빈 목록 */
export const issuesOf = (details: unknown): FileIssue[] =>
  (Array.isArray(details) ? details.filter((d): d is FileIssue => typeof d?.path === 'string' && typeof d?.message === 'string') : []);
