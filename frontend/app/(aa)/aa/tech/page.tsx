'use client';

// 기술 현황: 내 프로젝트들의 제품·버전과 지원 종료일을 한 표로 본다. 주소의 ?item=이 있으면 그 줄의 상세
import { Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Button from '@/components/Button';
import Card, { EmptyState, LoadError } from '@/components/Card';
import PageHeader from '@/components/PageHeader';
import { StatusText } from '@/components/StatusBadge';
import TechDetail from '@/components/aa/tech/TechDetail';
import { getTechOverview, getTypeRegistry } from '@/lib/aa/architecture-api';
import type { TechLifecycle, TechOverview, TechRow, TypeRegistry } from '@/lib/aa/architecture-types';
import { FILTERS, narrowRows, SUPPORT, supportOf, TECH_STATUS, today, type FilterKey } from '@/lib/aa/tech-format';
import { clickableRow } from '@/lib/clickable';

const th: CSSProperties = { textAlign: 'left', color: 'var(--text-muted)', fontWeight: 500, fontSize: 12, padding: '10px 14px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' };
const td: CSSProperties = { padding: '12px 14px', borderBottom: '1px solid var(--border)', fontSize: 13, verticalAlign: 'top' };
const muted: CSSProperties = { color: 'var(--text-muted)', fontSize: 12 };

export default function TechPage() {
  return <Suspense><Tech /></Suspense>;
}

function Tech() {
  const router = useRouter();
  const item = useSearchParams().get('item');
  const [data, setData] = useState<TechOverview | null>(null);
  const [registry, setRegistry] = useState<TypeRegistry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [day] = useState(() => today());

  const load = useCallback(async () => {
    try { setData(await getTechOverview()); setError(null); } catch (e) { setError(e instanceof Error ? e.message : '알 수 없는 오류'); }
  }, []);
  useEffect(() => {
    void load();   // eslint-disable-line react-hooks/set-state-in-effect
    getTypeRegistry().then(setRegistry).catch(() => {});
  }, [load]);

  const rows = useMemo(() => narrowRows(data?.rows ?? [], projectId, query).map((row) => ({ row, support: supportOf(row, day) })), [data, projectId, query, day]);
  const shown = rows.filter((r) => FILTERS[filter].test(r.support, r.row));
  const selected = item ? data?.rows.find((r) => r.id === item) : undefined;
  const back = () => router.push('/aa/tech');
  // 쓰는 곳도 없고 기록도 지운 줄은 더 보여 줄 것이 없다
  const changed = (row: TechRow, lifecycle: TechLifecycle | null) => {
    const gone = !lifecycle && !row.uses.length;
    setData((d) => d && { ...d, rows: d.rows.flatMap((r) => (r.id !== row.id ? [r] : gone ? [] : [{ ...r, lifecycle }])) });
    if (gone) back();
  };

  return (
    <>
      <PageHeader title={selected ? `${selected.product} ${selected.version}`.trim() : '기술 현황'} badge={data && !selected ? `${data.rows.length}개` : undefined}
        breadcrumbs={[{ label: 'AA Workbench', href: '/aa/projects' }, ...(selected ? [{ label: '기술 현황', href: '/aa/tech' }] : [])]} />
      <main style={{ padding: '20px 28px', maxWidth: 1280 }}>
        {error && <Card><LoadError what="기술 현황을" message={error} onRetry={() => void load()} /></Card>}
        {!data && !error && <Card><span style={{ ...muted, fontSize: 13 }}>불러오는 중…</span></Card>}
        {data && item && !selected && <Card><EmptyState icon="search" text="이 제품·버전은 지금 설계에 없습니다." /><div style={{ textAlign: 'center' }}><Button onClick={back}>목록으로</Button></div></Card>}
        {data && selected && <TechDetail key={selected.id} row={selected} projects={data.projects} registry={registry} day={day} onBack={back} onChanged={(l) => changed(selected, l)} onReload={load} />}
        {data && !item && (
          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 1fr)' }}>
            <p style={{ ...muted, margin: 0, fontSize: 13, lineHeight: 1.6 }}>각 프로젝트의 지금 Draft에 적힌 기술·엔진·런타임·OS와 자유 속성에서 읽습니다. 지원 종료일은 출처를 확인해 저장한 것만 믿고 표시합니다.</p>
            <div className="ui-wrap" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <input className="ui-input" style={{ width: 240, maxWidth: '100%' }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="제품·컴포넌트 검색" aria-label="제품·컴포넌트 검색" data-testid="aa-tech-search" />
              <select className="ui-input" style={{ width: 'auto', maxWidth: '100%' }} value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="프로젝트" data-testid="aa-tech-project">
                <option value="">모든 프로젝트</option>
                {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              {(Object.keys(FILTERS) as FilterKey[]).map((key) => (
                <button key={key} type="button" className={`ui-btn ui-btn-sm ${filter === key ? 'ui-btn-secondary' : 'ui-btn-ghost'}`} aria-pressed={filter === key} onClick={() => setFilter(key)} data-testid={`aa-tech-filter-${key}`}>
                  {FILTERS[key].label} {rows.filter((r) => FILTERS[key].test(r.support, r.row)).length}
                </button>
              ))}
            </div>
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {!shown.length
                ? <EmptyState icon="clock" text={data.rows.length ? '조건에 맞는 기술이 없습니다' : '아직 설계에 적힌 기술이 없습니다. Studio에서 컴포넌트의 기술이나 버전을 적으면 여기에 모입니다.'} />
                : <div className="ui-table-scroll">
                    <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="aa-tech-table">
                      <thead><tr>{['제품·버전', '지원 상태', '기본 지원 종료', '연장 지원 종료', '출처·확인한 날', '판단', '쓰는 곳'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                      <tbody>{shown.map(({ row, support }) => <Row key={row.id} row={row} support={support} projects={data.projects} onOpen={() => router.push(`/aa/tech?item=${encodeURIComponent(row.id)}`)} />)}</tbody>
                    </table>
                  </div>}
            </Card>
          </div>
        )}
      </main>
    </>
  );
}

function Row({ row, support, projects, onOpen }: { row: TechRow; support: keyof typeof SUPPORT; projects: TechOverview['projects']; onOpen: () => void }) {
  const l = row.lifecycle, trusted = l?.sourceUrl && l.checkedAt;
  const names = [...new Set(row.uses.map((u) => u.name))];
  const used = new Set(row.uses.map((u) => u.projectId));
  // 확인하지 않은 날짜는 흐리게, 그렇다고 글자로도 적는다
  const date = (v: string | null | undefined) => (v ? <span style={trusted ? undefined : muted}>{v}{trusted ? '' : ' (미확인)'}</span> : <span style={muted}>—</span>);
  return (
    <tr {...clickableRow(onOpen)} className="ui-row" data-testid="aa-tech-row">
      <td className="ui-cell-main" style={td}><b style={{ fontWeight: 600 }}>{row.product}</b> {row.version}</td>
      <td style={td}><StatusText {...SUPPORT[support]} /></td>
      <td style={{ ...td, whiteSpace: 'nowrap' }} data-label="기본 지원 종료">{date(l?.supportEnd)}</td>
      <td style={{ ...td, whiteSpace: 'nowrap' }} data-label="연장 지원 종료">{date(l?.extendedEnd)}</td>
      <td style={td} data-label="출처">
        {l?.sourceUrl ? <a className="ui-link" href={l.sourceUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{new URL(l.sourceUrl).hostname.replace(/^www\./, '')}</a> : <span style={muted}>—</span>}
        {l?.checkedAt && <div style={muted}>{l.checkedAt} 확인</div>}
      </td>
      <td style={td} data-label="판단">{row.version ? <StatusText {...TECH_STATUS[l?.status ?? 'check']} /> : <span style={muted}>—</span>}</td>
      <td className="ui-cell-wide" style={{ ...td, minWidth: 180 }}>
        {names.length ? <>{names.slice(0, 3).join(', ')}{names.length > 3 && ` 외 ${names.length - 3}개`}<div style={muted}>{projects.filter((p) => used.has(p.id)).map((p) => p.name).join(', ')}</div></> : <span style={muted}>지금 쓰는 곳 없음</span>}
      </td>
    </tr>
  );
}
