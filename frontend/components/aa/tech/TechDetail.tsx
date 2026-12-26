'use client';

// 제품·버전 하나: 지원 종료일 확인 기록, 바꿀 때 확인할 것, 쓰는 컴포넌트와 그 이웃.
// 날짜 후보는 endoflife.date에서 가져오지만 자동으로 저장하지 않는다. 사람이 출처를 보고 확인한 날을 적는다.
import Link from 'next/link';
import { useEffect, useState, type CSSProperties } from 'react';
import Button from '@/components/Button';
import Card from '@/components/Card';
import Icon from '@/components/Icon';
import { StatusText } from '@/components/StatusBadge';
import { AaApiError, deleteTechLifecycle, getTechReleases, saveTechLifecycle } from '@/lib/aa/architecture-api';
import type { TechLifecycle, TechLifecycleInput, TechOverview, TechRelease, TechReleases, TechRow, TechStatus, TypeRegistry } from '@/lib/aa/architecture-types';
import { matchReleases, neighborGroups, SUPPORT, supportOf, TECH_STATUS } from '@/lib/aa/tech-format';

const field: CSSProperties = { display: 'grid', gap: 6, fontSize: 13, alignContent: 'start', minWidth: 0 };
const hint: CSSProperties = { fontSize: 12, lineHeight: 1.6, color: 'var(--text-muted)' };
const heading: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600 };

const formOf = (row: TechRow): TechLifecycleInput => {
  const l = row.lifecycle;
  return {
    productKey: row.key, productName: row.product, version: row.version, supportEnd: l?.supportEnd ?? null, extendedEnd: l?.extendedEnd ?? null,
    sourceUrl: l?.sourceUrl ?? null, checkedAt: l?.checkedAt ?? null, status: l?.status ?? 'check', note: l?.note ?? '', evidence: l?.evidence ?? {}, updatedAt: l?.updatedAt ?? null,
  };
};

export default function TechDetail({ row, projects, registry, day, onBack, onChanged, onReload }: {
  row: TechRow; projects: TechOverview['projects']; registry: TypeRegistry | null; day: string;
  onBack: () => void; onChanged: (lifecycle: TechLifecycle | null) => void; onReload: () => Promise<void>;
}) {
  const [form, setForm] = useState(() => formOf(row));
  const [base, setBase] = useState(form);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; failed?: boolean; stale?: boolean } | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(base);
  const set = (patch: Partial<TechLifecycleInput>) => { setNotice(null); setForm((f) => ({ ...f, ...patch })); };
  const judged = Boolean(form.sourceUrl?.trim() && form.checkedAt);
  // 출처나 확인한 날을 지우면 판단도 '확인 필요'로 돌아간다
  const status: TechStatus = judged ? form.status : 'check';

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const accept = (lifecycle: TechLifecycle | null) => {
    const next = formOf({ ...row, lifecycle });
    setForm(next); setBase(next); onChanged(lifecycle);
  };
  async function run(work: () => Promise<void>) {
    setBusy(true); setNotice(null);
    try { await work(); } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : '저장하지 못했습니다.', failed: true, stale: e instanceof AaApiError && e.status === 409 });
    } finally { setBusy(false); }
  }
  const save = () => run(async () => { accept(await saveTechLifecycle({ ...form, status })); setNotice({ text: '저장했습니다.' }); });
  const remove = () => {
    if (!row.lifecycle || !confirm(`${row.product} ${row.version}의 확인 기록을 지울까요? 되돌릴 수 없습니다.`)) return;
    void run(async () => { await deleteTechLifecycle(row.lifecycle!.id); accept(null); setNotice({ text: '확인 기록을 지웠습니다.' }); });
  };
  const pick = (r: TechRelease, from: TechReleases) => set({ supportEnd: r.supportEnd, extendedEnd: r.extendedEnd, sourceUrl: from.policyUrl ?? from.pageUrl, checkedAt: null });

  return (
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="aa-tech-detail">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <Button variant="ghost" onClick={() => { if (!dirty || confirm('적은 내용을 저장하지 않고 나갈까요?')) onBack(); }}><Icon name="arrow-left" /> 목록</Button>
        <span data-testid="aa-tech-support"><StatusText {...SUPPORT[supportOf(row, day)]} /></span>
      </div>
      <div className="ui-grid" style={{ '--cols': 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' } as CSSProperties}>
        {row.version ? (
          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}>
            <Card style={{ display: 'grid', gap: 16, minWidth: 0 }}>
              <h2 style={heading}>지원 종료일</h2>
              {row.sources.length > 0 && <Candidates row={row} onPick={pick} />}
              <div className="ui-grid" style={{ '--cols': 'repeat(2, minmax(0, 1fr))', gap: 12 } as CSSProperties}>
                <label style={field}>기본 지원 종료일
                  <input type="date" className="ui-input" value={form.supportEnd ?? ''} onChange={(e) => set({ supportEnd: e.target.value || null })} data-testid="aa-tech-support-end" />
                  <span style={hint}>오픈소스는 무료 지원, 상용 제품은 기본 계약 지원이 끝나는 날. 정해지지 않았으면 비워 둡니다</span>
                </label>
                <label style={field}>연장 지원 종료일
                  <input type="date" className="ui-input" value={form.extendedEnd ?? ''} onChange={(e) => set({ extendedEnd: e.target.value || null })} data-testid="aa-tech-extended-end" />
                  <span style={hint}>따로 비용을 내거나 계약해야 받는 지원. 없으면 비워 둡니다</span>
                </label>
              </div>
              <label style={field}>출처 주소
                <input type="url" className="ui-input" maxLength={500} placeholder="https://" value={form.sourceUrl ?? ''} onChange={(e) => set({ sourceUrl: e.target.value || null })} data-testid="aa-tech-source" />
              </label>
              <div className="ui-grid" style={{ '--cols': 'repeat(2, minmax(0, 1fr))', gap: 12 } as CSSProperties}>
                <div style={field}>
                  <label htmlFor="aa-tech-checked">확인한 날</label>
                  <span style={{ display: 'flex', gap: 6 }}>
                    <input id="aa-tech-checked" type="date" className="ui-input" style={{ flex: 1, minWidth: 0 }} max={day} value={form.checkedAt ?? ''} onChange={(e) => set({ checkedAt: e.target.value || null })} data-testid="aa-tech-checked" />
                    <Button onClick={() => set({ checkedAt: day })} data-testid="aa-tech-checked-today">오늘</Button>
                  </span>
                  <span style={hint}>출처를 직접 열어 날짜를 본 날</span>
                </div>
                <label style={field}>판단
                  <select className="ui-input" value={status} disabled={!judged} onChange={(e) => set({ status: e.target.value as TechStatus })} data-testid="aa-tech-status">
                    {(Object.keys(TECH_STATUS) as TechStatus[]).map((s) => <option key={s} value={s}>{TECH_STATUS[s].label}</option>)}
                  </select>
                  {!judged && <span style={hint}>출처와 확인한 날을 적어야 고를 수 있습니다</span>}
                </label>
              </div>
              <label style={field}>메모
                <textarea className="ui-input" rows={3} maxLength={2000} style={{ height: 'auto', padding: '8px 10px', resize: 'vertical', lineHeight: 1.6 }} value={form.note} onChange={(e) => set({ note: e.target.value })} data-testid="aa-tech-note" />
              </label>
            </Card>

            <Card style={{ display: 'grid', gap: 12, minWidth: 0 }}>
              <h2 style={heading}>버전을 바꿀 때 확인할 것</h2>
              <p style={{ ...hint, margin: 0 }}>호환 여부를 판정한 결과가 아니라 확인할 항목입니다. 실제로 되는지는 소스와 솔루션 계약을 봐야 합니다. 확인했으면 근거를 적어 두세요.</p>
              {row.checks.map((c) => (
                <label key={c.id} style={field} data-testid="aa-tech-check">
                  <span style={{ lineHeight: 1.6 }}>{c.text}</span>
                  <input className="ui-input" maxLength={300} placeholder="근거 (비어 있으면 확인 전)" value={form.evidence[c.id] ?? ''}
                    onChange={(e) => set({ evidence: Object.fromEntries(Object.entries({ ...form.evidence, [c.id]: e.target.value }).filter(([, text]) => text)) })} />
                </label>
              ))}
            </Card>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
              {notice && <span role={notice.failed ? 'alert' : 'status'} data-testid="aa-tech-notice" style={{ flex: 1, minWidth: 200, fontSize: 13, color: notice.failed ? 'var(--danger)' : 'var(--success)' }}>
                {notice.text} {notice.stale && <button type="button" className="ui-link" onClick={() => { onBack(); void onReload(); }}>새로 불러오기</button>}
              </span>}
              {row.lifecycle && <Button variant="ghost" disabled={busy} onClick={remove} data-testid="aa-tech-delete">기록 삭제</Button>}
              <Button variant="primary" disabled={busy || !dirty} onClick={() => void save()} data-testid="aa-tech-save">{busy ? '저장 중…' : '저장'}</Button>
            </div>
          </div>
        ) : (
          <Card><p style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>설계에 버전이 적혀 있지 않아 지원 종료일을 남길 수 없습니다. 오른쪽 컴포넌트를 열어 버전까지 적으면(예: {row.product} 3.2) 버전마다 한 줄로 나뉩니다. 버전이 없는 클라우드 서비스라면 그대로 두면 됩니다.</p></Card>
        )}
        <Uses row={row} projects={projects} registry={registry} />
      </div>
    </div>
  );
}

function Candidates({ row, onPick }: { row: TechRow; onPick: (release: TechRelease, from: TechReleases) => void }) {
  const [source, setSource] = useState(row.sources[0]);
  const [found, setFound] = useState<TechReleases | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | string>('idle');
  const matches = found ? matchReleases(found.releases, row.version) : [];
  const list = matches.length ? matches : found?.releases ?? [];
  async function ask() {
    setState('loading'); setFound(null);
    try { setFound(await getTechReleases(source)); setState('idle'); } catch (e) { setState(e instanceof Error ? e.message : '가져오지 못했습니다.'); }
  }
  return (
    <div style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid var(--border)', borderRadius: 8, minWidth: 0 }} data-testid="aa-tech-candidates">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {row.sources.length > 1 && (
          <select className="ui-input" aria-label="배포판" style={{ width: 'auto', maxWidth: '100%' }} value={source} onChange={(e) => { setSource(e.target.value); setFound(null); setState('idle'); }}>
            {row.sources.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <Button size="sm" disabled={state === 'loading'} onClick={() => void ask()} data-testid="aa-tech-ask">{state === 'loading' ? '가져오는 중…' : '날짜 후보 가져오기'}</Button>
        <span style={hint}>endoflife.date에 제품 이름(<code>{source}</code>)만 보냅니다</span>
      </div>
      {row.sources.length > 1 && <span style={hint}>배포판마다 지원 종료일이 다릅니다. 실제로 설치한 배포판을 고르세요.</span>}
      {state !== 'idle' && state !== 'loading' && <span role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{state}</span>}
      {found && <>
        {!matches.length && <span style={hint}>{row.version}과 맞는 버전을 찾지 못해 전체를 보여 줍니다.</span>}
        {matches.length > 1 && <span style={hint}>{row.version}에 맞는 버전이 여러 개입니다. 실제 버전을 확인해 고르세요.</span>}
        <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gap: 2 }}>
          {list.map((r) => (
            <div key={r.name} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', fontSize: 13, padding: '4px 0' }} data-testid="aa-tech-release">
              <b style={{ fontWeight: 600, minWidth: 48 }}>{r.label}</b>
              <span>{found.supportLabel ?? '기본 지원'} {r.supportEnd ?? (r.ended ? '끝남 (날짜 없음)' : '미정')}</span>
              {(r.extendedEnd || found.extendedLabel) && <span style={{ color: 'var(--text-secondary)' }}>{found.extendedLabel ?? '연장 지원'} {r.extendedEnd ?? '없음'}</span>}
              <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" style={{ marginLeft: 'auto' }} onClick={() => onPick(r, found)}>이 날짜 넣기</button>
            </div>
          ))}
        </div>
        <span style={hint}>커뮤니티가 모은 값이라 공식 문서와 다를 수 있습니다. <a href={found.policyUrl ?? found.pageUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--info)' }}>{found.policyUrl ? '공식 정책' : 'endoflife.date'}</a>을 열어 확인한 뒤 확인한 날을 적어 주세요.</span>
      </>}
    </div>
  );
}

function Uses({ row, projects, registry }: { row: TechRow; projects: TechOverview['projects']; registry: TypeRegistry | null }) {
  const groups = projects.map((p) => ({ ...p, uses: row.uses.filter((u) => u.projectId === p.id) })).filter((p) => p.uses.length);
  return (
    <Card style={{ display: 'grid', gap: 14, minWidth: 0 }}>
      <div data-testid="aa-tech-uses" style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <h2 style={heading}>쓰는 컴포넌트 {row.uses.length}</h2>
        {!groups.length && <span style={{ ...hint, fontSize: 13 }}>지금 이 버전을 쓰는 설계가 없습니다. 필요 없는 기록이면 지워도 됩니다.</span>}
        {groups.length > 0 && <p style={{ ...hint, margin: 0 }}>버전을 바꾸면 함께 봐야 할 이웃입니다. 설계에 그린 관계만 보여 줍니다.</p>}
        {groups.map((p) => (
          <section key={p.id} style={{ display: 'grid', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{p.name}</h3>
            {p.uses.map((u) => (
              <div key={u.componentId} style={{ display: 'grid', gap: 2, fontSize: 13, lineHeight: 1.6, overflowWrap: 'anywhere' }} data-testid="aa-tech-use">
                <span><Link className="ui-link" href={`/aa/projects/${p.id}/architecture?focus=${encodeURIComponent(u.componentId)}`} style={{ color: 'var(--text)', fontWeight: 600 }}>{u.name}</Link> <span style={hint}>{registry?.types[u.type]?.label ?? u.type} · {u.text}</span></span>
                {neighborGroups(u.neighbors).map((g) => <span key={g.how} style={hint}>{g.label}: {g.names.join(', ')}</span>)}
              </div>
            ))}
          </section>
        ))}
      </div>
    </Card>
  );
}
