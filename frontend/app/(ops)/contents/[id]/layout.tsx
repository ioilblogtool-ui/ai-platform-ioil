'use client';

import { useState, useEffect } from 'react';
import { useRouter, usePathname, useParams } from 'next/navigation';
import { getContent, transitionContent } from '@/lib/api';
import { ContentStatusBadge } from '@/components/StatusBadge';
import { PipelineStepperFull } from '@/components/PipelineStepper';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import { ARCHIVE_CONFIRM, CONTENT_STATUS_CHANGED, needsArchiveConfirm } from '@/lib/content-status';

const TABS = [
  { label: '개요',    href: 'overview' },
  { label: '아이디어',       href: 'ideas' },
  { label: '기획',        href: 'plan' },
  { label: '설계',      href: 'design' },
  { label: '개발 요청', href: 'dev-request' },
  { label: 'Git',         href: 'git' },
  { label: '배포',      href: 'deploy' },
  { label: '활동',    href: 'activity' },
];

// 지금 상태에서 이어서 할 탭
const NEXT_TAB: Record<string, string> = { idea: 'plan', planned: 'design', designed: 'dev-request', ready_dev: 'git', in_dev: 'deploy' };

export default function ContentDetailLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const id = params.id as string;

  const [content, setContent] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [transitioning, setTransitioning] = useState(false);

  // 탭을 옮길 때마다 다시 읽는다 (문서를 승인하면 상태가 바뀐다)
  useEffect(() => {
    if (id) loadContent();
  }, [id, pathname]);

  // 개요 탭에서 상태를 바꾸면 헤더도 다시 읽는다
  useEffect(() => {
    window.addEventListener(CONTENT_STATUS_CHANGED, loadContent);
    return () => window.removeEventListener(CONTENT_STATUS_CHANGED, loadContent);
  }, [id]);

  async function loadContent() {
    try {
      const data = await getContent(id);
      setContent(data);
    } catch {}
    setLoading(false);
  }

  async function handleTransition(status: string) {
    if (needsArchiveConfirm(content.status, status) && !confirm(ARCHIVE_CONFIRM)) return;
    setTransitioning(true);
    try {
      await transitionContent(id, status as any);
      setContent((c: any) => ({ ...c, status }));
      window.dispatchEvent(new Event(CONTENT_STATUS_CHANGED));
    } catch (e: any) {
      alert(e.message);
    }
    setTransitioning(false);
  }

  const activeTab = TABS.find(t => pathname.endsWith(t.href))?.href || 'overview';
  const nextTab = TABS.find(t => t.href === NEXT_TAB[content?.status]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

      {/* Content Header */}
      <div style={{
        borderBottom: '1px solid var(--border)',
        background: 'var(--bg)', 
        flexShrink: 0,
      }}>
        {/* Breadcrumb + Title row */}
        <div style={{ padding: '14px 32px 0', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <button onClick={() => router.push('/contents')} style={{ fontSize: 12, color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>콘텐츠</button>
              <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>/</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{loading ? '...' : content?.title?.slice(0, 30)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: 20, lineHeight: '28px', fontWeight: 600, margin: 0 }}>
                {loading ? '...' : content?.title}
              </h1>
              {content && <ContentStatusBadge value={content.status} />}
              {content && (
                <span style={{ fontSize: 12, color: 'var(--text-muted)', padding: '2px 8px', border: '1px solid var(--border)', borderRadius: 8 }}>
                  {content.content_type === 'report' ? '리포트' : '계산기'} / {content.category}
                </span>
              )}
            </div>
          </div>

          {/* Header Actions */}
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center' }}>
            {(content?.status === 'idea' || content?.status === 'deployed') && (
              <Button variant="ghost" size="sm" onClick={() => handleTransition('archived')} disabled={transitioning}>
                <Icon name="archive" /> 보관
              </Button>
            )}
            {content?.status === 'archived' && (
              <Button variant="ghost" size="sm" onClick={() => handleTransition('idea')} disabled={transitioning}>
                <Icon name="undo" /> 복원
              </Button>
            )}
            {nextTab && nextTab.href !== activeTab && (
              <Button variant="secondary" size="sm" onClick={() => router.push(`/contents/${id}/${nextTab.href}`)}>
                다음: {nextTab.label} <Icon name="arrow-right" />
              </Button>
            )}
            <Button variant="ghost" size="sm" className="ui-btn-icon" aria-label="새로고침" title="새로고침" onClick={loadContent}><Icon name="refresh" /></Button>
          </div>
        </div>

        {/* Pipeline Stepper */}
        {content && (
          <div style={{ padding: '12px 32px 0' }}>
            <PipelineStepperFull
              current={content.status}
              onTransition={handleTransition}
              transitioning={transitioning}
            />
          </div>
        )}

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 0, padding: '12px 32px 0', overflowX: 'auto' }}>
          {TABS.map(tab => {
            const isActive = activeTab === tab.href;
            return (
              <button
                key={tab.href}
                onClick={() => router.push(`/contents/${id}/${tab.href}`)}
                className="ui-tab"
                aria-current={isActive ? 'page' : undefined}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div style={{ flex: 1, overflow: 'auto' }}>
        {children}
      </div>
    </div>
  );
}
