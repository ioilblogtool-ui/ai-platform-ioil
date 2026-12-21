'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getDocuments, deleteDocument } from '@/lib/api';
import { loadAllPages } from '@/lib/all-pages';
import Card, { CardHeader, CardTitle, EmptyState } from '@/components/Card';
import Button from '@/components/Button';
import { DOC_STATUS, DocStatusBadge } from '@/components/StatusBadge';
import PageHeader from '@/components/PageHeader';
import { SkeletonRows } from '@/components/Skeleton';
import Icon from '@/components/Icon';
import { clickable } from '@/lib/clickable';

type DocType = 'plan' | 'design' | 'dev_request';
type DocStatus = 'draft' | 'reviewed' | 'approved';

const DOC_TYPE_META: Record<DocType, { label: string; icon: string; color: string }> = {
  plan:        { label: '기획',        icon: 'file', color: 'var(--info)' },
  design:      { label: '설계',      icon: 'grid', color: 'var(--text-secondary)' },
  dev_request: { label: '개발 요청', icon: 'clock', color: 'var(--warning)' },
};

// 머리글과 행이 같은 열 너비를 쓴다. 창이 이보다 좁으면 표만 가로로 스크롤한다
const COLUMNS = '96px minmax(0, 1fr) 88px 104px 44px';
const ellipsis: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export default function DocumentsPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [typeFilter, setTypeFilter] = useState<DocType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<DocStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => { loadDocs(); }, []);

  // 통계와 검색이 전체 문서를 기준으로 하도록 모두 받아 화면에서 거른다
  async function loadDocs() {
    setLoading(true);
    setLoadError('');
    try {
      setDocs(await loadAllPages<any>(range => getDocuments(range)));
    } catch (e: any) { setLoadError(e.message || '문서를 불러오지 못했습니다'); }
    setLoading(false);
  }

  async function handleDelete(id: string) {
    if (!confirm('이 문서를 삭제하시겠습니까?')) return;
    setDeleting(id);
    try {
      await deleteDocument(id);
      setDocs(prev => prev.filter(d => d.id !== id));
    } catch (e: any) { alert(e.message); }
    setDeleting(null);
  }

  const filtered = docs.filter(d => {
    if (typeFilter !== 'all' && d.doc_type !== typeFilter) return false;
    if (statusFilter !== 'all' && d.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (d.file_path || '').toLowerCase().includes(q) || (d.content_items?.title || '').toLowerCase().includes(q);
  });

  const stats = {
    total:    docs.length,
    approved: docs.filter(d => d.status === 'approved').length,
    draft:    docs.filter(d => d.status === 'draft').length,
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="문서" badge={`${docs.length}개`} />

      <div style={{ flex: 1, overflow: 'auto', padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          {[
            { label: '전체', value: stats.total, color: 'var(--text)' },
            { label: '승인됨', value: stats.approved, color: 'var(--success)' },
            { label: '초안', value: stats.draft, color: 'var(--text-secondary)' },
          ].map(s => (
            <div key={s.label} style={{ padding: '14px 18px', borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 24, fontWeight: 600, color: s.value > 0 ? s.color : 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{s.value}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {/* Type filter */}
          <div style={{ display: 'flex', gap: 6 }}>
            {(['all', 'plan', 'design', 'dev_request'] as const).map(t => {
              const m = t !== 'all' ? DOC_TYPE_META[t] : null;
              return (
                <button key={t} onClick={() => setTypeFilter(t)} style={{
                  padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                  background: typeFilter === t ? 'var(--surface-raised)' : 'var(--surface)',
                  border: typeFilter === t ? '1px solid var(--border-strong)' : '1px solid var(--border)',
                  color: typeFilter === t ? 'var(--text)' : 'var(--text-muted)',
                }}>
                  {m ? m.label : '전체'}
                </button>
              );
            })}
          </div>

          <div style={{ width: 1, height: 20, background: 'var(--surface-raised)' }} />

          {/* Status filter */}
          <div style={{ display: 'flex', gap: 6 }}>
            {(['all', 'draft', 'reviewed', 'approved'] as const).map(s => (
              <button key={s} onClick={() => setStatusFilter(s)} style={{
                padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                background: statusFilter === s ? 'var(--surface-raised)' : 'var(--surface)',
                border: statusFilter === s ? '1px solid var(--border-strong)' : '1px solid var(--border)',
                color: statusFilter === s ? 'var(--text)' : 'var(--text-muted)',
              }}>{s === 'all' ? '전체 상태' : DOC_STATUS[s].label}</button>
            ))}
          </div>

          {/* Search */}
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="파일명/콘텐츠 제목 검색..."
            style={{
              marginLeft: 'auto', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
              borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '6px 12px', width: 200,
            }}
          />
        </div>

        {/* Documents list */}
        {loading ? (
          <Card style={{ padding: 0, overflow: 'auto', maxHeight: 'calc(100vh - 300px)' }}>
            <SkeletonRows rows={8} cols={5} />
          </Card>
        ) : loadError ? (
          <Card>
            <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, fontSize: 13, color: 'var(--danger)' }}>
              문서를 불러오지 못했습니다: {loadError}
              <Button size="sm" onClick={loadDocs}><Icon name="refresh" /> 다시 시도</Button>
            </div>
          </Card>
        ) : filtered.length === 0 ? (
          <Card><EmptyState icon="file" text={docs.length === 0 ? '문서가 없습니다' : '조건에 맞는 문서가 없습니다'} /></Card>
        ) : (
          <Card style={{ padding: 0, overflowX: 'auto', flexShrink: 0 }}><div style={{ minWidth: 560 }}>
            {/* Header */}
            <div style={{
              display: 'grid', gridTemplateColumns: COLUMNS,
              padding: '10px 18px', borderBottom: '1px solid var(--border)',
              fontSize: 12, color: 'var(--text-muted)',
              position: 'sticky', top: 0, zIndex: 1, background: 'var(--surface)',
            }}>
              <span>유형</span><span>콘텐츠</span><span>상태</span><span>수정일</span><span></span>
            </div>
            {filtered.map((doc, i) => {
              const tm = DOC_TYPE_META[doc.doc_type as DocType] || { label: doc.doc_type, icon: 'dot', color: 'var(--text-secondary)' };
              return (
                <div key={doc.id} style={{
                  display: 'grid', gridTemplateColumns: COLUMNS,
                  padding: '12px 18px', alignItems: 'center',
                  borderBottom: i < filtered.length - 1 ? '1px solid var(--border)' : 'none',
                  background: i % 2 === 0 ? 'transparent' : 'var(--surface)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12, color: tm.color }}><Icon name={tm.icon} /></span>
                    <span style={{ fontSize: 12, color: tm.color }}>{tm.label}</span>
                  </div>
                  <div
                    {...clickable(doc.content_item_id && (() => router.push(`/contents/${doc.content_item_id}/${doc.doc_type === 'dev_request' ? 'dev-request' : doc.doc_type}`)))}
                    style={{ minWidth: 0, fontSize: 13, color: 'var(--text)', cursor: doc.content_item_id ? 'pointer' : 'default', paddingRight: 12 }}
                  >
                    <div style={ellipsis}>{doc.content_items?.title || '—'}</div>
                    {doc.file_path && <div style={{ ...ellipsis, marginTop: 2, fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{doc.file_path}</div>}
                  </div>
                  <div><DocStatusBadge value={doc.status} size="sm" /></div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {new Date(doc.updated_at || doc.created_at).toLocaleDateString('ko-KR')}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button onClick={() => handleDelete(doc.id)} disabled={deleting === doc.id} aria-label="문서 삭제" title="문서 삭제" style={{
                      fontSize: 12, color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: '3px 6px',
                    }}>
                      {deleting === doc.id ? '...' : <Icon name="x" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div></Card>
        )}
      </div>
    </div>
  );
}
