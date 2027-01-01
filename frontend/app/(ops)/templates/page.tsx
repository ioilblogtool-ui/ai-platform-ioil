'use client';

import { useState, useEffect } from 'react';
import { getTemplates, createTemplate, updateTemplate, deleteTemplate } from '@/lib/api';
import { copyText } from '@/lib/copy-text';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import PageHeader from '@/components/PageHeader';
import Icon from '@/components/Icon';
import { useLatest } from '@/hooks/useLatest';
import { usePhoneDetail } from '@/hooks/usePhoneDetail';
import { clickable } from '@/lib/clickable';

type DocType = 'plan' | 'design' | 'dev_request';
type ContentType = 'calculator' | 'report';

const DOC_TYPE_META: Record<DocType, { label: string; icon: string; color: string }> = {
  plan:        { label: '기획',        icon: 'file', color: 'var(--info)' },
  design:      { label: '설계',      icon: 'grid', color: 'var(--text-secondary)' },
  dev_request: { label: '개발 요청', icon: 'clock', color: 'var(--warning)' },
};

const CONTENT_TYPE_META: Record<ContentType, { label: string }> = {
  calculator: { label: '계산기' },
  report:     { label: '리포트' },
};

const EMPTY_FORM = { name: '', doc_type: 'plan' as DocType, content_type: '' as ContentType | '', content: '', is_default: false };

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState<DocType | 'all'>('all');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const phone = usePhoneDetail(() => setSelected(null));
  const [copied, setCopied] = useState(false);

  const begin = useLatest();

  useEffect(() => { loadTemplates(); }, [docTypeFilter]);

  async function loadTemplates() {
    const isLatest = begin();
    setLoading(true);
    setLoadError('');
    try {
      const params: any = {};
      if (docTypeFilter !== 'all') params.doc_type = docTypeFilter;
      const data = await getTemplates(params);
      if (isLatest()) setTemplates(Array.isArray(data) ? data : []);
    } catch (e: any) { if (isLatest()) setLoadError(e.message || '잠시 후 다시 시도하세요'); }
    if (isLatest()) setLoading(false);
  }

  async function handleSave() {
    if (!form.name.trim() || !form.content.trim()) return;
    setSaving(true);
    try {
      const payload: any = { name: form.name, doc_type: form.doc_type, content_type: form.content_type || null, content: form.content, is_default: form.is_default };
      if (editingId) {
        await updateTemplate(editingId, payload);
      } else {
        await createTemplate(payload);
      }
      resetForm();
      await loadTemplates();
    } catch (e: any) { alert(e.message); }
    setSaving(false);
  }

  async function handleDelete(id: string) {
    if (!confirm('이 템플릿을 삭제하시겠습니까?')) return;
    try {
      await deleteTemplate(id);
      setTemplates(prev => prev.filter(t => t.id !== id));
      if (selected?.id === id) { setSelected(null); phone.close(); }
    } catch (e: any) { alert(e.message); }
  }

  async function handleSetDefault(id: string) {
    try {
      await updateTemplate(id, { is_default: true });
      await loadTemplates();
    } catch (e: any) { alert(e.message); }
  }

  async function handleCopy(content: string) {
    if (!await copyText(content)) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function startEdit(tpl: any) {
    setForm({ name: tpl.name, doc_type: tpl.doc_type, content_type: tpl.content_type || '', content: tpl.content, is_default: tpl.is_default });
    setEditingId(tpl.id);
    setShowForm(true);
    setSelected(null);
    phone.close();
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setShowForm(false);
  }

  const grouped: Record<DocType, any[]> = { plan: [], design: [], dev_request: [] };
  templates.forEach(t => {
    if (grouped[t.doc_type as DocType]) grouped[t.doc_type as DocType].push(t);
  });

  const displayTemplates = docTypeFilter === 'all' ? templates : templates.filter(t => t.doc_type === docTypeFilter);

  return (
    <div className="ui-pair-page" data-open={phone.open || undefined} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader
        title="템플릿"
        badge={`${templates.length}개`}
        actions={<Button variant="primary" size="sm" onClick={() => { resetForm(); setShowForm(true); }}>+ 템플릿 추가</Button>}
      />

      <div className={selected ? 'ui-pair' : undefined} data-open={phone.open || undefined} style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        {/* Left: List */}
        <div style={{ flex: selected ? '0 0 400px' : 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRight: selected ? '1px solid var(--border)' : 'none' }}>

          {/* Filters */}
          <div style={{ padding: '16px 32px', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
            {(['all', 'plan', 'design', 'dev_request'] as const).map(t => {
              const m = t !== 'all' ? DOC_TYPE_META[t] : null;
              return (
                <button key={t} onClick={() => setDocTypeFilter(t)} style={{
                  padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                  background: docTypeFilter === t ? (m ? `color-mix(in srgb, ${m.color} 10%, transparent)` : 'var(--surface-raised)') : 'var(--surface)',
                  border: docTypeFilter === t ? `1px solid color-mix(in srgb, ${m ? m.color : 'var(--text)'} 25%, transparent)` : '1px solid var(--border)',
                  color: docTypeFilter === t ? (m?.color || 'var(--text)') : 'var(--text-muted)',
                }}>{m ? m.label : '전체'}</button>
              );
            })}
          </div>

          {/* Form */}
          {showForm && (
            <div style={{ padding: '16px 32px', borderBottom: '1px solid var(--border)', background: 'var(--surface-raised)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="ui-grid" style={{ '--cols': '1fr 1fr', gap: 10 }}>
                  <div>
                    <div style={labelStyle}>이름 *</div>
                    <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="템플릿 이름" style={inputSm} />
                  </div>
                  <div>
                    <div style={labelStyle}>콘텐츠 유형</div>
                    <select value={form.content_type} onChange={e => setForm(f => ({ ...f, content_type: e.target.value as any }))} style={{ ...inputSm, cursor: 'pointer' }}>
                      <option value="">공통 (모든 타입)</option>
                      {(Object.keys(CONTENT_TYPE_META) as ContentType[]).map(ct => (
                        <option key={ct} value={ct}>{CONTENT_TYPE_META[ct].label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <div style={labelStyle}>문서 유형</div>
                  <div style={{ display: 'flex', gap: 7 }}>
                    {(Object.keys(DOC_TYPE_META) as DocType[]).map(dt => {
                      const m = DOC_TYPE_META[dt];
                      return (
                        <button key={dt} onClick={() => setForm(f => ({ ...f, doc_type: dt }))} style={{
                          padding: '4px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                          background: form.doc_type === dt ? `color-mix(in srgb, ${m.color} 10%, transparent)` : 'var(--surface)',
                          border: form.doc_type === dt ? `1px solid color-mix(in srgb, ${m.color} 25%, transparent)` : '1px solid var(--border)',
                          color: form.doc_type === dt ? m.color : 'var(--text-muted)',
                        }}><Icon name={m.icon} /> {m.label}</button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div style={labelStyle}>내용 (Markdown) *</div>
                  <textarea value={form.content} onChange={e => setForm(f => ({ ...f, content: e.target.value }))} rows={8}
                    placeholder={`# 템플릿 제목\n\n## 섹션 1\n\n## 섹션 2\n\n## 완료 기준`}
                    style={{ ...inputSm, resize: 'vertical', fontFamily: 'var(--font-mono)', lineHeight: 1.6 }} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, color: 'var(--text-secondary)' }}>
                    <input type="checkbox" checked={form.is_default} onChange={e => setForm(f => ({ ...f, is_default: e.target.checked }))} />
                    기본 템플릿으로 설정
                  </label>
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                    <Button variant="ghost" size="sm" onClick={resetForm}>취소</Button>
                    <Button variant="primary" size="sm" onClick={handleSave} disabled={saving || !form.name.trim() || !form.content.trim()}>
                      {saving ? '저장 중...' : editingId ? '수정 저장' : '추가'}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* List */}
          <div style={{ flex: 1, overflow: 'auto', padding: '16px 32px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {loading ? (
              <EmptyState icon="template" text="로딩 중..." />
            ) : loadError ? (
              <LoadError what="템플릿을" message={loadError} onRetry={loadTemplates} />
            ) : displayTemplates.length === 0 ? (
              <EmptyState icon="template" text="템플릿이 없습니다" />
            ) : (
              displayTemplates.map(tpl => {
                const dm = DOC_TYPE_META[tpl.doc_type as DocType] || { label: tpl.doc_type, icon: 'dot', color: 'var(--text-secondary)' };
                const isSelected = selected?.id === tpl.id;
                return (
                  <div key={tpl.id} {...clickable(() => { setSelected(isSelected ? null : tpl); if (!isSelected) phone.show(); })} style={{
                    padding: '12px 14px', borderRadius: 8, cursor: 'pointer',
                    background: isSelected ? 'var(--surface-raised)' : 'var(--surface)',
                    border: isSelected ? '1px solid var(--border)' : '1px solid var(--border)',
                    transition: 'all 0.15s',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 12, color: dm.color }}><Icon name={dm.icon} /></span>
                        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>{tpl.name}</span>
                        {tpl.is_default && (
                          <span style={{ fontSize: 12, color: 'var(--text)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '1px 7px' }}>기본</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <span style={{ fontSize: 12, color: dm.color, background: `color-mix(in srgb, ${dm.color} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${dm.color} 15%, transparent)`, borderRadius: 8, padding: '1px 7px' }}>{dm.label}</span>
                        {tpl.content_type && (
                          <span style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '1px 7px' }}>
                            {CONTENT_TYPE_META[tpl.content_type as ContentType]?.label ?? tpl.content_type}
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {tpl.content?.slice(0, 80)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Detail */}
        {selected && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div className="ui-phone-only" style={{ padding: '12px 20px 0' }}><button ref={phone.backRef} type="button" className="ui-btn ui-btn-ghost ui-phone-only" onClick={phone.close}><Icon name="arrow-left" /> 목록</button></div>
            <div className="ui-head" style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  {selected.name}
                  {selected.is_default && <span style={{ fontSize: 12, color: 'var(--text)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '2px 8px' }}>기본</span>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                  {DOC_TYPE_META[selected.doc_type as DocType]?.label || selected.doc_type}
                  {selected.content_type && ` · ${CONTENT_TYPE_META[selected.content_type as ContentType]?.label ?? selected.content_type}`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="secondary" size="sm" onClick={() => handleCopy(selected.content)}>
                  {copied ? <><Icon name="check" /> 복사됨</> : <><Icon name="copy" /> 복사</>}
                </Button>
                {!selected.is_default && (
                  <Button variant="ghost" size="sm" onClick={() => handleSetDefault(selected.id)}>기본으로 설정</Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => startEdit(selected)}>수정</Button>
                <Button variant="danger" size="sm" onClick={() => handleDelete(selected.id)}>삭제</Button>
                <button onClick={() => setSelected(null)} className="ui-desktop-only" aria-label="상세 닫기" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 16 }}><Icon name="x" /></button>
              </div>
            </div>
            <div style={{ flex: 1, overflow: 'auto', padding: '20px' }}>
              <pre style={{
                fontSize: 12, color: 'var(--text)', fontFamily: 'var(--font-mono)',
                lineHeight: 1.7, whiteSpace: 'pre-wrap', background: 'var(--surface)',
                border: '1px solid var(--border)', borderRadius: 8, padding: '18px 20px',
              }}>
                {selected.content}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const labelStyle: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 };
const inputSm: React.CSSProperties = {
  width: '100%', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
  borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '7px 10px', fontFamily: 'inherit',
};
