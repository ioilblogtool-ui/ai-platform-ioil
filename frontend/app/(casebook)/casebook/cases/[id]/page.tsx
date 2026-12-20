'use client';

// 케이스 상세: 기본 정보 · 단계 타임라인 · 단계별 시간 · 회고 3줄 · 연결된 개선 항목
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import PageHeader from '@/components/PageHeader';
import Card, { CardHeader, CardTitle, EmptyState } from '@/components/Card';
import Button from '@/components/Button';
import { localDateString } from '@/lib/date';
import {
  createCbEvent, createCbImprovement, deleteCbCase, deleteCbEvent, getCbCase, saveCbRetro, updateCbCase,
} from '@/lib/api';
import {
  formatDateTime, formatMinutes, KIND_COLOR, KIND_LABEL, metricChange, minutesByStep, noteProblem, NOTE_MAX, rawDeleteState,
  STATUS_COLOR, STATUS_LABEL, TARGET_LABEL, TARGET_TYPES,
  type CbCase, type CbEvent, type CbImprovement, type CbRetro, type CodeLists, type TargetType,
} from '@/lib/casebook/format';
import { CodeSelect, CodeText, ErrorLine, Field, inputStyle, selectStyle, Pill, useCodeLists } from '@/components/casebook/ui';
import Icon from '@/components/Icon';

type Detail = { case: CbCase; events: CbEvent[]; retro: CbRetro | null; improvements: CbImprovement[] };

const errText = (e: unknown) => (e instanceof Error ? e.message : '요청에 실패했습니다.');

export default function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { lists } = useCodeLists();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await getCbCase(id);
      setDetail(res.data);
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function patchCase(params: Partial<CbCase>) {
    try {
      await updateCbCase(id, params);
      await load();
    } catch (e) {
      setError(errText(e));
    }
  }

  async function removeCase() {
    if (!confirm('이 케이스를 삭제할까요? 이벤트와 회고도 함께 지워집니다. 개선 항목은 남습니다.')) return;
    try {
      await deleteCbCase(id);
      router.push('/casebook/cases');
    } catch (e) {
      setError(errText(e));
    }
  }

  const c = detail?.case;
  const crumbs = [{ label: '케이스', href: '/casebook/cases' }];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title={c ? `${c.started_month} 케이스` : '케이스'} breadcrumbs={crumbs}
        badge={c ? KIND_LABEL[c.kind] : undefined}
        actions={c && <Button variant="danger" size="sm" onClick={removeCase}>삭제</Button>} />
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 28px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <ErrorLine message={error} />
        {c && detail && (
          <>
            <CaseInfo c={c} lists={lists} onPatch={patchCase} />
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', gap: 16, alignItems: 'start' }}>
              <Timeline caseId={id} events={detail.events} lists={lists} onChange={load} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <StepMinutes events={detail.events} lists={lists} />
                <Retro caseId={id} retro={detail.retro} onSaved={load} />
              </div>
            </div>
            <Improvements caseId={id} items={detail.improvements} onChange={load} />
          </>
        )}
      </div>
    </div>
  );
}

function CaseInfo({ c, lists, onPatch }: { c: CbCase; lists: CodeLists; onPatch: (p: Partial<CbCase>) => void }) {
  const today = localDateString();
  const raw = rawDeleteState(c, today);
  return (
    <Card style={{ padding: '16px 20px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 14, alignItems: 'end' }}>
        <Info label="종류"><Pill text={KIND_LABEL[c.kind]} color={KIND_COLOR[c.kind]} /></Info>
        <Info label="패키지"><CodeText lists={lists} listKey="package" code={c.package_code} /></Info>
        <Field label="단계">
          <CodeSelect lists={lists} listKey="stage" value={c.stage} onChange={(v) => v && onPatch({ stage: v })} />
        </Field>
        <Info label="구간 · 그룹">
          <CodeText lists={lists} listKey="career_band" code={c.career_band} /> · <CodeText lists={lists} listKey="role_group" code={c.role_group} />
        </Info>
        <Info label="AI 사용">
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input type="checkbox" checked={c.ai_used} onChange={(e) => onPatch({ ai_used: e.target.checked })} /> {c.ai_used ? '사용' : '미사용'}
          </label>
        </Info>
        <Field label="구매 확정일">
          <input type="date" value={c.purchase_confirmed_at ?? ''} style={inputStyle}
            onChange={(e) => onPatch({ purchase_confirmed_at: e.target.value || null })} />
        </Field>
      </div>
      <div style={{ display: 'flex', gap: 18, alignItems: 'center', marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>로컬 원문</span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          삭제 기한
          <input type="date" value={c.raw_delete_due_at ?? ''} style={inputStyle}
            onChange={(e) => onPatch({ raw_delete_due_at: e.target.value || null })} />
        </label>
        {raw === 'overdue' && <Pill text="기한 지남" color="var(--danger)" />}
        {raw === 'soon' && <Pill text="기한 임박" color="var(--warning)" />}
        {c.deleted_at ? (
          <span style={{ fontSize: 12, color: 'var(--success)' }}>
            삭제 완료 {c.deleted_at.slice(0, 10)}{' '}
            <button onClick={() => onPatch({ deleted_at: null })} style={linkBtn}>되돌리기</button>
          </span>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => onPatch({ deleted_at: new Date().toISOString() })}>원문 삭제 완료 기록</Button>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <input type="checkbox" checked={c.local_ref_removed} onChange={(e) => onPatch({ local_ref_removed: e.target.checked })} />
          로컬 참조 제거함
        </label>
      </div>
    </Card>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--text)' }}>{children}</span>
    </div>
  );
}

function Timeline({ caseId, events, lists, onChange }: { caseId: string; events: CbEvent[]; lists: CodeLists; onChange: () => void }) {
  const [form, setForm] = useState({ step_code: '', minutes: '', result_code: '', tool_version: '', pattern_version: '', occurred_at: '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }));

  async function add() {
    setError(null);
    try {
      await createCbEvent(caseId, {
        step_code: form.step_code,
        minutes: form.minutes === '' ? null : Number(form.minutes),
        result_code: form.result_code || null,
        tool_version: form.tool_version || null,
        pattern_version: form.pattern_version || null,
        ...(form.occurred_at ? { occurred_at: new Date(form.occurred_at).toISOString() } : {}),
      });
      setForm(f => ({ ...f, minutes: '', result_code: '', occurred_at: '' }));
      onChange();
    } catch (e) {
      setError(errText(e));
    }
  }

  async function remove(eventId: string) {
    try {
      await deleteCbEvent(caseId, eventId);
      onChange();
    } catch (e) {
      setError(errText(e));
    }
  }

  return (
    <Card style={{ padding: '16px 20px' }}>
      <CardHeader><CardTitle>단계 타임라인</CardTitle></CardHeader>
      {events.length === 0 ? <EmptyState icon="clock" text="기록된 단계가 없습니다" /> : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {events.map((e, i) => (
            <li key={e.id} style={{ display: 'flex', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <span style={{ width: 22, color: 'var(--text)', fontSize: 12, paddingTop: 1 }}>{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: 'var(--text)' }}>
                  <CodeText lists={lists} listKey="step" code={e.step_code} />
                  {e.result_code && <span style={{ marginLeft: 8 }}><Pill text={lists.result.find(r => r.code === e.result_code)?.label ?? e.result_code} color="var(--info)" /></span>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                  {formatDateTime(e.occurred_at)} · {formatMinutes(e.minutes)}
                  {e.tool_version && ` · 도구 ${e.tool_version}`}{e.pattern_version && ` · 패턴 ${e.pattern_version}`}
                </div>
              </div>
              <button onClick={() => remove(e.id)} style={linkBtn} aria-label="이벤트 삭제">삭제</button>
            </li>
          ))}
        </ol>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, marginTop: 14, alignItems: 'end' }}>
        <Field label="스텝 *"><CodeSelect lists={lists} listKey="step" value={form.step_code} onChange={(v) => set('step_code', v)} /></Field>
        <Field label="분"><input type="number" min={0} max={10000} value={form.minutes} onChange={(e) => set('minutes', e.target.value)} style={inputStyle} /></Field>
        <Field label="결과"><CodeSelect lists={lists} listKey="result" value={form.result_code} allowEmpty onChange={(v) => set('result_code', v)} /></Field>
        <Field label="도구 버전"><input value={form.tool_version} onChange={(e) => set('tool_version', e.target.value)} style={inputStyle} placeholder="v1" /></Field>
        <Field label="패턴 버전"><input value={form.pattern_version} onChange={(e) => set('pattern_version', e.target.value)} style={inputStyle} placeholder="v1" /></Field>
        <Field label="시각 (비우면 지금)"><input type="datetime-local" value={form.occurred_at} onChange={(e) => set('occurred_at', e.target.value)} style={inputStyle} /></Field>
        <Button size="sm" variant="primary" disabled={!form.step_code} onClick={add}>추가</Button>
      </div>
      <ErrorLine message={error} />
    </Card>
  );
}

function StepMinutes({ events, lists }: { events: CbEvent[]; lists: CodeLists }) {
  const rows = minutesByStep(events, lists.step);
  const total = rows.reduce((s, r) => s + r.minutes, 0);
  const max = Math.max(1, ...rows.map(r => r.minutes));
  return (
    <Card style={{ padding: '16px 20px' }}>
      <CardHeader><CardTitle>단계별 시간</CardTitle><span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>합계 {formatMinutes(total)}</span></CardHeader>
      {rows.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</div> : rows.map(r => (
        <div key={r.code} style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 70px', gap: 8, alignItems: 'center', padding: '4px 0' }}>
          <span style={{ fontSize: 12 }}><CodeText lists={lists} listKey="step" code={r.code} /></span>
          <span style={{ height: 6, borderRadius: 4, background: 'var(--surface-raised)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${(r.minutes / max) * 100}%`, background: 'var(--action)' }} />
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'right' }}>{formatMinutes(r.minutes)}</span>
        </div>
      ))}
    </Card>
  );
}

const RETRO_FIELDS: { key: keyof CbRetro; label: string }[] = [
  { key: 'went_well', label: '잘된 점' },
  { key: 'blocked', label: '막힌 점' },
  { key: 'next_change', label: '다음에 바꿀 점' },
];

function Retro({ caseId, retro, onSaved }: { caseId: string; retro: CbRetro | null; onSaved: () => void }) {
  const [form, setForm] = useState<Record<keyof CbRetro, string>>({
    went_well: retro?.went_well ?? '', blocked: retro?.blocked ?? '', next_change: retro?.next_change ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const problems = RETRO_FIELDS.map(f => noteProblem(form[f.key])).filter(Boolean);

  async function save() {
    setError(null);
    try {
      await saveCbRetro(caseId, { went_well: form.went_well || null, blocked: form.blocked || null, next_change: form.next_change || null });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(errText(e));
    }
  }

  return (
    <Card style={{ padding: '16px 20px' }}>
      <CardHeader><CardTitle>회고 3줄</CardTitle><span style={{ fontSize: 12, color: 'var(--text-muted)' }}>방법에 대한 메모만 · {NOTE_MAX}자</span></CardHeader>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {RETRO_FIELDS.map(f => (
          <Field key={f.key} label={f.label}>
            <input value={form[f.key]} maxLength={NOTE_MAX} style={inputStyle}
              onChange={(e) => { setSaved(false); setForm(v => ({ ...v, [f.key]: e.target.value })); }} />
          </Field>
        ))}
      </div>
      <ErrorLine message={error ?? (problems[0] as string | undefined) ?? null} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
        <Button size="sm" variant="primary" disabled={problems.length > 0} onClick={save}>저장</Button>
        {saved && <span style={{ fontSize: 12, color: 'var(--success)' }}>저장됨</span>}
      </div>
    </Card>
  );
}

function Improvements({ caseId, items, onChange }: { caseId: string; items: CbImprovement[]; onChange: () => void }) {
  const [form, setForm] = useState({ target_type: 'pattern' as TargetType, method_note: '' });
  const [error, setError] = useState<string | null>(null);
  const problem = form.method_note ? noteProblem(form.method_note) : null;

  async function add() {
    setError(null);
    try {
      await createCbImprovement({ source_case_id: caseId, ...form });
      setForm(f => ({ ...f, method_note: '' }));
      onChange();
    } catch (e) {
      setError(errText(e));
    }
  }

  return (
    <Card style={{ padding: '16px 20px' }}>
      <CardHeader><CardTitle>연결된 개선 항목</CardTitle><Link href="/casebook/improvements" style={{ fontSize: 12, color: 'var(--text)' }}>개선 로그 <Icon name="arrow-right" /></Link></CardHeader>
      {items.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 0 10px' }}>이 케이스에서 나온 개선 항목이 없습니다.</div> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
          {items.map(i => (
            <div key={i.id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 }}>
              <Pill text={STATUS_LABEL[i.status]} color={STATUS_COLOR[i.status]} />
              <span style={{ color: 'var(--text-secondary)', width: 64 }}>{TARGET_LABEL[i.target_type]}</span>
              <span style={{ flex: 1, color: 'var(--text)' }}>{i.method_note}</span>
              <span style={{ color: 'var(--text-muted)' }}>{i.applied_version ?? ''}</span>
              <span style={{ color: 'var(--text-secondary)' }}>{metricChange(i.before_metric, i.after_metric)}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
        <Field label="대상">
          <select value={form.target_type} onChange={(e) => setForm(f => ({ ...f, target_type: e.target.value as TargetType }))} style={selectStyle}>
            {TARGET_TYPES.map(t => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
          </select>
        </Field>
        <Field label="방법 메모 *" width="100%">
          <input value={form.method_note} maxLength={NOTE_MAX} onChange={(e) => setForm(f => ({ ...f, method_note: e.target.value }))} style={inputStyle} />
        </Field>
        <Button size="sm" variant="primary" disabled={!form.method_note.trim() || Boolean(problem)} onClick={add}>제안 추가</Button>
      </div>
      <ErrorLine message={error ?? problem} />
    </Card>
  );
}

const linkBtn: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', padding: 0 };
