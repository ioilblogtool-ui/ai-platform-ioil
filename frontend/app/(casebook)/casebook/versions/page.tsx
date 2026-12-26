'use client';

// 버전 이력: 대상(채점 기준·패턴·명령·템플릿)별 버전과 변경 메모
import { useCallback, useEffect, useState } from 'react';
import PageHeader from '@/components/PageHeader';
import Card, { EmptyState } from '@/components/Card';
import Button from '@/components/Button';
import { createCbVersion, deleteCbVersion, getCbImprovements, getCbVersions } from '@/lib/api';
import { localDateString } from '@/lib/date';
import { noteProblem, NOTE_MAX, TARGET_LABEL, TARGET_TYPES, type CbImprovement, type CbVersion, type TargetType } from '@/lib/casebook/format';
import { ErrorLine, Field, inputStyle, selectStyle, tdStyle, thStyle } from '@/components/casebook/ui';

const errText = (e: unknown) => (e instanceof Error ? e.message : '요청에 실패했습니다.');

export default function VersionsPage() {
  const [versions, setVersions] = useState<CbVersion[]>([]);
  const [improvements, setImprovements] = useState<CbImprovement[]>([]);
  const [targetType, setTargetType] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ver, imp] = await Promise.all([getCbVersions({ target_type: targetType || undefined }), getCbImprovements()]);
      setVersions(ver?.data ?? []);
      setImprovements(imp?.data ?? []);
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [targetType]);

  useEffect(() => { load(); }, [load]);

  async function remove(id: string) {
    if (!confirm('이 버전 기록을 삭제할까요? 개선 항목의 반영 버전 값은 그대로 남습니다.')) return;
    try {
      await deleteCbVersion(id);
      await load();
    } catch (e) {
      setError(errText(e));
    }
  }

  const linked = (v: CbVersion) => improvements.filter(i => i.target_type === v.target_type && i.applied_version === v.version).length;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="버전 이력" badge={`${versions.length}건`} />
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 28px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <NewVersion onCreated={load} />
        <div>
          <select value={targetType} onChange={(e) => setTargetType(e.target.value)} style={selectStyle} aria-label="대상">
            <option value="">모든 대상</option>
            {TARGET_TYPES.map(t => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
          </select>
        </div>
        <ErrorLine message={error} />
        <Card style={{ padding: 0, overflow: 'auto', flex: 'none' }}>
          {!loading && versions.length === 0 ? <EmptyState icon="layers" text="버전 기록이 없습니다" /> : (
            <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['출시일', '대상', '버전', '변경 메모', '반영된 개선', ''].map(h => <th key={h} style={thStyle}>{h}</th>)}</tr></thead>
              <tbody>
                {versions.map(v => (
                  <tr key={v.id}>
                    <td style={tdStyle}>{v.released_at}</td>
                    <td style={tdStyle}>{TARGET_LABEL[v.target_type]}</td>
                    <td className="ui-cell-main" style={{ ...tdStyle, color: 'var(--text)' }}>{v.version}</td>
                    <td className="ui-cell-wide" style={{ ...tdStyle, maxWidth: 420 }}>{v.change_note ?? '—'}</td>
                    <td data-label="반영된 개선" style={tdStyle}>{linked(v)}</td>
                    <td style={tdStyle}><Button size="sm" variant="ghost" onClick={() => remove(v.id)}>삭제</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function NewVersion({ onCreated }: { onCreated: () => void }) {
  const [form, setForm] = useState({ target_type: 'pattern' as TargetType, version: '', released_at: localDateString(), change_note: '' });
  const [error, setError] = useState<string | null>(null);
  const problem = form.change_note ? noteProblem(form.change_note) : null;

  async function add() {
    setError(null);
    try {
      await createCbVersion({ ...form, change_note: form.change_note || null });
      setForm(f => ({ ...f, version: '', change_note: '' }));
      onCreated();
    } catch (e) {
      setError(errText(e));
    }
  }

  return (
    <Card style={{ padding: '14px 18px' }}>
      <div className="ui-wrap" style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
        <Field label="대상">
          <select value={form.target_type} onChange={(e) => setForm(f => ({ ...f, target_type: e.target.value as TargetType }))} style={selectStyle}>
            {TARGET_TYPES.map(t => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
          </select>
        </Field>
        <Field label="버전 *" width={110}>
          <input value={form.version} onChange={(e) => setForm(f => ({ ...f, version: e.target.value }))} style={inputStyle} placeholder="v1.1" />
        </Field>
        <Field label="출시일" width={150}>
          <input type="date" value={form.released_at} onChange={(e) => setForm(f => ({ ...f, released_at: e.target.value }))} style={inputStyle} />
        </Field>
        <Field label="변경 메모" width="100%">
          <input value={form.change_note} maxLength={NOTE_MAX} onChange={(e) => setForm(f => ({ ...f, change_note: e.target.value }))} style={inputStyle} />
        </Field>
        <Button size="sm" variant="primary" disabled={!form.version.trim() || Boolean(problem)} onClick={add}>버전 추가</Button>
      </div>
      <ErrorLine message={error ?? problem} />
    </Card>
  );
}
