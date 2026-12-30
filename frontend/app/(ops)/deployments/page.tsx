'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getDeployments, markDeploymentSuccess } from '@/lib/api';
import Card, { EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import { DeployStatusDot } from '@/components/StatusBadge';
import PageHeader from '@/components/PageHeader';
import { SkeletonRows } from '@/components/Skeleton';
import Icon from '@/components/Icon';
import { useLatest } from '@/hooks/useLatest';
import { clickable } from '@/lib/clickable';

type Platform = 'cloudflare' | 'vercel' | 'railway' | 'other';
type Environment = 'prod' | 'staging' | 'dev';
type DeployStatus = 'pending' | 'success' | 'failed';

const PLATFORM_META: Record<string, { label: string; color: string }> = {
  cloudflare: { label: 'Cloudflare', color: 'var(--warning)' },
  vercel:     { label: 'Vercel',     color: 'var(--text)' },
  railway:    { label: 'Railway',    color: 'var(--text-secondary)' },
  other:      { label: '기타',      color: 'var(--text-secondary)' },
};

const ENV_META: Record<string, { label: string; color: string }> = {
  prod:    { label: '운영', color: 'var(--success)' },
  staging: { label: '스테이징',   color: 'var(--warning)' },
  dev:     { label: '개발',       color: 'var(--info)' },
};

const STATUS_LABEL: Record<string, string> = { pending: '대기', success: '성공', failed: '실패' };

// 머리글과 행이 같은 열 너비를 쓴다. 창이 이보다 좁으면 표만 가로로 스크롤한다
const COLUMNS = 'minmax(0, 1fr) 96px 72px 80px 84px';
const ellipsis: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

const PAGE = 100; // 처음에 받는 배포 수, '더 보기'로 늘어나는 수

type Stats = { total: number; status: Record<string, number>; platform: Record<string, number> };

export default function DeploymentsPage() {
  const router = useRouter();
  const [deployments, setDeployments] = useState<any[]>([]);
  // 필터와 관계없는 전체 개수. 아직 모르면 null (카드에 –)
  const [stats, setStats] = useState<Stats | null>(null);
  const [total, setTotal] = useState(0); // 지금 필터에 맞는 전체 개수
  const [limit, setLimit] = useState(PAGE);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState<DeployStatus | 'all'>('all');
  const [markingSuccess, setMarkingSuccess] = useState<string | null>(null);

  const begin = useLatest();

  useEffect(() => { loadDeployments(); }, [statusFilter, limit]);

  async function loadDeployments() {
    const isLatest = begin();
    if (!loadingMore) setLoading(true); // 더 보기는 보던 목록을 그대로 두고 뒤에 붙인다
    setLoadError('');
    try {
      const params: any = { limit, stats: 1 };
      if (statusFilter !== 'all') params.status = statusFilter;
      const res = await getDeployments(params);
      if (isLatest()) {
        const rows = res?.data ?? [];
        setDeployments(rows);
        setTotal(res?.total ?? rows.length);
        setStats(res?.stats ?? null);
      }
    } catch (e: any) { if (isLatest()) setLoadError(e.message || '잠시 후 다시 시도하세요'); }
    if (isLatest()) { setLoading(false); setLoadingMore(false); }
  }

  function changeFilter(next: DeployStatus | 'all') {
    setStatusFilter(next);
    setLimit(PAGE);
    setLoadingMore(false);
  }

  async function handleMarkSuccess(depId: string) {
    const url = prompt('배포 URL을 입력하세요 (선택사항):');
    if (url === null) return; // 취소
    setMarkingSuccess(depId);
    try {
      await markDeploymentSuccess(depId, url || undefined);
      await loadDeployments();
    } catch (e: any) { alert(e.message); }
    setMarkingSuccess(null);
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="배포" badge={stats ? `${stats.total.toLocaleString()}개` : undefined} />

      <div style={{ flex: 1, overflow: 'auto', padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* Stats row */}
        <div className="ui-grid ui-grid-2" style={{ '--cols': 'repeat(4, 1fr)', gap: 10 }}>
          {[
            { label: '전체', value: stats?.total, color: 'var(--text)' },
            { label: '성공', value: stats ? stats.status.success ?? 0 : undefined, color: 'var(--success)' },
            { label: '대기', value: stats ? stats.status.pending ?? 0 : undefined, color: 'var(--warning)' },
            { label: '실패', value: stats ? stats.status.failed ?? 0 : undefined, color: 'var(--danger)' },
          ].map(s => (
            <div key={s.label} style={{ padding: '14px 18px', borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 24, fontWeight: 600, color: s.value ? s.color : 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{s.value?.toLocaleString() ?? '–'}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Platform breakdown */}
        {stats && stats.total > 0 && (
          <div className="ui-wrap" style={{ display: 'flex', gap: 8 }}>
            {Object.entries(stats.platform).map(([platform, count]) => {
              const m = PLATFORM_META[platform] || PLATFORM_META.other;
              return (
                <div key={platform} style={{ padding: '6px 14px', borderRadius: 8, background: `color-mix(in srgb, ${m.color} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${m.color} 15%, transparent)`, fontSize: 12 }}>
                  <span style={{ color: m.color }}>{m.label}</span>
                  <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>{count}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Filters + Refresh */}
        <div className="ui-wrap" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {(['all', 'success', 'pending', 'failed'] as const).map(f => (
            <button key={f} onClick={() => changeFilter(f)} style={{
              padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
              background: statusFilter === f ? 'var(--surface-raised)' : 'var(--surface)',
              border: statusFilter === f ? '1px solid var(--border-strong)' : '1px solid var(--border)',
              color: statusFilter === f ? 'var(--text)' : 'var(--text-muted)',
            }}>{f === 'all' ? '전체' : STATUS_LABEL[f]}</button>
          ))}
          <div style={{ marginLeft: 'auto' }}>
            <Button variant="ghost" size="sm" onClick={loadDeployments}><Icon name="refresh" /> 새로고침</Button>
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <SkeletonRows rows={7} cols={5} />
          </Card>
        ) : loadError ? (
          <Card><LoadError what="배포 이력을" message={loadError} onRetry={loadDeployments} /></Card>
        ) : deployments.length === 0 ? (
          <Card><EmptyState icon="external" text="배포 이력이 없습니다" /></Card>
        ) : (
          <Card style={{ padding: 0, overflowX: 'auto', flexShrink: 0 }}><div className="ui-list" style={{ '--list-min': '560px' }}>
            <div className="ui-list-row ui-list-head" style={{
              '--cols': COLUMNS,
              padding: '10px 18px', borderBottom: '1px solid var(--border)',
              fontSize: 12, color: 'var(--text-muted)',
            }}>
              <span>콘텐츠</span><span>플랫폼</span><span>환경</span><span>상태</span><span></span>
            </div>
            {deployments.map((dep, i) => {
              const pm = PLATFORM_META[dep.platform] || PLATFORM_META.other;
              const em = ENV_META[dep.environment] || ENV_META.prod;
              return (
                <div key={dep.id} className="ui-list-row" style={{
                  '--cols': COLUMNS,
                  padding: '12px 18px', alignItems: 'center',
                  borderBottom: i < deployments.length - 1 ? '1px solid var(--border)' : 'none',
                  background: i % 2 === 0 ? 'transparent' : 'var(--surface)',
                }}>
                  <div className="ui-cell-main" style={{ minWidth: 0, paddingRight: 12 }}>
                    <div
                      {...clickable(dep.content_item_id && (() => router.push(`/contents/${dep.content_item_id}/deploy`)))}
                      style={{ ...ellipsis, fontSize: 13, color: 'var(--text)', cursor: dep.content_item_id ? 'pointer' : 'default' }}
                    >
                      {dep.content_items?.title || dep.content_item_id?.slice(0, 8) || '—'}
                    </div>
                    {dep.deploy_url && (
                      <a href={dep.deploy_url} target="_blank" rel="noreferrer" style={{ ...ellipsis, display: 'block', marginTop: 2, fontSize: 12, color: 'var(--info)', fontFamily: 'var(--font-mono)' }}>
                        {dep.deploy_url}
                      </a>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: pm.color, fontWeight: 500 }}>{pm.label}</div>
                  <div style={{ fontSize: 12, color: em.color, background: `color-mix(in srgb, ${em.color} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${em.color} 15%, transparent)`, borderRadius: 8, padding: '2px 8px', display: 'inline-block', width: 'fit-content' }}>{em.label}</div>
                  <div><DeployStatusDot value={dep.status} /></div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    {dep.status === 'pending' && (
                      <button onClick={() => handleMarkSuccess(dep.id)} disabled={markingSuccess === dep.id} style={{
                        fontSize: 12, color: 'var(--success)', background: 'color-mix(in srgb, var(--success) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)',
                        borderRadius: 8, padding: '3px 8px', cursor: 'pointer',
                      }}>
                        {markingSuccess === dep.id ? '...' : <><Icon name="check" /> 성공</>}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div></Card>
        )}

        {!loading && !loadError && total > deployments.length && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 12, color: 'var(--text-muted)' }}>
            <span>{total.toLocaleString()}개 중 최근 {deployments.length.toLocaleString()}개</span>
            <Button variant="ghost" size="sm" disabled={loadingMore} onClick={() => { setLoadingMore(true); setLimit(limit + PAGE); }}>{loadingMore ? '불러오는 중' : '이전 배포 더 보기'}</Button>
          </div>
        )}
      </div>
    </div>
  );
}
