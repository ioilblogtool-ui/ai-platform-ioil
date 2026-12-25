'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { getActivity } from '@/lib/api';
import Card, { EmptyState, LoadError } from '@/components/Card';
import Icon from '@/components/Icon';
import { CONTENT_STATUS } from '@/components/StatusBadge';

const DOC_LABEL: Record<string, string> = { plan: '기획', design: '설계', dev_request: '개발 요청' };

function statusLabel(status: string): string {
  return (CONTENT_STATUS as Record<string, { label: string }>)[status]?.label ?? status;
}

type ActivityItem = {
  id: string;
  event_type: string;
  action?: string;
  description?: string;
  actor?: string;
  metadata?: Record<string, any>;
  created_at: string;
};

const ACTION_META: Record<string, { icon: string; label: string; color: string }> = {
  // content
  content_created:       { icon: 'layers', label: '콘텐츠 생성',       color: 'var(--text)' },
  created:               { icon: 'layers', label: '생성',              color: 'var(--text)' },
  status_changed:        { icon: 'arrow-right', label: '상태 변경',          color: 'var(--info)' },
  updated:               { icon: 'pencil', label: '정보 수정',          color: 'var(--text-secondary)' },
  // document generated — description으로 세분화
  document_generated:    { icon: 'zap', label: '문서 생성',          color: 'var(--text)' },
  plan_generated:        { icon: 'zap', label: '기획 생성',         color: 'var(--info)' },
  design_generated:      { icon: 'zap', label: '설계 생성',       color: 'var(--text-secondary)' },
  dev_request_generated: { icon: 'zap', label: '개발 요청 생성',  color: 'var(--warning)' },
  // document approved
  document_approved:     { icon: 'check', label: '문서 승인',          color: 'var(--success)' },
  document_updated:      { icon: 'pencil', label: '문서 수정',          color: 'var(--text-secondary)' },
  // ideas
  idea_generated:        { icon: 'idea', label: '아이디어 생성',      color: 'var(--text)' },
  ideas_generated:       { icon: 'idea', label: '아이디어 생성',      color: 'var(--text)' },
  // git / deploy
  git_linked:            { icon: 'branch', label: 'Git 연결',          color: 'var(--warning)' },
  deployed:              { icon: 'external', label: '배포',              color: 'var(--success)' },
  // job
  job_failed:            { icon: 'x', label: '생성 실패',          color: 'var(--danger)' },
};

function getActionMeta(action: string, description?: string) {
  // document_generated는 description으로 세분화
  if (action === 'document_generated' && description) {
    if (description.includes('plan'))        return { icon: 'zap', label: '기획 생성',        color: 'var(--info)' };
    if (description.includes('design'))      return { icon: 'zap', label: '설계 생성',      color: 'var(--text-secondary)' };
    if (description.includes('dev_request')) return { icon: 'zap', label: '개발 요청 생성', color: 'var(--warning)' };
  }
  return ACTION_META[action] || { icon: 'dot', label: action, color: 'var(--text-muted)' };
}

function formatRelative(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return '방금 전';
  if (mins < 60) return `${mins}분 전`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}시간 전`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}일 전`;
  return new Date(dateStr).toLocaleDateString('ko-KR');
}

function renderMetadata(event_type: string, meta?: Record<string, any>): string | null {
  if (!meta) return null;
  if ((event_type === 'status_changed' || (meta.from && meta.to)) && meta.from && meta.to)
    return `${statusLabel(meta.from)} → ${statusLabel(meta.to)}`;
  if (event_type === 'document_approved' && meta.from && meta.to)
    return `${statusLabel(meta.from)} → ${statusLabel(meta.to)}`;
  if (event_type === 'git_linked' && meta.branch_name) return `branch: ${meta.branch_name}`;
  if (event_type === 'deployed' && meta.platform) return `${meta.platform} / ${meta.environment || 'prod'}`;
  if (meta.tokens_used) return `${meta.tokens_used.toLocaleString()} tokens`;
  if (meta.doc_type) return `${DOC_LABEL[meta.doc_type] ?? meta.doc_type} 문서`;
  return null;
}

export default function ContentActivityPage() {
  const params = useParams();
  const id = params.id as string;

  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  const PAGE_SIZE = 30;

  useEffect(() => { loadData(0); }, [id]);

  async function loadData(offset: number) {
    setLoading(true);
    setLoadError('');
    try {
      const res = await getActivity({ content_item_id: id, limit: PAGE_SIZE + 1, offset });
      const items: ActivityItem[] = Array.isArray(res) ? res : (res?.data ?? []);
      if (offset === 0) {
        setActivities(items.slice(0, PAGE_SIZE));
      } else {
        setActivities(prev => [...prev, ...items.slice(0, PAGE_SIZE)]);
      }
      setHasMore(items.length > PAGE_SIZE);
      setPage(offset);
    } catch (e: any) { setLoadError(e.message || '잠시 후 다시 시도하세요'); }
    setLoading(false);
  }

  // Group by date
  const grouped: Record<string, ActivityItem[]> = {};
  for (const act of activities) {
    const date = new Date(act.created_at).toLocaleDateString('ko-KR');
    if (!grouped[date]) grouped[date] = [];
    grouped[date].push(act);
  }

  return (
    <div style={{ padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>

      {loading && activities.length === 0 ? (
        <Card><EmptyState icon="clock" text="로딩 중..." /></Card>
      ) : loadError && activities.length === 0 ? (
        <Card><LoadError what="활동 기록을" message={loadError} onRetry={() => loadData(0)} /></Card>
      ) : activities.length === 0 ? (
        <Card><EmptyState icon="clock" text="아직 활동 기록이 없습니다." /></Card>
      ) : (
        <div style={{ position: 'relative' }}>
          {/* Timeline line */}
          <div style={{ position: 'absolute', left: 19, top: 32, bottom: 0, width: 1, background: 'var(--surface-raised)', zIndex: 0 }} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {Object.entries(grouped).map(([date, items]) => (
              <div key={date}>
                {/* Date separator */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 0 10px', position: 'relative', zIndex: 1 }}>
                  <div style={{ width: 38, flexShrink: 0 }} />
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--bg)', padding: '2px 8px' }}>
                    {date}
                  </div>
                </div>

                {items.map(act => {
                  const meta = getActionMeta(act.event_type, act.description);
                  const detail = renderMetadata(act.event_type, act.metadata);
                  return (
                    <div key={act.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, paddingBottom: 14, position: 'relative', zIndex: 1 }}>
                      {/* Icon dot */}
                      <div style={{
                        width: 38, height: 38, flexShrink: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        borderRadius: '50%',
                        background: `color-mix(in srgb, ${meta.color} 10%, transparent)`,
                        border: `1px solid color-mix(in srgb, ${meta.color} 15%, transparent)`,
                        fontSize: 13, color: meta.color,
                      }}>
                        <Icon name={meta.icon} />
                      </div>

                      {/* Content */}
                      <div style={{ flex: 1, paddingTop: 8, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 13, color: 'var(--text)', fontWeight: 500 }}>{meta.label}</span>
                          {detail && (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '1px 8px' }}>
                              {detail}
                            </span>
                          )}
                          <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>{formatRelative(act.created_at)}</span>
                        </div>
                        {act.actor && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>{act.actor}</div>
                        )}
                        {act.metadata?.notes && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6, padding: '6px 10px', background: 'var(--surface)', borderRadius: 8, borderLeft: '2px solid var(--border)' }}>
                            {act.metadata.notes}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {loadError && <LoadError what="다음 기록을" message={loadError} onRetry={() => loadData(page + PAGE_SIZE)} />}
          {hasMore && !loadError && (
            <div style={{ marginTop: 8, textAlign: 'center' }}>
              <button
                onClick={() => loadData(page + PAGE_SIZE)}
                disabled={loading}
                style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '7px 18px', cursor: 'pointer' }}
              >
                {loading ? '로딩 중...' : '더 보기'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
