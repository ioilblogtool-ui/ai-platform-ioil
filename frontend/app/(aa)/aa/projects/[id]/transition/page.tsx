'use client';

// AS-IS/TO-BE 비교: 두 배치안을 Logical 컴포넌트 기준으로 짝지어 무엇이 달라지는지 보인다. 저장된 Draft를 읽기만 한다.
// 주소: ?from=<viewId>&to=<viewId>. 계산은 lib/aa/transition.ts.
import { Fragment, use, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Card, { EmptyState, LoadError } from '@/components/Card';
import Icon from '@/components/Icon';
import PageHeader from '@/components/PageHeader';
import { RUN_LAYERS } from '@/components/aa/studio/LayerStrip';
import { AaApiError, getAaProject, getDraft, getTypeRegistry } from '@/lib/aa/architecture-api';
import type { DraftResponse, TypeRegistry } from '@/lib/aa/architecture-types';
import { comparablePlans } from '@/lib/aa/compare-plans';
import { exportFilename } from '@/lib/aa/diagram-export';
import { download } from '@/lib/aa/download';
import { defaultTransition, FIELDS, statusLabel, transition, transitionPlans, transitionSheets, TRANSITION_STATUS, type Loose, type TransitionRow, type TransitionSide, type TransitionStatus } from '@/lib/aa/transition';
import { buildXlsx } from '@/lib/aa/xlsx';

const muted: CSSProperties = { color: 'var(--text-muted)', fontSize: 13 };
const cell: CSSProperties = { padding: '10px 12px', borderBottom: '1px solid var(--border)', verticalAlign: 'top', textAlign: 'left', fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' };
const head: CSSProperties = { ...cell, fontWeight: 600, whiteSpace: 'nowrap' };
const TONE: Record<TransitionStatus, string> = { moved: 'var(--warning)', changed: 'var(--warning)', added: 'var(--success)', removed: 'var(--danger)', none: 'var(--text-muted)', same: 'var(--text-muted)' };
const errorText = (e: unknown) => (e instanceof AaApiError && e.status === 404 ? '프로젝트를 찾을 수 없습니다.' : e instanceof Error ? e.message : '알 수 없는 오류');

export default function TransitionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <TransitionView key={id} id={id} />;
}

function TransitionView({ id }: { id: string }) {
  const router = useRouter();
  const base = `/aa/projects/${id}`;
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<DraftResponse | null>(null);
  const [registry, setRegistry] = useState<TypeRegistry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [only, setOnly] = useState<TransitionStatus | null>(null);
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const [d, types] = await Promise.all([getDraft(id), getTypeRegistry()]);
      const plans = transitionPlans(d.model, RUN_LAYERS), known = new Set(plans.map((p) => p.key));
      const query = new URLSearchParams(window.location.search), from = query.get('from') ?? '', to = query.get('to') ?? '';
      setPair(known.has(from) && known.has(to) && from !== to ? [from, to] : defaultTransition(plans, query.get('view')));
      setDraft(d); setRegistry(types); setError(null);
    } catch (e) { setError(errorText(e)); }
  }, [id]);
  useEffect(() => {
    getAaProject(id).then((p) => setName(p.name)).catch(() => {});
    void load();   // eslint-disable-line react-hooks/set-state-in-effect
  }, [id, load]);

  const model = draft?.model ?? null;
  const plans = useMemo(() => (model ? transitionPlans(model, RUN_LAYERS) : []), [model]);
  const result = useMemo(() => (model && pair ? transition(model, pair[0], pair[1], { registry, layers: RUN_LAYERS }) : null), [model, pair, registry]);
  // 결정 기록의 비교표는 Deployment와 AWS 배치안만 받는다
  const canDecide = useMemo(() => {
    const known = new Set(model ? comparablePlans(model, RUN_LAYERS).map((p) => p.viewId) : []);
    return Boolean(pair?.every((key) => known.has(key)));
  }, [model, pair]);

  const choose = (from: string, to: string) => {
    setPair([from, to]); setOnly(null); setNotice(null);
    window.history.replaceState(null, '', `${base}/transition?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  };
  // 다른 쪽과 같은 것을 고르면 서로 바꾼다
  const pick = (side: 0 | 1, key: string) => {
    if (!pair) return;
    const other = pair[1 - side] === key ? pair[side] : pair[1 - side];
    if (side === 0) choose(key, other); else choose(other, key);
  };
  const exportExcel = () => {
    if (!result) return;
    try {
      const filename = exportFilename([name, 'AS-IS TO-BE'], 'xlsx');
      download(new Blob([buildXlsx(transitionSheets(result))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
      setNotice({ text: `${filename} 파일을 내려받았습니다.`, failed: false });
    } catch { setNotice({ text: '파일을 만들지 못했습니다. 다시 시도해 주세요.', failed: true }); }
  };

  const select = (side: 0 | 1, label: string) => (
    <label style={{ display: 'grid', gap: 4, fontSize: 13, minWidth: 0, flex: '1 1 240px', maxWidth: 380 }}>{label}
      <select className="ui-input" value={pair?.[side] ?? ''} onChange={(e) => pick(side, e.target.value)} data-testid={`aa-transition-${side ? 'to' : 'from'}`}>
        {plans.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
      </select>
    </label>
  );
  const shown = result?.rows.filter((r) => !only || r.status === only) ?? [];

  return (
    <>
      <PageHeader title="AS-IS / TO-BE" badge={name || undefined}
        breadcrumbs={[{ label: 'AA Workbench', href: '/aa/projects' }, { label: name || '프로젝트', href: base }]}
        actions={<div className="ui-page-actions">
          <Button onClick={() => router.push(`${base}/architecture`)}>Studio</Button>
          {result && canDecide && <Button onClick={() => router.push(`${base}/decisions?compare=${pair!.join(',')}`)} data-testid="aa-transition-decide">결정으로 남기기</Button>}
          <Button variant="primary" disabled={!result} onClick={exportExcel} data-testid="aa-transition-excel">Excel</Button>
        </div>}
      />
      <main style={{ padding: '20px 28px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16, maxWidth: 1440 }}>
        {error && <Card><LoadError what="설계를" message={error} onRetry={() => void load()} /></Card>}
        {notice && <div role={notice.failed ? 'alert' : 'status'} style={{ fontSize: 13, color: notice.failed ? 'var(--danger)' : 'var(--success)' }}>{notice.text}</div>}
        {!draft && !error && <Card><span style={muted}>불러오는 중…</span></Card>}
        {draft && !result && <Card><EmptyState icon="layers" text="비교하려면 배치안이 두 개 있어야 합니다. Studio에서 지금 구성과 목표 구성을 각각 배치안으로 만드세요." /></Card>}
        {result && pair && <>
          <Card>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 12 }}>
              {select(0, 'AS-IS (지금)')}
              <Button onClick={() => choose(pair[1], pair[0])} title="AS-IS와 TO-BE를 서로 바꾸기" data-testid="aa-transition-swap">서로 바꾸기</Button>
              {select(1, 'TO-BE (목표)')}
            </div>
            <p style={{ ...muted, margin: '12px 0 0', lineHeight: '20px' }}>Logical 컴포넌트를 기준으로 짝지었습니다. 저장된 설계에 적힌 값만 견주며, 한쪽에만 적힌 값은 바뀐 것으로 세지 않습니다.</p>
          </Card>

          <Card>
            <div role="group" aria-label="구분으로 거르기" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }} data-testid="aa-transition-counts">
              <button type="button" className={`ui-btn ui-btn-sm${only ? '' : ' ui-btn-primary'}`} aria-pressed={!only} onClick={() => setOnly(null)}>전체 {result.rows.length}</button>
              {TRANSITION_STATUS.filter((s) => result.counts[s.key]).map((s) => (
                <button key={s.key} type="button" title={s.hint} className={`ui-btn ui-btn-sm${only === s.key ? ' ui-btn-primary' : ''}`} aria-pressed={only === s.key} onClick={() => setOnly(only === s.key ? null : s.key)}>{s.label} {result.counts[s.key]}</button>
              ))}
            </div>
            {only && <p style={{ ...muted, margin: '0 0 12px' }}>{TRANSITION_STATUS.find((s) => s.key === only)!.hint}</p>}
            {!result.rows.length ? <span style={muted}>Logical에 컴포넌트가 없어 짝지을 수 없습니다.</span> : (
              <div style={{ overflowX: 'auto' }}>
                <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }} data-testid="aa-transition-table">
                  <thead><tr><th scope="col" style={{ ...head, width: '19%' }}>컴포넌트</th><th scope="col" style={{ ...head, width: '15%' }}>구분</th><th scope="col" style={head}>AS-IS</th><th scope="col" style={head}>TO-BE</th></tr></thead>
                  <tbody>{shown.map((r) => (
                    <tr key={r.id} data-testid="aa-transition-row" data-status={r.status}>
                      <th scope="row" className="ui-cell-main" style={{ ...cell, fontWeight: 600 }}>{r.name}<div style={{ fontWeight: 400, fontSize: 12, color: 'var(--text-muted)' }}>{r.type}</div></th>
                      <td style={cell}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, background: TONE[r.status] }} />{statusLabel(r.status)}</span>
                        {r.status === 'same' && r.unknown.length > 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>한쪽만 적은 값이 있습니다</div>}
                      </td>
                      <td className="ui-cell-wide" style={cell} data-label="AS-IS"><Side row={r} side={r.from} base={base} /></td>
                      <td className="ui-cell-wide" style={cell} data-label="TO-BE"><Side row={r} side={r.to} base={base} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h2 style={{ margin: '0 0 8px', fontSize: 15 }}>전체 비교</h2>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', minWidth: 600, borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead><tr><th scope="col" style={{ ...head, width: '19%' }}>항목</th><th scope="col" style={{ ...head, whiteSpace: 'normal' }}>{result.from.label}</th><th scope="col" style={{ ...head, whiteSpace: 'normal' }}>{result.to.label}</th></tr></thead>
                <tbody>{result.facts.map((f) => (
                  <tr key={f.label}><th scope="row" style={{ ...cell, fontWeight: 400, color: 'var(--text-secondary)' }}>{f.label}</th>{f.values.map((v, i) => <td key={i} style={{ ...cell, color: f.same || !v ? 'var(--text-muted)' : 'var(--text)' }}>{v || '–'}</td>)}</tr>
                ))}</tbody>
              </table>
            </div>
          </Card>

          {(result.loose.from.length > 0 || result.loose.to.length > 0) && <Card>
            <h2 style={{ margin: '0 0 4px', fontSize: 15 }}>Logical과 이어지지 않은 구성</h2>
            <p style={{ ...muted, margin: '0 0 12px' }}>짝지을 기준이 없어 위 표에 넣지 않았습니다. 짝을 지으려면 Studio에서 구현 대상을 연결하세요.</p>
            <div className="ui-split" data-testid="aa-transition-loose">
              <LooseList title="AS-IS" items={result.loose.from} /><LooseList title="TO-BE" items={result.loose.to} />
            </div>
          </Card>}
        </>}
      </main>
    </>
  );
}

function Side({ row, side, base }: { row: TransitionRow; side: TransitionSide | null; base: string }) {
  if (!side) return <div style={{ color: 'var(--text-muted)' }}>배치하지 않음</div>;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '68px minmax(0, 1fr)', columnGap: 8 }}>
        {FIELDS.map((f) => {
          // 양쪽 모두 비어 있으면 줄을 만들지 않는다
          if (!row.from?.[f.key] && !row.to?.[f.key]) return null;
          const changed = row.changed.includes(f.key);
          return <Fragment key={f.key}>
            <dt style={{ fontSize: 12, color: 'var(--text-muted)' }}>{f.label}</dt>
            <dd style={{ margin: 0, whiteSpace: 'pre-line', fontWeight: changed ? 600 : 400, color: side[f.key] ? changed ? 'var(--text)' : 'var(--text-secondary)' : 'var(--text-muted)' }}>{side[f.key] || '적지 않음'}</dd>
          </Fragment>;
        })}
      </dl>
      <Link className="ui-link" style={{ fontSize: 12, justifySelf: 'start' }} href={`${base}/architecture?focus=${encodeURIComponent(side.componentId)}`}>구성도에서 보기 <Icon name="chevron-right" size={12} /></Link>
    </div>
  );
}

function LooseList({ title, items }: { title: string; items: Loose[] }) {
  return (
    <section>
      <h3 style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600 }}>{title} {items.length}개</h3>
      {items.length ? <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 4, fontSize: 13 }}>
        {items.map((x, i) => <li key={i} style={{ overflowWrap: 'anywhere' }}>{x.name} <span style={{ color: 'var(--text-muted)' }}>{x.type}</span></li>)}
      </ul> : <span style={muted}>없음</span>}
    </section>
  );
}
