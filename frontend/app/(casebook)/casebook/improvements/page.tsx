'use client';

// 개선 로그: 상태(proposed → approved → applied → verified), 반영 버전, 반영 전후 지표
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageHeader from '@/components/PageHeader';
import Card, { EmptyState } from '@/components/Card';
import Button from '@/components/Button';
import { createCbImprovement, deleteCbImprovement, getCbImprovements, getCbVersions, updateCbImprovement } from '@/lib/api';
import {
  IMPROVEMENT_STATUSES, IMPROVEMENT_TRANSITIONS, improvementView, metricChange, noteProblem, NOTE_MAX, STATUS_COLOR, STATUS_LABEL,
  TARGET_LABEL, TARGET_TYPES, type CbImprovement, type CbVersion, type ImprovementStatus, type TargetType,
} from '@/lib/casebook/format';
import { ErrorLine, Field, inputStyle, selectStyle, Pill, tdStyle, thStyle } from '@/components/casebook/ui';
import Icon from '@/components/Icon';

const errText = (e: unknown) => (e instanceof Error ? e.message : '요청에 실패했습니다.');

export default function ImprovementsPage() {
  return <Suspense fallback={null}><Improvements /></Suspense>;
}

function Improvements() {
  const linked = useSearchParams().get('status') ?? ''; // 통합 홈에서 승인된 항목만 열 때
  const [items, setItems] = useState<CbImprovement[]>([]);
  const [versions, setVersions] = useState<CbVersion[]>([]);
  const [filter, setFilter] = useState({ status: IMPROVEMENT_STATUSES.some((s) => s === linked) ? linked : '', target_type: '' });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [imp, ver] = await Promise.all([getCbImprovements(), getCbVersions()]);
      setItems(imp?.data ?? []);
      setVersions(ver?.data ?? []);
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function patch(id: string, params: Partial<CbImprovement>) {
    try {
      await updateCbImprovement(id, params);
      await load();
    } catch (e) {
      setError(errText(e));
    }
  }

  async function remove(id: string) {
    if (!confirm('이 개선 항목을 삭제할까요?')) return;
    try {
      await deleteCbImprovement(id);
      await load();
    } catch (e) {
      setError(errText(e));
    }
  }

  const { rows, counts } = improvementView(items, filter);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="개선 로그" badge={`${rows.length}건`} />
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 28px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="ui-grid ui-grid-2" style={{ '--cols': 'repeat(4, 1fr)', gap: 12 }}>
          {IMPROVEMENT_STATUSES.map(s => (
            <Card key={s} style={{ padding: '14px 18px', cursor: 'pointer' }} onClick={() => setFilter(f => ({ ...f, status: f.status === s ? '' : s }))}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{STATUS_LABEL[s]}{filter.status === s ? ' · 필터' : ''}</div>
              <div style={{ fontSize: 20, fontWeight: 600, color: STATUS_COLOR[s] }}>{counts[s]}</div>
            </Card>
          ))}
        </div>

        <NewImprovement onCreated={load} />

        <div style={{ display: 'flex', gap: 8 }}>
          <select value={filter.status} onChange={(e) => setFilter(f => ({ ...f, status: e.target.value }))} style={selectStyle} aria-label="상태">
            <option value="">모든 상태</option>
            {IMPROVEMENT_STATUSES.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select value={filter.target_type} onChange={(e) => setFilter(f => ({ ...f, target_type: e.target.value }))} style={selectStyle} aria-label="대상">
            <option value="">모든 대상</option>
            {TARGET_TYPES.map(t => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
          </select>
        </div>

        <ErrorLine message={error} />
        <Card style={{ padding: 0, overflow: 'auto', flex: 'none' }}>
          {!loading && rows.length === 0 ? <EmptyState icon="refresh" text="개선 항목이 없습니다" /> : (
            <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>{['상태', '대상', '방법 메모', '출처', '반영 버전', '전', '후', '변화', ''].map(h => <th key={h} style={thStyle}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map(i => <Row key={i.id} item={i} versions={versions} onPatch={(p) => patch(i.id, p)} onDelete={() => remove(i.id)} />)}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function Row({ item, versions, onPatch, onDelete }: {
  item: CbImprovement; versions: CbVersion[]; onPatch: (p: Partial<CbImprovement>) => void; onDelete: () => void;
}) {
  const [version, setVersion] = useState(item.applied_version ?? '');
  const [before, setBefore] = useState(item.before_metric === null ? '' : String(item.before_metric));
  const [after, setAfter] = useState(item.after_metric === null ? '' : String(item.after_metric));
  const options = versions.filter(v => v.target_type === item.target_type);
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const dirty = version !== (item.applied_version ?? '') || num(before) !== item.before_metric || num(after) !== item.after_metric;

  function move(to: ImprovementStatus) {
    const params: Partial<CbImprovement> = { status: to };
    if (dirty) Object.assign(params, { applied_version: version || null, before_metric: num(before), after_metric: num(after) });
    onPatch(params);
  }

  return (
    <tr>
      <td style={tdStyle}><Pill text={STATUS_LABEL[item.status]} color={STATUS_COLOR[item.status]} /></td>
      <td style={tdStyle}>{TARGET_LABEL[item.target_type]}</td>
      <td className="ui-cell-main" style={{ ...tdStyle, maxWidth: 320 }}>{item.method_note}</td>
      <td data-label="출처" style={tdStyle}>{item.source_case_id ? <Link href={`/casebook/cases/${item.source_case_id}`} style={{ color: 'var(--text)', fontSize: 12 }}>케이스</Link> : '—'}</td>
      <td data-label="반영 버전" style={tdStyle}>
        <input list={`versions-${item.id}`} value={version} onChange={(e) => setVersion(e.target.value)} style={{ ...inputStyle, width: 90 }} placeholder="v1" />
        <datalist id={`versions-${item.id}`}>{options.map(v => <option key={v.id} value={v.version} />)}</datalist>
      </td>
      <td data-label="전" style={tdStyle}><input type="number" value={before} onChange={(e) => setBefore(e.target.value)} style={{ ...inputStyle, width: 70 }} /></td>
      <td data-label="후" style={tdStyle}><input type="number" value={after} onChange={(e) => setAfter(e.target.value)} style={{ ...inputStyle, width: 70 }} /></td>
      <td data-label="변화" style={{ ...tdStyle, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{metricChange(item.before_metric, item.after_metric)}</td>
      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
        <div className="ui-wrap" style={{ display: 'flex', gap: 6 }}>
          {dirty && <Button size="sm" variant="secondary" onClick={() => onPatch({ applied_version: version || null, before_metric: num(before), after_metric: num(after) })}>저장</Button>}
          {IMPROVEMENT_TRANSITIONS[item.status].map(to => (
            <Button key={to} size="sm" variant={IMPROVEMENT_STATUSES.indexOf(to) > IMPROVEMENT_STATUSES.indexOf(item.status) ? 'primary' : 'ghost'} onClick={() => move(to)}>
              <Icon name="arrow-right" /> {STATUS_LABEL[to]}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={onDelete}>삭제</Button>
        </div>
      </td>
    </tr>
  );
}

function NewImprovement({ onCreated }: { onCreated: () => void }) {
  const [form, setForm] = useState({ target_type: 'pattern' as TargetType, method_note: '' });
  const [error, setError] = useState<string | null>(null);
  const problem = form.method_note ? noteProblem(form.method_note) : null;

  async function add() {
    setError(null);
    try {
      await createCbImprovement(form);
      setForm(f => ({ ...f, method_note: '' }));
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
        <Field label="새 개선 제안 (방법 메모)" width="100%">
          <input value={form.method_note} maxLength={NOTE_MAX} onChange={(e) => setForm(f => ({ ...f, method_note: e.target.value }))} style={inputStyle} />
        </Field>
        <Button size="sm" variant="primary" disabled={!form.method_note.trim() || Boolean(problem)} onClick={add}>제안 추가</Button>
      </div>
      <ErrorLine message={error ?? problem} />
    </Card>
  );
}
