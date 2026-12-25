'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  getContentStats, getContents, getJobs, getDeployments, getDocuments, autoGenerateIdeas, retryJob,
} from '@/lib/api';
import PageHeader from '@/components/PageHeader';
import Card, { CardHeader, CardTitle, LinkButton, EmptyState, LoadError } from '@/components/Card';
import { JOB_TYPE_LABEL, ContentStatusBadge, DocStatusBadge, DeployStatusDot, JobStatusBadge, CONTENT_STATUS, StatusText } from '@/components/StatusBadge';
import Button from '@/components/Button';
import { SkeletonStat, SkeletonTableRows } from '@/components/Skeleton';
import Icon from '@/components/Icon';
import { clickable, clickableRow } from '@/lib/clickable';

type ContentStatus = 'idea' | 'planned' | 'designed' | 'ready_dev' | 'in_dev' | 'deployed';

const PIPELINE_ORDER: ContentStatus[] = ['idea', 'planned', 'designed', 'ready_dev', 'in_dev', 'deployed'];

const NOT_LOADED = '불러오지 못했습니다';

export default function DashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<Record<string, number>>({});
  const [recentContents, setRecentContents] = useState<any[]>([]);
  const [recentDocs, setRecentDocs] = useState<any[]>([]);
  const [failedJobs, setFailedJobs] = useState<any[]>([]);
  const [recentDeploys, setRecentDeploys] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // 불러오지 못한 부분. '없습니다'나 0으로 보이지 않게 구분한다
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [generating, setGenerating] = useState(false);
  const [autoResult, setAutoResult] = useState<any>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  useEffect(() => { loadAll(); }, []);

  async function loadAll() {
    setLoading(true);
    const [statsRes, contentsRes, docsRes, jobsRes, deploysRes] = await Promise.allSettled([
      getContentStats(),
      getContents({ limit: 5 }),
      getDocuments({ limit: 5 } as any),
      getJobs({ status: 'failed', limit: 5 }),
      getDeployments({ limit: 5 }),
    ]);
    setFailed(new Set(Object.entries({ stats: statsRes, contents: contentsRes, docs: docsRes, jobs: jobsRes, deploys: deploysRes })
      .filter(([, res]) => res.status === 'rejected').map(([name]) => name)));
    if (statsRes.status === 'fulfilled') setStats(statsRes.value || {});
    if (contentsRes.status === 'fulfilled') setRecentContents((contentsRes.value?.data || []).slice(0, 5));
    if (docsRes.status === 'fulfilled') setRecentDocs((docsRes.value?.data || []).slice(0, 4));
    if (jobsRes.status === 'fulfilled') setFailedJobs(jobsRes.value?.data || []);
    if (deploysRes.status === 'fulfilled') setRecentDeploys((deploysRes.value?.data || []).slice(0, 4));
    setLoading(false);
  }

  async function handleAutoGenerate() {
    setGenerating(true);
    setAutoResult(null);
    try {
      const res = await autoGenerateIdeas();
      setAutoResult(res);
      await loadAll(); // 통계 새로고침
    } catch (e: any) {
      alert(`생성 실패: ${e.message}`);
    }
    setGenerating(false);
  }

  async function handleRetry(jobId: string) {
    setRetrying(jobId);
    try {
      await retryJob(jobId);
      setFailedJobs(prev => prev.filter(j => j.id !== jobId)); // 진행 상황은 작업 화면에서 본다
    } catch (e: any) { alert(e.message); }
    setRetrying(null);
  }

  const totalActive = PIPELINE_ORDER.reduce((s, k) => s + (stats[k] || 0), 0);
  const pipelineTotal = Math.max(totalActive, 1);

  return (
    <>
      <PageHeader
        title="대시보드"
        badge={failed.has('stats') ? undefined : `진행 중 ${totalActive}개`}
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" onClick={handleAutoGenerate} disabled={generating}>
              {generating ? (
                <><Icon name="refresh" /> 생성 중</>
              ) : <><Icon name="zap" /> 오늘의 아이디어 생성</>}
            </Button>
            <Button variant="primary" onClick={() => router.push('/contents/new')}>
              <Icon name="plus" /> 새 콘텐츠
            </Button>
          </div>
        }
      />

      <main style={{ flex: 1, overflow: 'auto', padding: '24px 32px 40px' }}>

        {/* 자동 생성 결과 */}
        {generating && (
          <div style={{ marginBottom: 20, padding: '20px 24px', borderRadius: 12, background: 'var(--surface-raised)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ width: 16, height: 16, border: '2px solid var(--text)', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite', flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 500 }}>오늘의 아이디어를 생성하고 있습니다...</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>기존 콘텐츠 중복 검사 → 아이디어 생성 → Ideas 자동 등록 순으로 진행됩니다 (약 20~30초)</div>
            </div>
          </div>
        )}

        {autoResult && !generating && (
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ color: 'var(--success)' }}><Icon name="check" /></span>
              오늘의 카테고리: <span style={{ color: 'var(--text)', fontWeight: 500 }}>{autoResult.today_category}</span>
              <span style={{ marginLeft: 'auto', cursor: 'pointer', color: 'var(--text-muted)' }} {...clickable(() => setAutoResult(null))}><Icon name="x" /></span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {autoResult.items?.map((r: any) => (
                <div key={r.item.id} style={{ padding: '18px 20px', borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)', cursor: 'pointer' }}
                  {...clickable(() => router.push(`/contents/${r.item.id}/overview`))}>
                  {/* 헤더 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <span style={{ fontSize: 12, color: r.item.content_type === 'report' ? 'var(--text-secondary)' : 'var(--info)', background: r.item.content_type === 'report' ? 'var(--surface-raised)' : 'color-mix(in srgb, var(--info) 10%, transparent)', border: `1px solid ${r.item.content_type === 'report' ? 'var(--border-strong)' : 'color-mix(in srgb, var(--info) 35%, transparent)'}`, borderRadius: 8, padding: '2px 8px' }}>
                      {r.item.content_type === 'report' ? <><Icon name="chart" /> 리포트</> : <><Icon name="calculator" /> 계산기</>}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.item.category}</span>
                  </div>
                  {/* 제목 */}
                  <div style={{ fontSize: 14, color: 'var(--text)', fontWeight: 600, marginBottom: 6, lineHeight: 1.4 }}>{r.item.title}</div>
                  {/* 아이디어 요약 */}
                  {r.idea?.result_summary && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: 10, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {r.idea.result_summary}
                    </div>
                  )}
                  {/* 점수 */}
                  {r.scores && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 10 }}>
                      {[
                        { key: 'search',        label: '검색성', color: 'var(--info)' },
                        { key: 'revenue',       label: '수익화', color: 'var(--success)' },
                        { key: 'internal_link', label: '내부링크', color: 'var(--text-secondary)' },
                        { key: 'difficulty',    label: '난이도', color: 'var(--warning)' },
                      ].map(({ key, label, color }) => (
                        <div key={key} style={{ textAlign: 'center' }}>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 3 }}>{label}</div>
                          <div style={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
                            {[1,2,3,4,5].map(i => (
                              <div key={i} style={{ width: 6, height: 6, borderRadius: 1, background: i <= (r.scores[key] || 0) ? color : 'var(--surface-raised)' }} />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* 제휴 힌트 */}
                  {r.affiliate_hint && (
                    <div style={{ fontSize: 12, color: 'var(--text)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 8px', marginBottom: 10 }}>
                      <Icon name="wallet" /> {r.affiliate_hint}
                    </div>
                  )}
                  <div style={{ fontSize: 12, color: 'var(--info)', textAlign: 'right' }}>상세 보기 <Icon name="arrow-right" /></div>
                </div>
              ))}
            </div>
          </div>
        )}


        {!loading && failed.size > 0 && (
          <Card style={{ padding: 0, marginBottom: 20 }}><LoadError what="일부 정보를" onRetry={loadAll} /></Card>
        )}

        {/* KPI Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 20 }}>
          {PIPELINE_ORDER.map((status) => {
            const meta = CONTENT_STATUS[status];
            const count = stats[status] || 0;
            return (
              <Card key={status} onClick={() => router.push(`/contents?status=${status}`)} style={{ padding: 16 }}>
                <StatusText label={meta.label} color={meta.color} />
                {loading ? (
                  <SkeletonStat />
                ) : (
                  <div style={{ marginTop: 8, fontSize: 24, lineHeight: '32px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{failed.has('stats') ? '–' : count}</div>
                )}
              </Card>
            );
          })}
        </div>

        {/* Pipeline + Quick Actions */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', gap: 16, marginBottom: 16 }}>

          <Card>
            <CardHeader>
              <CardTitle>진행 단계</CardTitle>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{totalActive}개</span>
            </CardHeader>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {PIPELINE_ORDER.map(status => {
                const meta = CONTENT_STATUS[status];
                const count = stats[status] || 0;
                const pct = Math.round((count / pipelineTotal) * 100);
                return (
                  <div key={status} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 66, fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{meta.label}</div>
                    <div style={{ flex: 1, height: 5, background: 'var(--surface-raised)', borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{
                        height: '100%', borderRadius: 4,
                        width: `${Math.max(pct, count > 0 ? 3 : 0)}%`,
                        background: meta.color,
                        transition: 'width 0.6s ease',
                      }} />
                    </div>
                    <div style={{ width: 24, textAlign: 'right', fontSize: 12, fontFamily: 'var(--font-mono)', color: count > 0 ? meta.color : 'var(--text-muted)' }}>
                      {count}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <CardHeader><CardTitle>바로 가기</CardTitle></CardHeader>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {[
                { icon: 'plus', label: '새 콘텐츠', href: '/contents/new' },
                { icon: 'zap', label: '기획 생성', href: '/contents' },
                { icon: 'upload', label: '배포 등록', href: '/deployments' },
                { icon: 'clock', label: '작업 보기', href: '/jobs' },
                { icon: 'file', label: '문서 보기', href: '/documents' },
              ].map(a => (
                <button key={a.label} onClick={() => router.push(a.href)} className="ui-nav">
                  <Icon name={a.icon} />
                  {a.label}
                </button>
              ))}
            </div>
          </Card>
        </div>

        {/* Recent Docs + Failed Jobs */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16, marginBottom: 16 }}>

          <Card>
            <CardHeader>
              <CardTitle>최근 문서</CardTitle>
              <LinkButton onClick={() => router.push('/documents')}>전체 보기 <Icon name="arrow-right" /></LinkButton>
            </CardHeader>
            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '4px 0' }}>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="ui-skeleton" style={{ height: 32, borderRadius: 8, opacity: 1 - i * 0.15 }} />
                ))}
              </div>
            ) : recentDocs.length === 0 ? <EmptyState icon="file" text={failed.has('docs') ? NOT_LOADED : '문서가 없습니다'} /> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {recentDocs.map(doc => {
                  const label = ({ plan: '기획', design: '설계', dev_request: '개발 요청' } as Record<string, string>)[doc.doc_type] ?? doc.doc_type;
                  return (
                    <div key={doc.id} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '7px 10px', borderRadius: 8,
                      background: 'var(--surface)',
                    }}>
                      <span style={{ width: 56, fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{label}</span>
                      <span style={{ flex: 1, color: 'var(--text-secondary)', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {doc.file_path?.split('/').pop() || (doc.content_items?.title || doc.content_item?.title || '제목 없음')}
                      </span>
                      <DocStatusBadge value={doc.status} />
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>실패한 작업</CardTitle>
              <LinkButton onClick={() => router.push('/jobs?status=failed')}>
                {failedJobs.length > 0 && <span style={{ color: 'var(--danger)', marginRight: 2 }}><Icon name="alert" /> {failedJobs.length}</span>}
                전체 보기 <Icon name="arrow-right" />
              </LinkButton>
            </CardHeader>
            {loading || failed.has('jobs') ? (
              <EmptyState icon="clock" text={loading ? '불러오는 중' : NOT_LOADED} />
            ) : failedJobs.length === 0 ? (
              <EmptyState icon="check" text="실패한 작업이 없습니다" positive />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {failedJobs.map(job => (
                  <div key={job.id} style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10,
                    padding: '7px 10px', borderRadius: 8,
                    background: 'color-mix(in srgb, var(--danger) 10%, transparent)',
                  }}>
                    <span style={{ fontSize: 12, color: 'var(--danger)', flexShrink: 0, marginTop: 2 }}><Icon name="alert" /></span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {JOB_TYPE_LABEL[job.job_type] ?? job.job_type} · {job.content_items?.title || ''}
                      </div>
                      {job.error_message && (
                        <div style={{ fontSize: 12, color: 'var(--danger)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {job.error_message}
                        </div>
                      )}
                    </div>
                    <Button size="sm" onClick={() => handleRetry(job.id)} disabled={retrying !== null}>{retrying === job.id ? '처리 중' : '다시 시도'}</Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Recent Contents */}
        <Card style={{ marginBottom: 16 }}>
          <CardHeader>
            <CardTitle>최근 콘텐츠</CardTitle>
            <LinkButton onClick={() => router.push('/contents')}>전체 보기 <Icon name="arrow-right" /></LinkButton>
          </CardHeader>
          {loading ? (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody><SkeletonTableRows rows={5} cols={5} /></tbody>
              </table>
            ) : recentContents.length === 0 ? <EmptyState icon="list" text={failed.has('contents') ? NOT_LOADED : '콘텐츠를 추가해보세요'} /> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  {['제목', '유형', '카테고리', '상태', '수정일'].map(h => (
                    <th key={h} style={{ padding: '5px 10px', textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recentContents.map(c => (
                  <tr key={c.id} {...clickableRow(() => router.push(`/contents/${c.id}/overview`))}
                    className="ui-row" style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '9px 10px', fontSize: 13, color: 'var(--text)', maxWidth: 240 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>{c.title}</span>
                    </td>
                    <td style={{ padding: '9px 10px', fontSize: 12, color: 'var(--text-muted)' }}>{c.content_type === 'report' ? '리포트' : '계산기'}</td>
                    <td style={{ padding: '9px 10px', fontSize: 12, color: 'var(--text-muted)' }}>{c.category}</td>
                    <td style={{ padding: '9px 10px' }}><ContentStatusBadge value={c.status} size="sm" /></td>
                    <td style={{ padding: '9px 10px', fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {c.updated_at ? new Date(c.updated_at).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' }) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {/* Recent Deployments */}
        <Card>
          <CardHeader>
            <CardTitle>최근 배포</CardTitle>
            <LinkButton onClick={() => router.push('/deployments')}>전체 보기 <Icon name="arrow-right" /></LinkButton>
          </CardHeader>
          {recentDeploys.length === 0 ? <EmptyState icon="upload" text={loading ? '불러오는 중' : failed.has('deploys') ? NOT_LOADED : '배포 이력이 없습니다'} /> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {recentDeploys.map(dep => (
                <div key={dep.id} style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: '8px 10px', borderRadius: 8, background: 'var(--surface)',
                }}>
                  <DeployStatusDot value={dep.status} />
                  <span style={{ flex: 1, color: 'var(--text-secondary)', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {dep.content_items?.title || 'Unknown'}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', padding: '2px 7px', border: '1px solid var(--border)', borderRadius: 4 }}>
                    {dep.platform}
                  </span>
                  {dep.deploy_url && (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}>
                      {dep.deploy_url}
                    </span>
                  )}
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                    {dep.deployed_at ? new Date(dep.deployed_at).toLocaleDateString('ko-KR') : '-'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

      </main>
    </>
  );
}
