'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { getContent, getDocuments, generatePlan, updateDocument, approveDocument, getJobs, getTemplates, getContentIdeas, createDocument } from '@/lib/api';
import Card, { LoadError } from '@/components/Card';
import Button from '@/components/Button';
import { DocStatusBadge, StatusText } from '@/components/StatusBadge';
import MarkdownPreview from '@/components/MarkdownPreview';
import { SkeletonEditor } from '@/components/Skeleton';
import { useJobPoller } from '@/hooks/useJobPoller';
import { pickActiveJobId } from '@/lib/active-job';
import Icon from '@/components/Icon';
import { CONTENT_STATUS_CHANGED } from '@/lib/content-status';
import { approveAfterSave } from '@/lib/document-approval';

export default function ContentPlanPage() {
  const params = useParams();
  const id = params.id as string;

  const [content, setContent] = useState<any>(null);
  const [doc, setDoc] = useState<any>(null);
  const [editorContent, setEditorContent] = useState('');
  const [selectedIdeaTitle, setSelectedIdeaTitle] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<'edit' | 'preview' | 'split'>('split');
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // 비동기 생성 job 추적
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  // job 완료 시 문서 리로드
  useJobPoller(activeJobId, {
    onDone: async () => {
      setGenerating(false);
      setActiveJobId(null);
      await loadDocuments();
    },
    onFailed: (msg) => {
      setGenerating(false);
      setActiveJobId(null);
      alert(`생성 실패: ${msg}`);
    },
  });

  useEffect(() => { loadData(); }, [id]);

  async function loadData() {
    setInitialLoading(true);
    await Promise.all([
      getContent(id).then(setContent).catch(() => {}),
      getContentIdeas(id).then((ideas: any) => {
        const selectedIdea = ideas?.find((idea: any) => idea.is_selected) || ideas?.[0];
        const title = Array.isArray(selectedIdea?.suggested_titles) ? selectedIdea.suggested_titles[0] : '';
        setSelectedIdeaTitle(title || '');
      }).catch(() => {}),
      loadDocuments(),
    ]);
    setInitialLoading(false);
  }

  async function loadDocuments() {
    setLoadError('');
    try {
      // 문서 로드
      const res = await getDocuments({ content_item_id: id, doc_type: 'plan' });
      const existing = (res?.data ?? res)?.[0] || null;
      setDoc(existing);
      if (existing) setEditorContent(existing.content || '');

      // 진행 중인 job이 있으면 자동으로 폴링 재개 (페이지 복귀 시 연결)
      // 문서가 이미 있어도 다시 생성 중일 수 있다. 확인에 실패해도 문서는 보여 준다
      const jobs = await getJobs({ content_item_id: id, limit: 20 }).catch(() => null);
      const activeId = pickActiveJobId(jobs?.data ?? [], 'plan_gen');
      if (activeId) {
        setGenerating(true);
        setActiveJobId(activeId);
      }
    } catch (e: any) {
      // 문서가 없는 것으로 보이면 저장할 때 문서가 하나 더 생긴다
      setLoadError(e.message || '잠시 후 다시 시도하세요');
    }
  }

  async function handleGenerate() {
    setGenerating(true);
    try {
      let templateContent = '';
      try {
        const tpls = await getTemplates({ doc_type: 'plan', content_type: content?.content_type });
        const def = tpls?.find((t: any) => t.is_default) || tpls?.[0];
        if (def) templateContent = def.content;
      } catch {}

      const res = await generatePlan({ content_item_id: id, template_content: templateContent });
      // 즉시 job_id 반환 → 폴링 시작
      setActiveJobId(res.job_id);
    } catch (e: any) {
      alert(e.message);
      setGenerating(false);
    }
  }

  /** 저장했으면 true */
  async function handleSave(): Promise<boolean> {
    let saved = false;
    setSaving(true);
    try {
      if (!doc) {
        const created = await createDocument({
          content_item_id: id,
          doc_type: 'plan',
          content: editorContent,
          generated_by: 'manual',
        });
        setDoc(created);
      } else {
        const updated = await updateDocument(doc.id, { content: editorContent });
        setDoc(updated);
      }
      setDirty(false);
      saved = true;
    } catch (e: any) { alert(e.message); }
    setSaving(false);
    return saved;
  }

  async function handleApprove() {
    if (!editorContent.trim()) return;
    setApproving(true);
    try {
      const approved = await approveAfterSave({
        dirty,
        save: handleSave,
        approve: async () => {
          const currentRes = await getDocuments({ content_item_id: id, doc_type: 'plan' });
          const currentDoc = doc || (currentRes?.data ?? currentRes)?.[0];
          if (!currentDoc) throw new Error('승인할 기획 문서가 없습니다.');
          await approveDocument(currentDoc.id);
        },
        // 승인하면 서버가 콘텐츠 상태도 바꾸므로 상단 헤더가 다시 읽게 한다
        announce: () => window.dispatchEvent(new Event(CONTENT_STATUS_CHANGED)),
      });
      if (approved) await loadDocuments();
    } catch (e: any) { alert(e.message); }
    setApproving(false);
  }

  const isApproved = doc?.status === 'approved';

  if (loadError && !initialLoading) {
    return <div style={{ padding: '24px 32px 40px' }}><Card><LoadError what="기획 문서를" message={loadError} onRetry={loadData} /></Card></div>;
  }

  return (
    <div style={{ padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16, height: '100%' }}>

      {/* Meta + Actions */}
      <Card style={{ padding: '14px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {doc ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {doc.file_path || 'docs/plan/...'}
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>v{String(doc.version || '1').replace(/^v/, '')}</span>
                <DocStatusBadge value={doc.status} />
                {dirty && <StatusText label="저장 안 됨" color="var(--warning)" />}
              </div>
            ) : generating ? (
              <span style={{ fontSize: 12, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--action)', display: 'inline-block', animation: 'pulse 1.2s ease-in-out infinite' }} />
                AI가 기획을 생성 중입니다 — 다른 탭을 이용하셔도 됩니다
              </span>
            ) : (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{initialLoading ? '불러오는 중' : '기획 문서가 없습니다'}</span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center' }}>
            {!generating && (
              <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
                {(['edit', 'split', 'preview'] as const).map(m => (
                  <button key={m} onClick={() => setMode(m)} style={{
                    padding: '4px 10px', fontSize: 12, border: 'none', cursor: 'pointer',
                    background: mode === m ? 'var(--surface-raised)' : 'transparent',
                    color: mode === m ? 'var(--text)' : 'var(--text-muted)',
                    borderRight: m !== 'preview' ? '1px solid var(--border)' : 'none',
                  }}>
                    {m === 'edit' ? '편집' : m === 'split' ? '분할' : '미리보기'}
                  </button>
                ))}
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={handleGenerate} disabled={generating || initialLoading}>
              {generating ? (
                <><Icon name="refresh" /> 생성 중</>
              ) : doc ? <><Icon name="refresh" /> 다시 생성</> : <><Icon name="zap" /> 기획 생성</>}
            </Button>
            {!generating && (
              <>
                <Button variant="secondary" size="sm" onClick={handleSave} disabled={saving || (!dirty && !!doc) || !editorContent.trim()}>
                  {saving ? '저장 중...' : '저장'}
                </Button>
                <Button
                  variant={isApproved ? 'ghost' : 'primary'}
                  size="sm"
                  onClick={handleApprove}
                  disabled={approving || isApproved || !editorContent.trim()}
                >
                  {isApproved ? <><Icon name="check" /> 승인됨</> : approving ? '처리 중...' : <>승인 <Icon name="arrow-right" /></>}
                </Button>
              </>
            )}
          </div>
        </div>
      </Card>

      {/* 생성 중 배너 */}
      {generating && (
        <div style={{
          padding: '12px 16px', borderRadius: 8,
          background: 'var(--surface-raised)', border: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', gap: 12, fontSize: 12,
        }}>
          <span style={{ width: 12, height: 12, border: '2px solid var(--text)', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite', flexShrink: 0 }} />
          <span style={{ color: 'var(--text)' }}>기획 문서를 생성 중입니다...</span>
          <span style={{ color: 'var(--text-muted)', marginLeft: 4 }}>다른 탭으로 이동해도 됩니다. 완료되면 자동으로 표시됩니다.</span>
        </div>
      )}

      {/* Editor / Preview */}
      <div style={{ flex: 1, display: 'flex', gap: 16, minHeight: 0 }}>
        {initialLoading || generating ? (
          <div style={{ flex: 1, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
            <SkeletonEditor />
          </div>
        ) : mode !== 'preview' && (
          <textarea
            value={editorContent}
            onChange={e => { setEditorContent(e.target.value); setDirty(true); }}
            placeholder='기획 생성 버튼으로 AI 문서를 생성하거나&#10;직접 Markdown을 입력하세요.'
            style={{
              flex: 1, resize: 'none',
              background: 'var(--surface)',
              border: '1px solid var(--border-strong)',
              borderRadius: 12, padding: '18px 20px',
              color: 'var(--text)', fontSize: 13, lineHeight: 1.7,
              fontFamily: 'var(--font-mono)',
            }}
          />
        )}

        {!initialLoading && !generating && (mode === 'preview' || mode === 'split') && editorContent && (
          <div style={{
            flex: mode === 'preview' ? 1 : undefined,
            width: mode === 'split' ? '50%' : undefined,
            flexShrink: 0,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 12, padding: '20px 24px',
            overflow: 'auto',
          }}>
            <MarkdownPreview content={editorContent} />
          </div>
        )}
      </div>

      {isApproved && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--success) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)', fontSize: 12, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span><Icon name="check" /></span> Plan 승인 완료 — 콘텐츠 상태가 <strong>기획 완료</strong>로 변경되었습니다.
        </div>
      )}
    </div>
  );
}
