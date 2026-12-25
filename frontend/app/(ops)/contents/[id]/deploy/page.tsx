'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { getDeployments, createDeployment, updateDeployment, markDeploymentSuccess } from '@/lib/api';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import { DeployStatusDot } from '@/components/StatusBadge';
import Icon from '@/components/Icon';

type Platform = 'cloudflare' | 'vercel' | 'railway' | 'other';
type Environment = 'prod' | 'staging' | 'dev';
type DeployStatus = 'pending' | 'success' | 'failed';

const PLATFORM_META: Record<Platform, { label: string; color: string }> = {
  cloudflare: { label: 'Cloudflare', color: 'var(--warning)' },
  vercel:     { label: 'Vercel',     color: 'var(--text)' },
  railway:    { label: 'Railway',    color: 'var(--text-secondary)' },
  other:      { label: '기타',      color: 'var(--text-secondary)' },
};

const ENV_META: Record<Environment, { label: string; color: string }> = {
  prod:    { label: '운영', color: 'var(--success)' },
  staging: { label: '스테이징',   color: 'var(--warning)' },
  dev:     { label: '개발',       color: 'var(--info)' },
};

const STATUS_META: Record<DeployStatus, { label: string; color: string }> = {
  pending: { label: '대기', color: 'var(--warning)' },
  success: { label: '성공', color: 'var(--success)' },
  failed:  { label: '실패',  color: 'var(--danger)' },
};

const EMPTY_FORM = {
  platform: 'vercel' as Platform,
  environment: 'prod' as Environment,
  status: 'pending' as DeployStatus,
  deploy_url: '',
  notes: '',
};

export default function ContentDeployPage() {
  const params = useParams();
  const id = params.id as string;

  const [deployments, setDeployments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [markingSuccess, setMarkingSuccess] = useState<string | null>(null);

  useEffect(() => { loadData(); }, [id]);

  async function loadData() {
    setLoadError('');
    try {
      const res = await getDeployments({ content_item_id: id });
      setDeployments(Array.isArray(res) ? res : (res?.data ?? []));
    } catch (e: any) { setLoadError(e.message || '잠시 후 다시 시도하세요'); }
    setLoading(false);
  }

  async function handleSubmit() {
    setSaving(true);
    try {
      if (editingId) {
        await updateDeployment(editingId, form);
      } else {
        await createDeployment({ content_item_id: id, ...form });
      }
      setForm(EMPTY_FORM);
      setShowForm(false);
      setEditingId(null);
      await loadData();
    } catch (e: any) { alert(e.message); }
    setSaving(false);
  }

  async function handleMarkSuccess(depId: string) {
    const url = prompt('배포 URL을 입력하세요 (선택사항):');
    if (url === null) return; // 취소
    setMarkingSuccess(depId);
    try {
      await markDeploymentSuccess(depId, url || undefined);
      await loadData();
    } catch (e: any) { alert(e.message); }
    setMarkingSuccess(null);
  }

  function startEdit(dep: any) {
    setForm({
      platform: dep.platform || 'vercel',
      environment: dep.environment || 'prod',
      status: dep.status || 'pending',
      deploy_url: dep.deploy_url || '',
      notes: dep.notes || '',
    });
    setEditingId(dep.id);
    setShowForm(true);
  }

  function cancelForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setShowForm(false);
  }

  const latestSuccess = deployments.find(d => d.status === 'success');

  return (
    <div style={{ padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* Live deployment banner */}
      {latestSuccess?.deploy_url && (
        <div style={{ padding: '10px 16px', borderRadius: 8, background: 'color-mix(in srgb, var(--success) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--success)', flexShrink: 0 }} />
          <span style={{ fontSize: 12, color: 'var(--success)', flex: 1 }}>배포 완료</span>
          <a href={latestSuccess.deploy_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--success)', fontFamily: 'var(--font-mono)', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {latestSuccess.deploy_url} <Icon name="external" />
          </a>
        </div>
      )}

      {/* Header */}
      <Card style={{ padding: '14px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>배포 이력을 등록하고 추적합니다</div>
          {!showForm && (
            <Button variant="secondary" size="sm" onClick={() => setShowForm(true)}>+ 배포 등록</Button>
          )}
        </div>
      </Card>

      {/* Form */}
      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>{editingId ? '배포 수정' : '배포 등록'}</CardTitle>
            <button onClick={cancelForm} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 14 }}><Icon name="x" /></button>
          </CardHeader>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Platform */}
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>플랫폼</div>
              <div style={{ display: 'flex', gap: 7 }}>
                {(Object.keys(PLATFORM_META) as Platform[]).map(p => {
                  const m = PLATFORM_META[p];
                  return (
                    <button key={p} onClick={() => setForm(f => ({ ...f, platform: p }))} style={{
                      padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                      background: form.platform === p ? `color-mix(in srgb, ${m.color} 10%, transparent)` : 'var(--surface)',
                      border: form.platform === p ? `1px solid color-mix(in srgb, ${m.color} 25%, transparent)` : '1px solid var(--border)',
                      color: form.platform === p ? m.color : 'var(--text-muted)',
                    }}>{m.label}</button>
                  );
                })}
              </div>
            </div>

            {/* Environment + Status */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>환경</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {(Object.keys(ENV_META) as Environment[]).map(e => {
                    const m = ENV_META[e];
                    return (
                      <button key={e} onClick={() => setForm(f => ({ ...f, environment: e }))} style={{
                        padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                        background: form.environment === e ? `color-mix(in srgb, ${m.color} 10%, transparent)` : 'var(--surface)',
                        border: form.environment === e ? `1px solid color-mix(in srgb, ${m.color} 25%, transparent)` : '1px solid var(--border)',
                        color: form.environment === e ? m.color : 'var(--text-muted)',
                      }}>{m.label}</button>
                    );
                  })}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>상태</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {(Object.keys(STATUS_META) as DeployStatus[]).map(s => {
                    const m = STATUS_META[s];
                    return (
                      <button key={s} onClick={() => setForm(f => ({ ...f, status: s }))} style={{
                        padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                        background: form.status === s ? `color-mix(in srgb, ${m.color} 10%, transparent)` : 'var(--surface)',
                        border: form.status === s ? `1px solid color-mix(in srgb, ${m.color} 25%, transparent)` : '1px solid var(--border)',
                        color: form.status === s ? m.color : 'var(--text-muted)',
                      }}>{m.label}</button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* URL + Notes */}
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>배포 주소</div>
              <input value={form.deploy_url} onChange={e => setForm(f => ({ ...f, deploy_url: e.target.value }))} placeholder="https://..." style={inputStyle} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>메모</div>
              <input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="메모 (선택사항)" style={inputStyle} />
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="ghost" size="sm" onClick={cancelForm}>취소</Button>
              <Button variant="primary" size="sm" onClick={handleSubmit} disabled={saving}>
                {saving ? '저장 중...' : editingId ? '수정 저장' : '등록'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Deployments List */}
      {loading ? (
        <Card><EmptyState icon="external" text="로딩 중..." /></Card>
      ) : loadError ? (
        <Card><LoadError what="배포 이력을" message={loadError} onRetry={loadData} /></Card>
      ) : deployments.length === 0 ? (
        <Card><EmptyState icon="external" text="배포 이력이 없습니다. 배포 후 등록하세요." /></Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {deployments.map(dep => {
            const pm = PLATFORM_META[dep.platform as Platform] || PLATFORM_META.other;
            const em = ENV_META[dep.environment as Environment] || ENV_META.prod;
            return (
              <Card key={dep.id}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                      <DeployStatusDot value={dep.status} />
                      <span style={{ fontSize: 13, fontWeight: 500, color: pm.color }}>{pm.label}</span>
                      <span style={{ fontSize: 12, color: em.color, background: `color-mix(in srgb, ${em.color} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${em.color} 19%, transparent)`, borderRadius: 8, padding: '2px 8px' }}>{em.label}</span>
                    </div>
                    {dep.deploy_url && (
                      <a href={dep.deploy_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--info)', fontFamily: 'var(--font-mono)', display: 'block', marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {dep.deploy_url} <Icon name="external" />
                      </a>
                    )}
                    {dep.notes && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{dep.notes}</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    {dep.status === 'pending' && (
                      <Button variant="secondary" size="sm" onClick={() => handleMarkSuccess(dep.id)} disabled={markingSuccess === dep.id}>
                        {markingSuccess === dep.id ? '...' : <><Icon name="check" /> 성공</>}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => startEdit(dep)}>수정</Button>
                  </div>
                </div>
                <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
                  {dep.deployed_at ? new Date(dep.deployed_at).toLocaleString('ko-KR') : new Date(dep.created_at).toLocaleString('ko-KR')}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
  borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '8px 12px', fontFamily: 'inherit',
};
