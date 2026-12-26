'use client';

// 케이스 목록: 필터(종류·패키지·단계) + 표 + 새 케이스 입력
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import PageHeader from '@/components/PageHeader';
import Card, { EmptyState } from '@/components/Card';
import Button from '@/components/Button';
import { createCbCase, getCbCases } from '@/lib/api';
import { localDateString } from '@/lib/date';
import { currentMonth, formatMinutes, KIND_COLOR, KIND_LABEL, rawDeleteDue, rawDeleteState, type CaseKind, type CbCase } from '@/lib/casebook/format';
import { CodeSelect, CodeText, ErrorLine, Field, inputStyle, selectStyle, MissingCodesNotice, Pill, tdStyle, thStyle, useCodeLists } from '@/components/casebook/ui';
import { clickableRow } from '@/lib/clickable';
import Icon from '@/components/Icon';

const KINDS: CaseKind[] = ['real', 'pilot', 'test'];
const RAW_STATE: Record<string, { text: string; color: string } | null> = {
  done: { text: '삭제 완료', color: 'var(--success)' },
  overdue: { text: '기한 지남', color: 'var(--danger)' },
  soon: { text: '기한 임박', color: 'var(--warning)' },
  ok: null,
  none: null,
};

export default function CasesPage() {
  const router = useRouter();
  const { lists, loaded } = useCodeLists();
  const [cases, setCases] = useState<CbCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState({ kind: '', package_code: '', stage: '' });
  const [showForm, setShowForm] = useState(false);
  const [allCases, setAllCases] = useState<CbCase[]>([]);
  const [dueOnly, setDueOnly] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCbCases(filter);
      setCases(res?.data ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  // 원문 삭제 안내는 필터와 관계없이 전체 케이스로 센다. 못 불러오면 안내만 숨긴다
  useEffect(() => { getCbCases().then(res => setAllCases(res?.data ?? [])).catch(() => {}); }, []);

  const today = localDateString();
  const due = rawDeleteDue(allCases, today);
  const rows = dueOnly ? due.items : cases;
  const totalMinutes = rows.reduce((s, c) => s + (c.total_minutes ?? 0), 0);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="케이스" badge={`${rows.length}건`} actions={
        <Button variant="primary" size="sm" onClick={() => setShowForm(v => !v)}>{showForm ? '닫기' : '+ 새 케이스'}</Button>
      } />
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 28px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {loaded && <MissingCodesNotice lists={lists} keys={['package', 'stage', 'step']} />}

        {due.items.length > 0 && (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
            <Icon name="alert" color={due.overdue ? 'var(--danger)' : 'var(--warning)'} />
            <span style={{ flex: 1 }}>
              원문을 삭제할 케이스: {[due.overdue && `기한 지남 ${due.overdue}건`, due.soon && `7일 이내 ${due.soon}건`].filter(Boolean).join(' · ')}
            </span>
            <Button size="sm" aria-pressed={dueOnly} onClick={() => setDueOnly(v => !v)}>{dueOnly ? '전체 목록 보기' : '모아 보기'}</Button>
          </div>
        )}

        <div className="ui-grid ui-grid-2" style={{ '--cols': 'repeat(4, 1fr)', gap: 12 }}>
          <Stat label="케이스" value={`${rows.length}건`} />
          {KINDS.map(k => <Stat key={k} label={KIND_LABEL[k]} value={`${rows.filter(c => c.kind === k).length}건`} color={KIND_COLOR[k]} />)}
        </div>

        {showForm && <NewCaseForm lists={lists} onCreated={(c) => router.push(`/casebook/cases/${c.id}`)} />}

        <div className="ui-wrap" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {!dueOnly && <>
          <select value={filter.kind} onChange={(e) => setFilter(f => ({ ...f, kind: e.target.value }))} style={selectStyle} aria-label="종류">
            <option value="">모든 종류</option>
            {KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
          <CodeSelect lists={lists} listKey="package" value={filter.package_code} allowEmpty emptyLabel="모든 패키지"
            onChange={(v) => setFilter(f => ({ ...f, package_code: v }))} />
          <CodeSelect lists={lists} listKey="stage" value={filter.stage} allowEmpty emptyLabel="모든 단계"
            onChange={(v) => setFilter(f => ({ ...f, stage: v }))} />
          </>}
          {dueOnly && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>전체 케이스에서 삭제 기한이 빠른 순서로 봅니다</span>}
          <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-muted)' }}>총 소요 {formatMinutes(totalMinutes)}</span>
        </div>

        <ErrorLine message={error} />
        <Card style={{ padding: 0, overflow: 'auto', flex: 'none' }}>
          {!loading && rows.length === 0 ? (
            <EmptyState icon="list" text="케이스가 없습니다" />
          ) : (
            <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {['시작 월', '종류', '패키지', '단계', '구간', '그룹', 'AI', '이벤트', '소요', '원문'].map(h => <th key={h} style={thStyle}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(c => {
                  const raw = RAW_STATE[rawDeleteState(c, today)];
                  return (
                    <tr key={c.id} {...clickableRow(() => router.push(`/casebook/cases/${c.id}`))} style={{ cursor: 'pointer' }}>
                      <td className="ui-cell-main" style={tdStyle}>{c.started_month}</td>
                      <td style={tdStyle}><Pill text={KIND_LABEL[c.kind]} color={KIND_COLOR[c.kind]} /></td>
                      <td style={tdStyle}><CodeText lists={lists} listKey="package" code={c.package_code} /></td>
                      <td style={tdStyle}><CodeText lists={lists} listKey="stage" code={c.stage} /></td>
                      <td data-label="구간" style={tdStyle}><CodeText lists={lists} listKey="career_band" code={c.career_band} /></td>
                      <td data-label="그룹" style={tdStyle}><CodeText lists={lists} listKey="role_group" code={c.role_group} /></td>
                      <td data-label="AI" style={tdStyle}>{c.ai_used ? '사용' : '—'}</td>
                      <td data-label="이벤트" style={tdStyle}>{c.event_count ?? 0}</td>
                      <td data-label="소요" style={tdStyle}>{formatMinutes(c.total_minutes ?? 0)}</td>
                      <td data-label="원문" style={tdStyle}>
                        {raw ? <Pill text={raw.text} color={raw.color} /> : (c.raw_delete_due_at ?? '—')}
                        {dueOnly && <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>{c.raw_delete_due_at}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, color = 'var(--text)' }: { label: string; value: string; color?: string }) {
  return (
    <Card style={{ padding: '14px 18px' }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 600, color }}>{value}</div>
    </Card>
  );
}

function NewCaseForm({ lists, onCreated }: { lists: ReturnType<typeof useCodeLists>['lists']; onCreated: (c: CbCase) => void }) {
  const [form, setForm] = useState({
    kind: 'test' as CaseKind, package_code: '', stage: '', career_band: '', role_group: '',
    started_month: currentMonth(), ai_used: false, raw_delete_due_at: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const res = await createCbCase({
        ...form,
        career_band: form.career_band || null,
        role_group: form.role_group || null,
        raw_delete_due_at: form.raw_delete_due_at || null,
      });
      onCreated(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>원문·개인정보는 적지 않습니다. 코드와 월 단위 날짜만 기록합니다.</div>
      <div className="ui-grid ui-grid-2" style={{ '--cols': 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        <Field label="종류">
          <select value={form.kind} onChange={(e) => set('kind', e.target.value as CaseKind)} style={selectStyle}>
            {KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label="패키지 *"><CodeSelect lists={lists} listKey="package" value={form.package_code} onChange={(v) => set('package_code', v)} /></Field>
        <Field label="단계 *"><CodeSelect lists={lists} listKey="stage" value={form.stage} onChange={(v) => set('stage', v)} /></Field>
        <Field label="시작 월 *">
          <input type="month" value={form.started_month} onChange={(e) => set('started_month', e.target.value)} style={inputStyle} />
        </Field>
        <Field label="구간"><CodeSelect lists={lists} listKey="career_band" value={form.career_band} allowEmpty onChange={(v) => set('career_band', v)} /></Field>
        <Field label="그룹"><CodeSelect lists={lists} listKey="role_group" value={form.role_group} allowEmpty onChange={(v) => set('role_group', v)} /></Field>
        <Field label="원문 삭제 기한">
          <input type="date" value={form.raw_delete_due_at} onChange={(e) => set('raw_delete_due_at', e.target.value)} style={inputStyle} />
        </Field>
        <Field label="AI 사용">
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, height: 30 }}>
            <input type="checkbox" checked={form.ai_used} onChange={(e) => set('ai_used', e.target.checked)} /> 사용함
          </label>
        </Field>
      </div>
      <ErrorLine message={error} />
      <div><Button variant="primary" size="sm" disabled={saving || !form.package_code || !form.stage} onClick={submit}>{saving ? '저장 중…' : '케이스 만들기'}</Button></div>
    </Card>
  );
}
