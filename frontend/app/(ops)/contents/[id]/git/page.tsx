'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { getGitChanges, createGitChange, updateGitChange } from '@/lib/api';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import Icon from '@/components/Icon';

type MergeStatus = 'open' | 'merged' | 'closed';

const MERGE_STATUS_META: Record<MergeStatus, { label: string; color: string; bg: string }> = {
  open:   { label: '열림',   color: 'var(--success)', bg: 'color-mix(in srgb, var(--success) 10%, transparent)' },
  merged: { label: '병합됨', color: 'var(--text-secondary)', bg: 'var(--surface-raised)' },
  closed: { label: '닫힘', color: 'var(--text-muted)', bg: 'var(--text-muted)' },
};

const EMPTY_FORM = { branch_name: '', commit_sha: '', pr_url: '', merge_status: 'open' as MergeStatus, notes: '' };

export default function ContentGitPage() {
  const params = useParams();
  const id = params.id as string;

  const [gitChanges, setGitChanges] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => { loadData(); }, [id]);

  async function loadData() {
    setLoadError('');
    try {
      const data = await getGitChanges(id);
      setGitChanges(Array.isArray(data) ? data : []);
    } catch (e: any) { setLoadError(e.message || '잠시 후 다시 시도하세요'); }
    setLoading(false);
  }

  async function handleSubmit() {
    setSaving(true);
    try {
      if (editingId) {
        await updateGitChange(editingId, form);
      } else {
        await createGitChange({ content_item_id: id, ...form });
      }
      setForm(EMPTY_FORM);
      setShowForm(false);
      setEditingId(null);
      await loadData();
    } catch (e: any) { alert(e.message); }
    setSaving(false);
  }

  function startEdit(gc: any) {
    setForm({
      branch_name: gc.branch_name || '',
      commit_sha: gc.commit_sha || '',
      pr_url: gc.pr_url || '',
      merge_status: gc.merge_status || 'open',
      notes: gc.notes || '',
    });
    setEditingId(gc.id);
    setShowForm(true);
  }

  function cancelForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setShowForm(false);
  }

  return (
    <div style={{ padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* Header */}
      <Card style={{ padding: '14px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Git 브랜치 및 PR 정보를 관리합니다</div>
          {!showForm && (
            <Button variant="secondary" size="sm" onClick={() => setShowForm(true)}>
              + Git 정보 추가
            </Button>
          )}
        </div>
      </Card>

      {/* Form */}
      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>{editingId ? 'Git 정보 수정' : 'Git 정보 추가'}</CardTitle>
            <button onClick={cancelForm} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 14 }}><Icon name="x" /></button>
          </CardHeader>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <FormField label="브랜치 이름" placeholder="feature/my-content" value={form.branch_name} onChange={v => setForm(f => ({ ...f, branch_name: v }))} monospace />
              <FormField label="커밋 SHA" placeholder="a1b2c3d..." value={form.commit_sha} onChange={v => setForm(f => ({ ...f, commit_sha: v }))} monospace />
            </div>
            <FormField label="PR 주소" placeholder="https://github.com/..." value={form.pr_url} onChange={v => setForm(f => ({ ...f, pr_url: v }))} />

            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>병합 상태</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(Object.keys(MERGE_STATUS_META) as MergeStatus[]).map(s => {
                  const m = MERGE_STATUS_META[s];
                  return (
                    <button key={s} onClick={() => setForm(f => ({ ...f, merge_status: s }))} style={{
                      padding: '5px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                      background: form.merge_status === s ? m.bg : 'var(--surface)',
                      border: form.merge_status === s ? `1px solid color-mix(in srgb, ${m.color} 25%, transparent)` : '1px solid var(--border)',
                      color: form.merge_status === s ? m.color : 'var(--text-muted)',
                    }}>{m.label}</button>
                  );
                })}
              </div>
            </div>

            <FormField label="메모" placeholder="메모 (선택사항)" value={form.notes} onChange={v => setForm(f => ({ ...f, notes: v }))} />

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="ghost" size="sm" onClick={cancelForm}>취소</Button>
              <Button variant="primary" size="sm" onClick={handleSubmit} disabled={saving || !form.branch_name}>
                {saving ? '저장 중...' : editingId ? '수정 저장' : '추가'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Git Changes List */}
      {loading ? (
        <Card><EmptyState icon="branch" text="로딩 중..." /></Card>
      ) : loadError ? (
        <Card><LoadError what="Git 정보를" message={loadError} onRetry={loadData} /></Card>
      ) : gitChanges.length === 0 ? (
        <Card><EmptyState icon="branch" text="Git 정보가 없습니다. 브랜치를 생성하고 연결하세요." /></Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {gitChanges.map((gc) => {
            const ms = MERGE_STATUS_META[gc.merge_status as MergeStatus] || MERGE_STATUS_META.open;
            return (
              <Card key={gc.id}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13, fontFamily: 'var(--font-mono)', color: 'var(--text)', fontWeight: 500 }}><Icon name="branch" /> {gc.branch_name}</span>
                      <span style={{ fontSize: 12, color: ms.color, background: ms.bg, border: `1px solid color-mix(in srgb, ${ms.color} 19%, transparent)`, borderRadius: 8, padding: '2px 8px' }}>{ms.label}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {gc.commit_sha && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <span style={{ fontSize: 12, color: 'var(--text-muted)', width: 56, flexShrink: 0, paddingTop: 1 }}>커밋</span>
                          <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{gc.commit_sha.slice(0, 8)}</span>
                        </div>
                      )}
                      {gc.pr_url && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <span style={{ fontSize: 12, color: 'var(--text-muted)', width: 56, flexShrink: 0, paddingTop: 1 }}>PR</span>
                          <a href={gc.pr_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--info)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {gc.pr_url}
                          </a>
                        </div>
                      )}
                      {gc.notes && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, padding: '8px 12px', background: 'var(--surface)', borderRadius: 8, borderLeft: '2px solid var(--border)' }}>
                          {gc.notes}
                        </div>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <Button variant="ghost" size="sm" onClick={() => startEdit(gc)}>수정</Button>
                  </div>
                </div>
                <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
                  {new Date(gc.created_at).toLocaleString('ko-KR')}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FormField({ label, placeholder, value, onChange, monospace }: {
  label: string; placeholder?: string; value: string;
  onChange: (v: string) => void; monospace?: boolean;
}) {
  return (
    <div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{label}</div>
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
          borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '8px 12px', 
          fontFamily: monospace ? '"SF Mono", "Fira Code", monospace' : 'inherit',
        }}
      />
    </div>
  );
}
