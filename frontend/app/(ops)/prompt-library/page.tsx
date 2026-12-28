'use client';

import { useState, useEffect } from 'react';
import { getPrompts, createPrompt, updatePrompt, deletePrompt } from '@/lib/api';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import PageHeader from '@/components/PageHeader';
import Icon from '@/components/Icon';
import { useLatest } from '@/hooks/useLatest';
import { usePhoneDetail } from '@/hooks/usePhoneDetail';
import { clickable } from '@/lib/clickable';
import { localDateString } from '@/lib/date';

type AIModel = 'claude' | 'gpt' | 'gemini' | 'codex';

const MODEL_META: Record<AIModel, { label: string; color: string }> = {
  claude: { label: 'Claude', color: 'var(--text)' },
  gpt:    { label: 'GPT',    color: 'var(--success)' },
  gemini: { label: 'Gemini', color: 'var(--info)' },
  codex:  { label: 'Codex',  color: 'var(--text-secondary)' },
};

const USAGE_LABEL: Record<string, string> = { plan: '기획', design: '설계', dev_request: '개발 요청', idea: '아이디어' };
// prompt_library.usage_type의 CHECK 제약과 같은 값
const USAGE_TYPES = ['idea', 'plan', 'design', 'dev_request'];

const EMPTY_FORM = { title: '', target_model: 'claude' as AIModel, usage_type: 'plan', category: '', content: '' };

export default function PromptLibraryPage() {
  const [prompts, setPrompts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [modelFilter, setModelFilter] = useState<AIModel | 'all'>('all');
  const [usageFilter, setUsageFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const phone = usePhoneDetail(() => setSelected(null));
  const [copied, setCopied] = useState(false);

  const begin = useLatest();

  useEffect(() => { loadPrompts(); }, [modelFilter, usageFilter]);

  async function loadPrompts() {
    const isLatest = begin();
    setLoading(true);
    setLoadError('');
    try {
      const params: any = {};
      if (modelFilter !== 'all') params.target_model = modelFilter;
      if (usageFilter !== 'all') params.usage_type = usageFilter;
      const data = await getPrompts(params);
      if (isLatest()) setPrompts(Array.isArray(data) ? data : []);
    } catch (e: any) { if (isLatest()) setLoadError(e.message || '잠시 후 다시 시도하세요'); }
    if (isLatest()) setLoading(false);
  }

  async function handleSave() {
    if (!form.title.trim() || !form.content.trim()) return;
    setSaving(true);
    try {
      if (editingId) {
        await updatePrompt(editingId, form);
      } else {
        await createPrompt(form);
      }
      resetForm();
      await loadPrompts();
    } catch (e: any) { alert(e.message); }
    setSaving(false);
  }

  async function handleDelete(id: string) {
    if (!confirm('이 프롬프트를 삭제하시겠습니까?')) return;
    try {
      await deletePrompt(id);
      setPrompts(prev => prev.filter(p => p.id !== id));
      if (selected?.id === id) { setSelected(null); phone.close(); }
    } catch (e: any) { alert(e.message); }
  }

  async function handleCopy(prompt: any) {
    try { await navigator.clipboard.writeText(prompt.content); }
    catch { alert('복사하지 못했습니다. 내용을 직접 선택해 복사하세요.'); return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    // 쓴 시각을 남긴다. 순서는 다음에 불러올 때 바뀐다 (보고 있던 목록이 갑자기 움직이지 않게)
    const last_used_at = new Date().toISOString();
    try {
      await updatePrompt(prompt.id, { last_used_at });
      setPrompts(prev => prev.map(p => (p.id === prompt.id ? { ...p, last_used_at } : p)));
      setSelected((cur: any) => (cur?.id === prompt.id ? { ...cur, last_used_at } : cur));
    } catch (e) { console.warn('프롬프트 사용 시각을 남기지 못했습니다:', e); } // 복사는 끝났으므로 창을 띄우지 않는다
  }

  function startEdit(prompt: any) {
    setForm({ title: prompt.title, target_model: prompt.target_model, usage_type: prompt.usage_type, category: prompt.category || '', content: prompt.content });
    setEditingId(prompt.id);
    setShowForm(true);
    setSelected(null);
    phone.close();
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setShowForm(false);
  }

  const filtered = prompts.filter(p => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return p.title.toLowerCase().includes(q) || p.content.toLowerCase().includes(q);
  });

  return (
    <div className="ui-pair-page" data-open={phone.open || undefined} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader
        title="프롬프트"
        badge={`${prompts.length}개`}
        actions={<Button variant="primary" size="sm" onClick={() => { resetForm(); setShowForm(true); }}>+ 프롬프트 추가</Button>}
      />

      <div className={selected ? 'ui-pair' : undefined} data-open={phone.open || undefined} style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        {/* Left: List */}
        <div style={{ flex: selected ? '0 0 420px' : 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRight: selected ? '1px solid var(--border)' : 'none' }}>

          {/* Filters */}
          <div style={{ padding: '16px 32px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Model filter */}
            <div style={{ display: 'flex', gap: 5 }}>
              {(['all', 'claude', 'gpt', 'gemini', 'codex'] as const).map(m => {
                const mm = m !== 'all' ? MODEL_META[m] : null;
                return (
                  <button key={m} onClick={() => setModelFilter(m)} style={{
                    padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                    background: modelFilter === m ? (mm ? `color-mix(in srgb, ${mm.color} 10%, transparent)` : 'var(--surface-raised)') : 'var(--surface)',
                    border: modelFilter === m ? `1px solid color-mix(in srgb, ${mm ? mm.color : 'var(--text)'} 25%, transparent)` : '1px solid var(--border)',
                    color: modelFilter === m ? (mm?.color || 'var(--text)') : 'var(--text-muted)',
                  }}>{mm?.label || '전체'}</button>
                );
              })}
            </div>
            <div style={{ width: 1, height: 16, background: 'var(--surface-raised)' }} />
            <div style={{ display: 'flex', gap: 5 }}>
              {(['all', ...USAGE_TYPES]).map(u => (
                <button key={u} onClick={() => setUsageFilter(u)} style={{
                  padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                  background: usageFilter === u ? 'var(--surface-raised)' : 'var(--surface)',
                  border: usageFilter === u ? '1px solid var(--border-strong)' : '1px solid var(--border)',
                  color: usageFilter === u ? 'var(--text)' : 'var(--text-muted)',
                }}>{u === 'all' ? '전체' : USAGE_LABEL[u]}</button>
              ))}
            </div>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="검색..." style={{
              marginLeft: 'auto', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
              borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '5px 10px', width: 150,
            }} />
          </div>

          {/* Form */}
          {showForm && (
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', background: 'var(--surface-raised)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="ui-grid" style={{ '--cols': '1fr 1fr', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 }}>제목 *</div>
                    <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="프롬프트 이름" style={inputSm} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 }}>카테고리</div>
                    <input value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} placeholder="예: system, user..." style={inputSm} />
                  </div>
                </div>
                <div className="ui-grid" style={{ '--cols': '1fr 1fr', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 }}>모델</div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {(Object.keys(MODEL_META) as AIModel[]).map(m => (
                        <button key={m} onClick={() => setForm(f => ({ ...f, target_model: m }))} style={{
                          padding: '3px 9px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                          background: form.target_model === m ? `color-mix(in srgb, ${MODEL_META[m].color} 10%, transparent)` : 'var(--surface)',
                          border: form.target_model === m ? `1px solid color-mix(in srgb, ${MODEL_META[m].color} 25%, transparent)` : '1px solid var(--border)',
                          color: form.target_model === m ? MODEL_META[m].color : 'var(--text-muted)',
                        }}>{MODEL_META[m].label}</button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 }}>용도</div>
                    <select value={form.usage_type} onChange={e => setForm(f => ({ ...f, usage_type: e.target.value }))} style={{ ...inputSm, cursor: 'pointer' }}>
                      {USAGE_TYPES.map(u => <option key={u} value={u}>{USAGE_LABEL[u]}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 }}>내용 *</div>
                  <textarea value={form.content} onChange={e => setForm(f => ({ ...f, content: e.target.value }))} rows={5} placeholder="프롬프트 내용을 입력하세요..." style={{ ...inputSm, resize: 'vertical', fontFamily: 'var(--font-mono)', lineHeight: 1.6 }} />
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <Button variant="ghost" size="sm" onClick={resetForm}>취소</Button>
                  <Button variant="primary" size="sm" onClick={handleSave} disabled={saving || !form.title.trim() || !form.content.trim()}>
                    {saving ? '저장 중...' : editingId ? '수정 저장' : '추가'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* List */}
          <div style={{ flex: 1, overflow: 'auto', padding: '16px 32px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {loading ? (
              <EmptyState icon="layers" text="로딩 중..." />
            ) : loadError ? (
              <LoadError what="프롬프트를" message={loadError} onRetry={loadPrompts} />
            ) : filtered.length === 0 ? (
              <EmptyState icon="layers" text="프롬프트가 없습니다" />
            ) : (
              filtered.map(prompt => {
                const mm = MODEL_META[prompt.target_model as AIModel] || { label: prompt.target_model, color: 'var(--text-secondary)' };
                const isSelected = selected?.id === prompt.id;
                return (
                  <div key={prompt.id} {...clickable(() => { setSelected(isSelected ? null : prompt); if (!isSelected) phone.show(); })} style={{
                    padding: '12px 14px', borderRadius: 8, cursor: 'pointer',
                    background: isSelected ? 'var(--surface-raised)' : 'var(--surface)',
                    border: isSelected ? '1px solid var(--border)' : '1px solid var(--border)',
                    transition: 'all 0.15s',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>{prompt.title}</span>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <span style={{ fontSize: 12, color: mm.color, background: `color-mix(in srgb, ${mm.color} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${mm.color} 19%, transparent)`, borderRadius: 8, padding: '1px 7px' }}>{mm.label}</span>
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '1px 7px' }}>{USAGE_LABEL[prompt.usage_type] ?? prompt.usage_type}</span>
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {prompt.content?.slice(0, 100)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Detail panel */}
        {selected && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div className="ui-phone-only" style={{ padding: '12px 20px 0' }}><button ref={phone.backRef} type="button" className="ui-btn ui-btn-ghost ui-phone-only" onClick={phone.close}><Icon name="arrow-left" /> 목록</button></div>
            <div className="ui-head" style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{selected.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                  {MODEL_META[selected.target_model as AIModel]?.label || selected.target_model} · {USAGE_LABEL[selected.usage_type] ?? selected.usage_type}
                  {selected.category && ` · ${selected.category}`}
                  {` · ${selected.last_used_at ? `마지막 사용 ${localDateString(new Date(selected.last_used_at))}` : '사용 기록 없음'}`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="secondary" size="sm" onClick={() => handleCopy(selected)}>
                  {copied ? <><Icon name="check" /> 복사됨</> : <><Icon name="copy" /> 복사</>}
                </Button>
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

const inputSm: React.CSSProperties = {
  width: '100%', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
  borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '7px 10px', fontFamily: 'inherit',
};
