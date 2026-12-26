'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getJobs, getJobStats, retryJob, skipJob } from '@/lib/api';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import { JOB_TYPE_LABEL, JobStatusBadge, JOB_STATUS } from '@/components/StatusBadge';
import PageHeader from '@/components/PageHeader';
import { SkeletonRows } from '@/components/Skeleton';
import Icon from '@/components/Icon';
import { clickable } from '@/lib/clickable';

type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped';

const STATUSES: JobStatus[] = ['queued', 'running', 'done', 'failed', 'skipped'];

// 머리글과 행이 같은 열 너비를 쓴다. 창이 이보다 좁으면 표만 가로로 스크롤한다
const COLUMNS = '88px minmax(0, 1fr) 112px 72px 136px 152px';

export default function JobsPage() {
  return <Suspense fallback={null}><LinkedJobs /></Suspense>;
}

/** 통합 홈에서 ?status=failed로 열면 실패한 작업만 보인다 */
function LinkedJobs() {
  const linked = useSearchParams().get('status');
  return <Jobs initialFilter={STATUSES.find((s) => s === linked) ?? 'all'} />;
}

function Jobs({ initialFilter }: { initialFilter: JobStatus | 'all' }) {
  const router = useRouter();
  const [jobs, setJobs] = useState<any[]>([]);
  // 상태별 전체 개수. 아직 모르거나 불러오지 못했으면 null (카드에 –)
  const [stats, setStats] = useState<Record<JobStatus, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState<JobStatus | 'all'>(initialFilter);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [skipping, setSkipping] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const shownFilter = useRef(filter);

  const loadJobs = useCallback(async () => {
    // 목록은 필터와 50건 한도로 잘리므로 카드의 개수는 따로 센다
    getJobStats().then(setStats, () => setStats(null));
    try {
      const params = filter !== 'all' ? { status: filter as JobStatus, limit: 50 } : { limit: 50 };
      const res = await getJobs(params);
      if (shownFilter.current !== filter) return; // 그사이 필터를 바꿨으면 버린다
      setJobs(Array.isArray(res) ? res : (res?.data ?? []));
      setLoadError('');
    } catch (e: any) {
      if (shownFilter.current !== filter) return;
      setLoadError(e.message || '잠시 후 다시 시도하세요');
    }
    setLoading(false);
  }, [filter]);

  useEffect(() => { shownFilter.current = filter; loadJobs(); }, [filter, loadJobs]);

  // Auto-refresh when there are running/queued jobs
  useEffect(() => {
    if (!autoRefresh) return;
    const hasActive = jobs.some(j => j.status === 'running' || j.status === 'queued')
      || (stats !== null && stats.running + stats.queued > 0);
    if (!hasActive) return;
    const timer = setInterval(loadJobs, 4000);
    return () => clearInterval(timer);
  }, [jobs, stats, autoRefresh, loadJobs]);

  async function handleRetry(jobId: string) {
    setRetrying(jobId);
    try {
      await retryJob(jobId);
      await loadJobs();
    } catch (e: any) { alert(e.message); }
    setRetrying(null);
  }

  async function handleSkip(jobId: string) {
    setSkipping(jobId);
    try {
      await skipJob(jobId);
      await loadJobs();
    } catch (e: any) { alert(e.message); }
    setSkipping(null);
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="작업" badge="AI 생성 작업 이력" />

      <div style={{ flex: 1, overflow: 'auto', padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* Stats row */}
        <div className="ui-grid ui-grid-2" style={{ '--cols': 'repeat(5, 1fr)', gap: 10 }}>
          {STATUSES.map(s => {
            const m = JOB_STATUS[s];
            return (
              <div key={s} {...clickable(() => setFilter(filter === s ? 'all' : s))} style={{
                padding: '14px 18px', borderRadius: 12, cursor: 'pointer',
                background: filter === s ? `color-mix(in srgb, ${m.color} 10%, transparent)` : 'var(--surface)',
                border: filter === s ? `1px solid color-mix(in srgb, ${m.color} 19%, transparent)` : '1px solid var(--border)',
                transition: 'all 0.15s',
              }}>
                <div style={{ fontSize: 24, fontWeight: 600, color: stats && stats[s] > 0 ? m.color : 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{stats ? stats[s] : '–'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{m.label}</div>
              </div>
            );
          })}
        </div>

        {/* Controls */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div className="ui-wrap" style={{ display: 'flex', gap: 6 }}>
            {(['all', 'queued', 'running', 'done', 'failed', 'skipped'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)} style={{
                padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                background: filter === f ? 'var(--surface-raised)' : 'var(--surface)',
                border: filter === f ? '1px solid var(--border-strong)' : '1px solid var(--border)',
                color: filter === f ? 'var(--text)' : 'var(--text-muted)',
              }}>{f === 'all' ? '전체' : JOB_STATUS[f]?.label || f}</button>
            ))}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            <button aria-pressed={autoRefresh} onClick={() => setAutoRefresh(p => !p)} className="ui-btn ui-btn-sm ui-btn-ghost">
              자동 새로고침 {autoRefresh ? '켜짐' : '꺼짐'}
            </button>
            <Button variant="ghost" size="sm" onClick={loadJobs}><Icon name="refresh" /> 새로고침</Button>
          </div>
        </div>

        {/* Jobs Table */}
        {loading ? (
          <Card style={{ padding: 0, overflow: 'auto', maxHeight: 'calc(100vh - 300px)' }}>
            <SkeletonRows rows={8} cols={6} />
          </Card>
        ) : loadError ? (
          <Card><LoadError what="작업을" message={loadError} onRetry={loadJobs} /></Card>
        ) : jobs.length === 0 ? (
          <Card><EmptyState icon="clock" text="작업이 없습니다" /></Card>
        ) : (
          <Card style={{ padding: 0, overflowX: 'auto', flexShrink: 0 }}><div className="ui-list" style={{ '--list-min': '760px' }}>
            {/* Table header */}
            <div className="ui-list-row ui-list-head" style={{
              '--cols': COLUMNS,
              padding: '10px 18px', borderBottom: '1px solid var(--border)',
              fontSize: 12, color: 'var(--text-muted)',
              position: 'sticky', top: 0, zIndex: 1, background: 'var(--surface)',
            }}>
              <span>상태</span><span>콘텐츠</span><span>유형</span><span>모델</span><span>시간</span><span></span>
            </div>
            {jobs.map((job, i) => (
              <div key={job.id} className="ui-list-row" style={{
                '--cols': COLUMNS,
                padding: '12px 18px', alignItems: 'center',
                borderBottom: i < jobs.length - 1 ? '1px solid var(--border)' : 'none',
                background: i % 2 === 0 ? 'transparent' : 'var(--surface)',
              }}>
                <div><JobStatusBadge value={job.status} size="sm" /></div>
                <div
                  className="ui-cell-main"
                  {...clickable(() => job.content_item_id && router.push(`/contents/${job.content_item_id}/overview`))}
                  style={{ fontSize: 12, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: job.content_item_id ? 'pointer' : 'default', paddingRight: 12 }}
                >
                  {job.content_items?.title || job.content_item_id || '—'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{JOB_TYPE_LABEL[job.job_type] || job.job_type || '—'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{job.model || '—'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{new Date(job.created_at).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                  {job.status === 'failed' && <>
                    <Button size="sm" onClick={() => handleRetry(job.id)} disabled={retrying === job.id || skipping === job.id}>{retrying === job.id ? '처리 중' : '다시 시도'}</Button>
                    <Button size="sm" variant="ghost" onClick={() => handleSkip(job.id)} disabled={skipping === job.id || retrying === job.id}>{skipping === job.id ? '처리 중' : '건너뛰기'}</Button>
                  </>}
                  {job.status === 'queued' && (
                    <Button size="sm" variant="ghost" onClick={() => handleSkip(job.id)} disabled={skipping === job.id}>{skipping === job.id ? '처리 중' : '건너뛰기'}</Button>
                  )}
                </div>
              </div>
            ))}
          </div></Card>
        )}

        {/* Error details for failed jobs (skipped 제외) */}
        {jobs.some(j => j.status === 'failed' && j.error_message) && (
          <Card>
            <CardHeader><CardTitle>실패한 작업 오류</CardTitle></CardHeader>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {jobs.filter(j => j.status === 'failed' && j.error_message).map(job => (
                <div key={job.id} style={{ padding: '10px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 35%, transparent)' }}>
                  <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 4 }}>{JOB_TYPE_LABEL[job.job_type] || job.job_type}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', whiteSpace: 'pre-wrap' }}>{job.error_message}</div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
