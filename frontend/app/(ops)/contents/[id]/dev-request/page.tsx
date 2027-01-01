'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { getDocuments, generateDevRequest, updateDocument, getJobs, createDocument } from '@/lib/api';
import { copyText } from '@/lib/copy-text';
import Card, { LoadError } from '@/components/Card';
import Button from '@/components/Button';
import { DocStatusBadge } from '@/components/StatusBadge';
import { SkeletonEditor } from '@/components/Skeleton';
import { useJobPoller } from '@/hooks/useJobPoller';
import { pickActiveJobId } from '@/lib/active-job';
import Icon from '@/components/Icon';

type TargetModel = 'claude' | 'gpt' | 'gemini' | 'codex';
type PromptStyle = 'implement' | 'modify' | 'refactor';

const MODEL_OPTIONS: { value: TargetModel; label: string; color: string }[] = [
  { value: 'claude', label: 'Claude Code', color: 'var(--text)' },
  { value: 'gpt',    label: 'GPT',         color: 'var(--success)' },
  { value: 'codex',  label: 'Codex',       color: 'var(--info)' },
];
const STYLE_OPTIONS: { value: PromptStyle; label: string }[] = [
  { value: 'implement', label: '신규 구현' },
  { value: 'modify',    label: '기능 수정' },
  { value: 'refactor',  label: '리팩토링' },
];

export default function ContentDevRequestPage() {
  const params = useParams();
  const id = params.id as string;

  const [doc, setDoc] = useState<any>(null);
  const [designDoc, setDesignDoc] = useState<any>(null);
  const [editorContent, setEditorContent] = useState('');
  const [targetModel, setTargetModel] = useState<TargetModel>('claude');
  const [promptStyle, setPromptStyle] = useState<PromptStyle>('implement');
  const [generating, setGenerating] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dirty, setDirty] = useState(false);

  // 비동기 생성 job 추적
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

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
    await loadDocuments();
    setInitialLoading(false);
  }

  async function loadDocuments() {
    setLoadError('');
    try {
      const [devRes, dsnRes] = await Promise.all([
        getDocuments({ content_item_id: id, doc_type: 'dev_request' }),
        getDocuments({ content_item_id: id, doc_type: 'design' }),
      ]);
      setDesignDoc((dsnRes?.data ?? dsnRes)?.[0] || null);
      const existing = (devRes?.data ?? devRes)?.[0] || null;
      setDoc(existing);
      if (existing) setEditorContent(existing.content || '');

      // 진행 중인 job 확인 → 폴링 재연결
      // 문서가 이미 있어도 다시 생성 중일 수 있다. 확인에 실패해도 문서는 보여 준다
      const jobs = await getJobs({ content_item_id: id, limit: 20 }).catch(() => null);
      const activeId = pickActiveJobId(jobs?.data ?? [], 'dev_request_gen');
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
      const res = await generateDevRequest({
        content_item_id: id,
        design_doc_id: designDoc?.id,
        target_model: targetModel,
        prompt_style: promptStyle,
      });
      setActiveJobId(res.job_id);
    } catch (e: any) {
      alert(e.message);
      setGenerating(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      if (!doc) {
        const created = await createDocument({
          content_item_id: id,
          doc_type: 'dev_request',
          content: editorContent,
          generated_by: 'manual',
        });
        setDoc(created);
      } else {
        const updated = await updateDocument(doc.id, { content: editorContent });
        setDoc(updated);
      }
      setDirty(false);
    } catch (e: any) { alert(e.message); }
    setSaving(false);
  }

  async function handleCopy() {
    if (!await copyText(editorContent)) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loadError && !initialLoading) {
    return <div style={{ padding: '24px 32px 40px' }}><Card><LoadError what="개발 요청 문서를" message={loadError} onRetry={loadData} /></Card></div>;
  }

  return (
    <div style={{ padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16, height: '100%' }}>

      {/* Design reference */}
      {designDoc && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--surface-raised)', border: '1px solid var(--border-strong)', fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span><Icon name="grid" /></span>
          <span>기반 설계: {designDoc.file_path?.split('/').pop()}</span>
          <DocStatusBadge value={designDoc.status} size="sm" />
        </div>
      )}

      {/* Options */}
      <Card style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
          {/* Target Model */}
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>사용할 모델</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {MODEL_OPTIONS.map(m => (
                <button key={m.value} onClick={() => setTargetModel(m.value)} disabled={generating} style={{
                  padding: '5px 12px', borderRadius: 8, cursor: generating ? 'not-allowed' : 'pointer', fontSize: 12,
                  border: targetModel === m.value ? `1px solid color-mix(in srgb, ${m.color} 31%, transparent)` : '1px solid var(--border)',
                  background: targetModel === m.value ? `color-mix(in srgb, ${m.color} 10%, transparent)` : 'var(--surface)',
                  color: targetModel === m.value ? m.color : 'var(--text-muted)',
                  fontWeight: targetModel === m.value ? 500 : 400,
                }}>{m.label}</button>
              ))}
            </div>
          </div>

          {/* Prompt Style */}
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>프롬프트 방식</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {STYLE_OPTIONS.map(s => (
                <button key={s.value} onClick={() => setPromptStyle(s.value)} disabled={generating} style={{
                  padding: '5px 12px', borderRadius: 8, cursor: generating ? 'not-allowed' : 'pointer', fontSize: 12,
                  border: promptStyle === s.value ? '1px solid color-mix(in srgb, var(--warning) 35%, transparent)' : '1px solid var(--border)',
                  background: promptStyle === s.value ? 'color-mix(in srgb, var(--warning) 10%, transparent)' : 'var(--surface)',
                  color: promptStyle === s.value ? 'var(--warning)' : 'var(--text-muted)',
                }}>{s.label}</button>
              ))}
            </div>
          </div>

          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <Button variant="secondary" size="sm" onClick={handleGenerate} disabled={generating || initialLoading}>
              {generating ? (
                <><Icon name="refresh" /> 생성 중</>
              ) : doc ? <><Icon name="refresh" /> 다시 생성</> : <><Icon name="zap" /> 개발 요청 생성</>}
            </Button>
            {!generating && <>
              <Button variant="secondary" size="sm" onClick={handleSave} disabled={saving || (!dirty && !!doc) || !editorContent.trim()}>
                {saving ? '저장 중...' : '저장'}
              </Button>
              <Button variant="secondary" size="sm" onClick={handleCopy} disabled={!editorContent.trim()}>
                {copied ? <><Icon name="check" /> 복사됨</> : <><Icon name="copy" /> 복사</>}
              </Button>
            </>}
          </div>
        </div>
      </Card>

      {/* 생성 중 배너 */}
      {generating && (
        <div style={{
          padding: '12px 16px', borderRadius: 8,
          background: 'color-mix(in srgb, var(--warning) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)',
          display: 'flex', alignItems: 'center', gap: 12, fontSize: 12,
        }}>
          <span style={{ width: 12, height: 12, border: '2px solid var(--warning)', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite', flexShrink: 0 }} />
          <span style={{ color: 'var(--warning)' }}>개발 요청을 생성 중입니다...</span>
          <span style={{ color: 'var(--text-muted)', marginLeft: 4 }}>다른 탭으로 이동해도 됩니다. 완료되면 자동으로 표시됩니다.</span>
        </div>
      )}

      {/* Editor */}
      <div style={{ flex: 1, minHeight: 0 }}>
        {initialLoading || generating ? (
          <div style={{ height: '100%', minHeight: 480, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
            <SkeletonEditor />
          </div>
        ) : (
          <textarea
            value={editorContent}
            onChange={e => { setEditorContent(e.target.value); setDirty(true); }}
            placeholder={'개발 요청 생성 버튼으로 개발 요청서를 생성하세요.\n\n# 개발 요청서\n\n## 목표\n\n## 참고 문서\n\n## 구현 요구사항\n\n## 수정 대상 파일\n\n## 완료 기준'}
            style={{
              width: '100%', height: '100%', minHeight: 480, resize: 'none',
              background: 'var(--surface)', border: '1px solid var(--border-strong)',
              borderRadius: 12, padding: '18px 20px',
              color: 'var(--text)', fontSize: 13, lineHeight: 1.7,
              fontFamily: 'var(--font-mono)',
            }}
          />
        )}
      </div>

      {doc && !generating && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--warning) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', fontSize: 12, color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span><Icon name="clock" /></span> Dev Request 저장 완료 — 콘텐츠 상태를 <strong>개발 대기</strong>로 변경할 수 있습니다.
        </div>
      )}
    </div>
  );
}
