export type ContentStatus = 'idea' | 'planned' | 'designed' | 'ready_dev' | 'in_dev' | 'deployed' | 'archived';
export type DocStatus = 'draft' | 'reviewed' | 'approved';
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped';
export type DeployStatus = 'pending' | 'success' | 'failed';

interface StatusMeta { label: string; color: string }

// 색은 뜻으로만 나눈다: 시작 전 무채색, 진행 info, 완료 success, 확인 필요 warning, 실패 danger
export const CONTENT_STATUS: Record<ContentStatus, StatusMeta> = {
  idea:      { label: '아이디어',  color: 'var(--text-secondary)' },
  planned:   { label: '기획 완료', color: 'var(--text-secondary)' },
  designed:  { label: '설계 완료', color: 'var(--text-secondary)' },
  ready_dev: { label: '개발 대기', color: 'var(--info)' },
  in_dev:    { label: '개발 중',   color: 'var(--info)' },
  deployed:  { label: '배포됨',    color: 'var(--success)' },
  archived:  { label: '보관',      color: 'var(--text-muted)' },
};

export const DOC_STATUS: Record<DocStatus, StatusMeta> = {
  draft:    { label: '초안',   color: 'var(--text-secondary)' },
  reviewed: { label: '검토됨', color: 'var(--info)' },
  approved: { label: '승인됨', color: 'var(--success)' },
};

export const JOB_STATUS: Record<JobStatus, StatusMeta> = {
  queued:  { label: '대기',    color: 'var(--text-secondary)' },
  running: { label: '실행 중', color: 'var(--info)' },
  done:    { label: '완료',    color: 'var(--success)' },
  failed:  { label: '실패',    color: 'var(--danger)' },
  skipped: { label: '건너뜀',  color: 'var(--text-muted)' },
};

export const DEPLOY_STATUS: Record<DeployStatus, StatusMeta> = {
  pending: { label: '대기', color: 'var(--warning)' },
  success: { label: '성공', color: 'var(--success)' },
  failed:  { label: '실패', color: 'var(--danger)' },
};

/** 상태 표시의 공통 모양: 점 + 글자 */
export function StatusText({ label, color, pulse }: StatusMeta & { pulse?: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, lineHeight: '20px', color, whiteSpace: 'nowrap' }}>
      <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 999, background: 'currentColor', flex: 'none', animation: pulse ? 'pulse 1.2s infinite' : undefined }} />
      {label}
    </span>
  );
}

interface BadgeProps { value: string; size?: 'sm' | 'md' }

export function ContentStatusBadge({ value }: BadgeProps) {
  return <StatusText {...(CONTENT_STATUS[value as ContentStatus] || CONTENT_STATUS.idea)} />;
}

export function DocStatusBadge({ value }: BadgeProps) {
  return <StatusText {...(DOC_STATUS[value as DocStatus] || DOC_STATUS.draft)} />;
}

export function JobStatusBadge({ value }: BadgeProps) {
  return <StatusText {...(JOB_STATUS[value as JobStatus] || JOB_STATUS.queued)} pulse={value === 'running'} />;
}

export function DeployStatusDot({ value }: { value: string }) {
  return <StatusText {...(DEPLOY_STATUS[value as DeployStatus] || DEPLOY_STATUS.pending)} />;
}

/** 생성 작업 종류 (backend/routes/generate.js의 job_type) */
export const JOB_TYPE_LABEL: Record<string, string> = {
  idea_expand: '아이디어 생성', plan_gen: '기획 생성', design_gen: '설계 생성', dev_request_gen: '개발 요청 생성',
};
