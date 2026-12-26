'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getContents, getContentStats } from '@/lib/api';
import PageHeader from '@/components/PageHeader';
import Card, { EmptyState } from '@/components/Card';
import Button from '@/components/Button';
import { ContentStatusBadge, CONTENT_STATUS, StatusText } from '@/components/StatusBadge';
import { SkeletonTableRows } from '@/components/Skeleton';
import Icon from '@/components/Icon';
import { clickableRow } from '@/lib/clickable';

type ContentStatus = 'idea' | 'planned' | 'designed' | 'ready_dev' | 'in_dev' | 'deployed' | 'archived';

const STATUS_LIST: ContentStatus[] = ['idea', 'planned', 'designed', 'ready_dev', 'in_dev', 'deployed', 'archived'];
const TYPE_LIST = ['calculator', 'report'];
const TYPE_LABEL: Record<string, string> = { calculator: '계산기', report: '리포트' };
const PRIORITY_LABEL: Record<number, { label: string; color: string }> = {
  2: { label: '높음', color: 'var(--text)' },
  1: { label: '보통', color: 'var(--text-secondary)' },
  0: { label: '낮음', color: 'var(--text-muted)' },
};

export default function ContentsPage() {
  return (
    <Suspense fallback={<div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 13 }}>불러오는 중</div>}>
      <ContentsInner />
    </Suspense>
  );
}

function ContentsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>(searchParams.get('status') || '');
  const [contentType, setContentType] = useState('');
  const [page, setPage] = useState(0);
  const LIMIT = 20;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getContents({
        search: search || undefined,
        status: (status as ContentStatus) || undefined,
        content_type: (contentType as any) || undefined,
        limit: LIMIT,
        offset: page * LIMIT,
      });
      setItems(res.data || []);
      setTotal(res.total || 0);
    } catch (e: any) {
      setError(e.message || '데이터 로드 실패');
      setItems([]);
    }
    setLoading(false);
  }, [search, status, contentType, page]);

  useEffect(() => { load(); }, [load]);

  // 단계별 개수. 못 불러오면 요약 줄만 숨긴다
  useEffect(() => { getContentStats().then(setStats).catch(() => setStats(null)); }, []);

  // 검색 debounce
  const [searchInput, setSearchInput] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const clearFilters = () => {
    setSearchInput(''); setSearch('');
    setStatus(''); setContentType(''); setPage(0);
  };

  const hasFilter = searchInput || status || contentType;
  const totalPages = Math.ceil(total / LIMIT);

  return (
    <>
      <PageHeader
        title="콘텐츠"
        badge={`${total}개`}
        actions={
          <Button variant="primary" onClick={() => router.push('/contents/new')}>
            <Icon name="plus" /> 새 콘텐츠
          </Button>
        }
      />

      <main style={{ flex: 1, overflow: 'auto', padding: '20px 32px 40px' }}>

        {/* Error Banner */}
        {error && (
          <div style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 8, background: 'color-mix(in srgb, var(--danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 35%, transparent)', display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <span style={{ color: 'var(--danger)', fontSize: 13, flexShrink: 0 }}><Icon name="alert" /></span>
            <div>
              <div style={{ color: 'var(--danger)', fontSize: 12, fontWeight: 500 }}>데이터 로드 실패</div>
              <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 2, fontFamily: 'var(--font-mono)' }}>{error}</div>
              {error.includes('relation') && (
                <div style={{ color: 'var(--warning)', fontSize: 12, marginTop: 6 }}>
                  DB 스키마가 적용되지 않았을 수 있습니다. <code>supabase/migrations/</code>를 운영에 적용해주세요 (<code>supabase db push --remote</code>).
                </div>
              )}
            </div>
          </div>
        )}

        {/* 단계별 개수: 누르면 그 단계만 본다 */}
        {stats && (
          <div role="group" aria-label="단계별 개수" style={{ display: 'flex', flexWrap: 'wrap', gap: 1, marginBottom: 16, background: 'var(--border)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
            {STATUS_LIST.map(s => (
              <button key={s} type="button" className="ui-stage" aria-pressed={status === s}
                onClick={() => { setStatus(status === s ? '' : s); setPage(0); }}
                style={{ flex: '1 1 128px' }}>
                <StatusText {...CONTENT_STATUS[s]} />
                <span style={{ fontSize: 20, lineHeight: '28px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{stats[s] ?? 0}</span>
              </button>
            ))}
          </div>
        )}

        {/* Filter Bar */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16,
          flexWrap: 'wrap',
        }}>
          {/* Search */}
          <div style={{ position: 'relative', flex: '0 0 220px' }}>
            <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: 13 }}><Icon name="search" /></span>
            <input
              value={searchInput}
              onChange={e => { setSearchInput(e.target.value); setPage(0); }}
              placeholder="검색..."
              style={filterInput}
            />
          </div>

          {/* Status */}
          <select value={status} onChange={e => { setStatus(e.target.value); setPage(0); }} style={filterSelect}>
            <option value="">모든 상태</option>
            {STATUS_LIST.map(s => <option key={s} value={s}>{CONTENT_STATUS[s].label}</option>)}
          </select>

          {/* Type */}
          <select value={contentType} onChange={e => { setContentType(e.target.value); setPage(0); }} style={filterSelect}>
            <option value="">모든 유형</option>
            {TYPE_LIST.map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>

          {hasFilter && (
            <Button variant="ghost" onClick={clearFilters}><Icon name="x" /> 필터 지우기</Button>
          )}

          <div style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-muted)' }}>
            {loading ? '불러오는 중' : `${total}개`}
          </div>
        </div>

        {/* Table */}
        <Card style={{ padding: 0, overflowX: 'auto' }}>
          <table className="ui-stack-table" style={{ width: '100%', minWidth: 860, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface)' }}>
                {['제목', '유형', '카테고리', '상태', '기획', '설계', '개발 요청', '우선순위', '수정일'].map(h => (
                  <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <SkeletonTableRows rows={8} cols={9} />
              ) : items.length === 0 ? (
                <tr><td colSpan={9} style={{ padding: '48px', textAlign: 'center' }}>
                  <EmptyState icon="list" text={hasFilter ? '조건에 맞는 콘텐츠가 없습니다' : '아직 콘텐츠가 없습니다'} />
                  {!hasFilter && <Button onClick={() => router.push('/contents/new')}><Icon name="plus" /> 첫 콘텐츠 만들기</Button>}
                </td></tr>
              ) : items.map(item => {
                const docs = item.documents || [];
                const hasPlan = docs.some((d: any) => d.doc_type === 'plan');
                const hasDesign = docs.some((d: any) => d.doc_type === 'design');
                const hasDevReq = docs.some((d: any) => d.doc_type === 'dev_request');
                const pri = PRIORITY_LABEL[item.priority] || PRIORITY_LABEL[1];

                return (
                  <tr key={item.id}
                    {...clickableRow(() => router.push(`/contents/${item.id}/overview`))}
                    className="ui-row" style={{ borderBottom: '1px solid var(--border)' }}
                  >
                    <td className="ui-cell-main" style={{ padding: '11px 14px', maxWidth: 260 }}>
                      <span style={{ fontSize: 13, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>
                        {item.title}
                      </span>
                      {item.seo_keyword && (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, display: 'block' }}>{item.seo_keyword}</span>
                      )}
                    </td>
                    <td style={{ padding: '11px 14px', fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{TYPE_LABEL[item.content_type] ?? item.content_type}</td>
                    <td style={{ padding: '11px 14px', fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{item.category}</td>
                    <td style={{ padding: '11px 14px' }}><ContentStatusBadge value={item.status} size="sm" /></td>
                    <td data-label="기획" style={{ padding: '11px 14px' }}><DocDot exists={hasPlan} /></td>
                    <td data-label="설계" style={{ padding: '11px 14px' }}><DocDot exists={hasDesign} /></td>
                    <td data-label="개발 요청" style={{ padding: '11px 14px' }}><DocDot exists={hasDevReq} /></td>
                    <td data-label="우선순위" style={{ padding: '11px 14px' }}>
                      <span style={{ fontSize: 12, color: pri.color }}>{pri.label}</span>
                    </td>
                    <td style={{ padding: '11px 14px', fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
                      {item.updated_at ? new Date(item.updated_at).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' }) : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '14px', borderTop: '1px solid var(--border)' }}>
              <Button size="sm" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}>이전</Button>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{page + 1} / {totalPages}</span>
              <Button size="sm" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}>다음</Button>
            </div>
          )}
        </Card>
      </main>
    </>
  );
}

/** 문서가 있으면 체크, 없으면 줄표 */
function DocDot({ exists }: { exists: boolean }) {
  return (
    <span aria-label={exists ? '있음' : '없음'} style={{ color: exists ? 'var(--text)' : 'var(--text-muted)' }}>
      {exists ? <Icon name="check" /> : '–'}
    </span>
  );
}

const filterInput: React.CSSProperties = {
  width: '100%', paddingLeft: 30, paddingRight: 10, paddingTop: 7, paddingBottom: 7,
  background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
  borderRadius: 8, color: 'var(--text)', fontSize: 12, fontFamily: 'inherit',
};
const filterSelect: React.CSSProperties = {
  padding: '6px 10px', background: 'var(--surface-raised)',
  border: '1px solid var(--border-strong)', borderRadius: 8,
  color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer',
};
