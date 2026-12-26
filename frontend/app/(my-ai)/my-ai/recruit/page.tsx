'use client';

import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { getRecruit, getRecruitStatus, markRecruitJob, startRecruitCollect } from '@/lib/api';
import {
  FILTERS, FilterKey, IndexedJob, MARK_LABEL, Mark, RecruitData, RecruitJob, SortKey, careerLabel, daysLeft, deadlineLabel, indexJobs, isClosed,
  isNew, isSoon, isStale, kstToday, lastSuccess, markInitial, matches, passes, searchTerms, sortJobs, splitMatches,
} from '@/lib/my-ai/recruit';
import { usePhoneDetail } from '@/hooks/usePhoneDetail';
import { Company, companyFacts, findCompany, mapUrl } from '@/lib/my-ai/company';
import companyData from '@/lib/my-ai/companies.json';

const COMPANIES = companyData.companies as Company[];
const POLL_MS = 4000;
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'score', label: '점수 높은 순' }, { key: 'due', label: '마감 빠른 순' }, { key: 'new', label: '새 공고 순' },
];
const MARK_BUTTONS: { mark: Mark; icon: string }[] = [{ mark: 'interest', icon: 'star' }, { mark: 'applied', icon: 'check' }, { mark: 'hidden', icon: 'ban' }];
const formatTime = (v: string | null) => (v ? new Date(v).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '없음');
const formatDate = (v: string) => new Date(v).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
const openOriginal = (job: RecruitJob) => { window.open(job.url, '_blank', 'noopener,noreferrer'); };

/** 새로고침하거나 공고를 보고 돌아와도 찾던 상태가 남게 주소에 적어 둔다 */
function readUrl() {
  const p = new URLSearchParams(window.location.search);
  const keys = FILTERS.map((f) => f.key as string);
  const f = p.get('f');
  return {
    query: p.get('q') ?? '', company: p.get('co') ?? '', sort: SORTS.find((s) => s.key === p.get('sort'))?.key ?? ('score' as SortKey),
    filters: f === null ? null : new Set(f.split('.').filter((k) => keys.includes(k)) as FilterKey[]),
  };
}

export default function RecruitPage() {
  const [data, setData] = useState<RecruitData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [company, setCompany] = useState('');
  const [sort, setSort] = useState<SortKey>('score');
  const [filters, setFilters] = useState<Set<FilterKey>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ job: RecruitJob; mark: Mark | null } | null>(null);
  const [showSources, setShowSources] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const phone = usePhoneDetail();

  const load = useCallback(async () => {
    try {
      const { data: next } = await getRecruit();
      setData({ ...next, jobs: markInitial(next.jobs) });
      setError('');
      if (!ready.current) {
        const saved = readUrl();
        setQuery(saved.query); setCompany(saved.company); setSort(saved.sort);
        setFilters(saved.filters ?? new Set<FilterKey>(next.hasCriteria ? ['good', 'career'] : ['career']));
        ready.current = true;
      }
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // 수집하는 동안 끝났는지 확인하고, 끝나면 공고를 다시 불러온다
  const running = !!data?.running;
  useEffect(() => {
    if (!running) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const { data: status } = await getRecruitStatus();
        if (!alive) return;
        if (!status.running) { await load(); return; }
      } catch { /* 잠시 끊긴 것일 수 있어 다시 확인한다 */ }
      if (alive) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [running, load]);

  useEffect(() => {
    if (!ready.current) return;
    const p = new URLSearchParams();
    if (query) p.set('q', query);
    if (company) p.set('co', company);
    if (sort !== 'score') p.set('sort', sort);
    p.set('f', [...filters].join('.'));
    window.history.replaceState(null, '', `?${p}`);
  }, [query, company, sort, filters]);

  const today = kstToday();
  const jobs = useMemo(() => data?.jobs ?? [], [data]);
  const index = useMemo(() => indexJobs(jobs), [jobs]);
  const deferredQuery = useDeferredValue(query);
  const terms = useMemo(() => searchTerms(deferredQuery), [deferredQuery]);
  const found = useMemo(() => index.filter((i: IndexedJob) => matches(i, terms)).map((i) => i.job), [index, terms]);
  const visible = useMemo(() => sortJobs(found.filter((j) => passes(j, filters, company, today)), sort), [found, filters, company, today, sort]);
  const companies = useMemo(() => [...new Set(jobs.map((j) => j.company))].sort((a, b) => a.localeCompare(b, 'ko')), [jobs]);
  // 이 필터를 켜면 몇 건이 되는지 (지금 검색어와 회사 기준)
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, found.filter((j) => passes(j, new Set([f.key]), company, today)).length])), [found, company, today]);
  const outside = terms.length ? found.filter((j) => j.mark !== 'hidden' && !isClosed(j, today)).length - visible.length : 0;
  const selected = visible.find((j) => j.id === selectedId) ?? visible[0] ?? null;

  const setMark = useCallback(async (job: RecruitJob, mark: Mark | null) => {
    const before = job.mark;
    const put = (value: Mark | null) => setData((d) => d && { ...d, jobs: d.jobs.map((j) => (j.id === job.id ? { ...j, mark: value } : j)) });
    put(mark);
    setNotice('');
    setUndo(mark === 'hidden' ? { job, mark: before } : null);
    try { await markRecruitJob(job.id, mark); }
    catch (e) { put(before); setUndo(null); setNotice(`표시를 저장하지 못했습니다. ${(e as Error).message}`); }
  }, []);

  function toggleMark(job: RecruitJob, mark: Mark) {
    const leaving = visible.findIndex((j) => j.id === job.id);
    // 숨기면 목록에서 빠지므로 다음 공고를 고른다
    if (mark === 'hidden' && job.mark !== 'hidden') setSelectedId((visible[leaving + 1] ?? visible[leaving - 1])?.id ?? null);
    setMark(job, job.mark === mark ? null : mark);
  }

  function move(step: number) {
    if (!visible.length) return;
    const at = selected ? visible.indexOf(selected) : -1;
    const next = visible[Math.min(Math.max(at + step, 0), visible.length - 1)];
    setSelectedId(next.id);
    listRef.current?.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  // 단축키는 글자가 아니라 자판 위치로 비교한다 (한글 입력 상태에서도 동작)
  function onKey(e: KeyboardEvent) {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    const inSearch = target === searchRef.current;
    if (!inSearch && target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key === 'Enter') {
      if (selected && !target.closest('button, a, summary')) { e.preventDefault(); openOriginal(selected); }
      return;
    }
    if (inSearch) { if (e.key === 'Escape') { setQuery(''); searchRef.current?.blur(); } return; }
    if (e.code === 'Slash' && !e.shiftKey) { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
    else if (e.code === 'KeyS' && selected) toggleMark(selected, 'interest');
    else if (e.code === 'KeyH' && selected) toggleMark(selected, 'hidden');
  }
  const keyRef = useRef(onKey);
  useEffect(() => { keyRef.current = onKey; });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  async function collect() {
    setNotice('');
    try {
      await startRecruitCollect();
      setData((d) => d && { ...d, running: true });
    } catch (e) { setNotice((e as Error).message); }
  }

  function toggleFilter(key: FilterKey) {
    setFilters((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  if (!data) {
    return error
      ? <div style={s.center}><Icon name="alert" /> 채용 공고를 불러오지 못했습니다. <button type="button" className="ui-btn ui-btn-sm" onClick={load}>다시 시도</button></div>
      : <div style={s.center}>불러오는 중...</div>;
  }

  const failed = data.sources.filter((x) => x.error);
  const warned = data.sources.filter((x) => !x.error && x.warning);

  return (
    <div className="ui-pair-page" data-open={phone.open || undefined}>
      <div className="ui-head" style={s.header}>
        <div>
          <h1 style={s.title}>채용</h1>
          <div style={s.sub}>
            마지막 수집 {formatTime(lastSuccess(data.sources))}
            {data.sources.length > 0 && (
              <> · <button type="button" className="ui-link" aria-expanded={showSources} onClick={() => setShowSources(!showSources)}>
                {data.sources.length}곳 중 {data.sources.length - failed.length}곳 성공
              </button></>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/my-ai/recruit/settings" className="ui-btn"><Icon name="settings" /> 관심 조건</Link>
          {data.enabled && (
            <button type="button" className="ui-btn ui-btn-primary" onClick={collect} disabled={running} aria-busy={running}>
              <span className={running ? 'ui-spin' : undefined} style={{ display: 'inline-flex' }}><Icon name="refresh" /></span> {running ? '수집하는 중' : '지금 수집'}
            </button>
          )}
        </div>
      </div>

      <div aria-live="polite">
        {error && <Alert tone="danger">새 내용을 불러오지 못했습니다. {error}</Alert>}
        {notice && <Alert tone="warning">{notice}</Alert>}
        {isStale(data.sources) && <Alert tone="danger">하루 반 넘게 수집하지 못했습니다. 새 공고가 빠져 있을 수 있습니다.</Alert>}
        {failed.length > 0 && <Alert tone="danger">수집 실패: {failed.map((x) => `${x.name} (마지막 성공 ${formatTime(x.last_success_at)})`).join(', ')}</Alert>}
        {!data.hasCriteria && <Alert tone="warning">관심 조건이 없어 점수를 매기지 않습니다. <Link href="/my-ai/recruit/settings">관심 조건 정하기</Link></Alert>}
        {!data.enabled && <Alert tone="warning">이 계정은 자동 수집이 켜져 있지 않습니다.</Alert>}
      </div>

      {showSources && (
        <div style={{ ...s.panel, marginBottom: 12, padding: '4px 16px' }}>
          {data.sources.map((x) => (
            <div key={x.source_key} className="ui-wrap" style={s.sourceRow}>
              <a href={x.page_url} target="_blank" rel="noopener noreferrer" style={{ width: 130 }}>{x.name}</a>
              <span style={{ width: 60, color: x.error ? 'var(--danger)' : x.warning ? 'var(--warning)' : 'var(--success)' }}>{x.error ? '실패' : x.warning ? '주의' : '정상'}</span>
              <span style={{ width: 60, textAlign: 'right' }}>{x.item_count ?? '-'}건</span>
              <span className="ui-wide" style={{ flex: 1, minWidth: 0, color: 'var(--text-muted)' }}>{x.error || x.warning || `마지막 성공 ${formatTime(x.last_success_at)}`}</span>
            </div>
          ))}
          {warned.length > 0 && <div style={{ ...s.sub, padding: '8px 0' }}>주의는 일부 공고나 상세를 읽지 못했다는 뜻이며 나머지 결과는 유효합니다.</div>}
        </div>
      )}

      <div className="ui-wrap" style={s.searchRow}>
        <div className="ui-wide" style={{ position: 'relative', flex: 1 }}>
          <span style={s.searchIcon}><Icon name="search" /></span>
          <input
            ref={searchRef} className="ui-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off"
            aria-label="공고 검색" placeholder="회사, 직무, 기술, 지역 검색 (초성도 가능)" style={{ height: 44, paddingLeft: 38 }}
          />
        </div>
        <select className="ui-input" aria-label="회사" value={company} onChange={(e) => setCompany(e.target.value)} style={{ width: 180, height: 44 }}>
          <option value="">모든 회사</option>
          {companies.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="ui-input" aria-label="정렬" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} style={{ width: 140, height: 44 }}>
          {SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </div>

      <div role="group" aria-label="필터" style={s.filterRow}>
        {FILTERS.filter((f) => f.key !== 'good' || data.hasCriteria).map((f) => (
          <button key={f.key} type="button" aria-pressed={filters.has(f.key)} onClick={() => toggleFilter(f.key)} className={`ui-btn ui-btn-sm ${filters.has(f.key) ? 'ui-btn-primary' : ''}`}>
            {f.label} <span style={{ fontWeight: 400 }}>{counts[f.key]}</span>
          </button>
        ))}
      </div>

      <div style={s.countRow}>
        <span aria-live="polite">{visible.length}건</span>
        {outside > 0 && <button type="button" className="ui-link" onClick={() => { setFilters(new Set()); setCompany(''); }}>필터 밖에 {outside}건 더 있음 · 필터 풀기</button>}
        {undo && <span>숨겼습니다: {undo.job.title.slice(0, 30)} <button type="button" className="ui-link" onClick={() => { setSelectedId(undo.job.id); setMark(undo.job, undo.mark); }}>되돌리기</button></span>}
        <span className="ui-desktop-only" style={{ marginLeft: 'auto' }}>/ 검색 · ↑↓ 이동 · Enter 원문 · S 관심 · H 숨김</span>
      </div>

      <div className="ui-pair ui-cols-recruit" data-open={phone.open || undefined} style={s.columns}>
        <div ref={listRef} data-scroll style={{ ...s.panel, ...s.list }}>
          {visible.map((job) => (
            <button key={job.id} type="button" data-id={job.id} className="ui-row ui-job-row" aria-pressed={job === selected} onClick={() => { setSelectedId(job.id); phone.show(); }} onDoubleClick={() => openOriginal(job)}
              style={{ ...s.row, boxShadow: job === selected ? 'inset 3px 0 0 var(--text)' : 'none' }}>
              <span style={{ minWidth: 0 }}>
                <span className="ui-job-title" style={s.rowTitle}>{splitMatches(job.title, terms).map((p, i) => (p.hit ? <mark key={i} style={s.mark}>{p.text}</mark> : p.text))}</span>
                <span style={s.rowMeta}>
                  {splitMatches(job.company, terms).map((p, i) => (p.hit ? <mark key={i} style={s.mark}>{p.text}</mark> : p.text))}
                  {' · '}{careerLabel(job)}{job.location && ` · ${job.location}`}
                </span>
              </span>
              <span style={s.rowTags}>
                {isNew(job) && <span style={{ color: 'var(--info)' }}>새 공고</span>}
                {job.mark && <span style={{ color: 'var(--text)', fontWeight: 600 }}>{MARK_LABEL[job.mark]}</span>}
              </span>
              <span style={{ ...s.rowDue, ...(isSoon(job, today) ? { color: 'var(--danger)', fontWeight: 600 } : {}) }}>{deadlineLabel(job, today)}</span>
              <span style={s.rowScore}>{job.judgement?.score ?? '-'}</span>
            </button>
          ))}
          {visible.length === 0 && (
            <div style={s.empty}>{jobs.length === 0 ? '아직 수집한 공고가 없습니다.' : '조건에 맞는 공고가 없습니다. 검색어나 필터를 바꿔 보세요.'}</div>
          )}
        </div>
        <div data-scroll style={{ ...s.panel, ...s.detail }}>
          <button ref={phone.backRef} type="button" className="ui-btn ui-btn-ghost ui-phone-only" onClick={phone.close}><Icon name="arrow-left" /> 목록</button>
          {selected ? <Detail job={selected} today={today} onMark={(m) => { toggleMark(selected, m); if (m === 'hidden') phone.close(); }} /> : <div style={s.empty}>공고를 고르면 자세한 내용이 나옵니다.</div>}
        </div>
      </div>

      {data.links.length > 0 && (
        <details style={{ marginTop: 24 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>직접 확인할 곳 {data.links.length}</summary>
          <p style={s.sub}>자동으로 수집하지 않는 곳입니다. 이곳의 공고는 위 목록에 나오지 않습니다.</p>
          <div style={s.links}>
            {data.links.map((l) => (
              <a key={l.name + l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="ui-card-link" style={{ padding: '10px 14px' }}>
                {l.name} <Icon name="external" size={12} />
                {l.why && <span style={{ ...s.sub, display: 'block' }}>{l.why}</span>}
              </a>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function Alert({ tone, children }: { tone: 'danger' | 'warning'; children: React.ReactNode }) {
  return (
    <div style={{ ...s.alert, color: `var(--${tone})`, background: `color-mix(in srgb, var(--${tone}) 10%, transparent)` }}>
      <Icon name="alert" /> <span>{children}</span>
    </div>
  );
}

function Detail({ job, today, onMark }: { job: RecruitJob; today: string; onMark: (mark: Mark) => void }) {
  const j = job.judgement;
  const left = daysLeft(job.deadline, today);
  return (
    <div>
      <div style={s.sub}>{job.company}{job.category && ` · ${job.category}`}</div>
      <h2 style={s.detailTitle}>{job.title}</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0 16px' }}>
        <a href={job.url} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn-sm ui-btn-primary"><Icon name="external" /> 원문 보기</a>
        {MARK_BUTTONS.map((b) => (
          <button key={b.mark} type="button" aria-pressed={job.mark === b.mark} className={`ui-btn ui-btn-sm ${job.mark === b.mark ? 'ui-btn-primary' : ''}`} onClick={() => onMark(b.mark)}>
            <Icon name={b.icon} /> {MARK_LABEL[b.mark]}
          </button>
        ))}
      </div>
      <dl style={s.facts}>
        <dt style={s.dt}>경력</dt><dd style={s.dd}>{careerLabel(job)}</dd>
        <dt style={s.dt}>마감</dt><dd style={s.dd}>{job.deadline ? `${job.deadline} (${deadlineLabel(job, today)})` : job.closed_at ? '목록에서 사라짐' : '상시'}{left !== null && left > 180 && ' · 상시에 가까움'}</dd>
        <dt style={s.dt}>근무지</dt><dd style={s.dd}>{job.location || '표시 없음'}</dd>
        <dt style={s.dt}>처음 본 날</dt><dd style={s.dd}>{formatDate(job.first_seen_at)}</dd>
      </dl>
      {j && (
        <>
          <div style={s.verdict}>
            <span><strong>{j.verdict}</strong> · {j.reason}</span>
            {j.score !== null && <strong style={{ fontSize: 20, whiteSpace: 'nowrap' }}>{j.score}점</strong>}
          </div>
          {j.items.map((i) => (
            <div key={i.name} style={s.item}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ width: 60 }}>{i.name}</span>
                <span style={s.track}><span style={{ ...s.bar, width: `${i.max ? (i.got / i.max) * 100 : 0}%` }} /></span>
                <span style={{ width: 44, textAlign: 'right' }}>{i.got}/{i.max}</span>
              </div>
              <div style={s.itemNote}>{i.note}{i.quote && <q style={{ color: 'var(--text-muted)', marginLeft: 6 }}>{i.quote}</q>}</div>
            </div>
          ))}
          {j.concerns.length > 0 && <Notes title="걸리는 점" lines={j.concerns} />}
          {j.unknown.length > 0 && <div style={{ ...s.sub, marginTop: 12 }}>공고에서 확인하지 못함: {j.unknown.join(', ')}</div>}
          {j.score !== null && j.known < 100 && <div style={s.sub}>100점 중 {j.known}점만큼 확인된 항목으로 환산한 점수입니다.</div>}
        </>
      )}
      <CompanyInfo name={job.company} />
      {job.changes.length > 0 && <Notes title="바뀐 내용" lines={[...job.changes].reverse().map((c) => `${formatDate(c.at)} ${c.what}`)} />}
    </div>
  );
}

function CompanyInfo({ name }: { name: string }) {
  const company = findCompany(COMPANIES, name);
  if (!company) return <div style={{ ...s.sub, ...s.company }}>회사 정보를 아직 정리하지 않은 회사입니다.</div>;
  return (
    <section aria-label="회사 정보" style={s.company}>
      <h3 style={s.companyTitle}>회사 정보</h3>
      <dl style={s.facts}>
        {companyFacts(company).map((f) => (
          <Fragment key={f.label}>
            <dt style={s.dt}>{f.label}</dt>
            <dd style={{ ...s.dd, ...(f.source ? {} : { color: 'var(--text-muted)' }) }}>
              {f.value}
              {f.when && <span style={{ ...s.sub, marginLeft: 6 }}>{f.when}</span>}
              {f.label === '본사' && f.source && <SourceLink href={mapUrl(f.value)} text="지도" label={`${name} 본사 지도`} />}
              {f.source && <SourceLink href={f.source} text="출처" label={`${f.label} 출처`} />}
            </dd>
          </Fragment>
        ))}
        <dt style={s.dt}>복지</dt>
        <dd style={s.dd}>
          {company.benefits.length > 0
            ? <ul style={{ margin: 0, paddingLeft: 16 }}>{company.benefits.map((b) => <li key={b}>{b}</li>)}</ul>
            : <span style={{ color: 'var(--text-muted)' }}>확인하지 못함</span>}
          {company.benefitsSource && <SourceLink href={company.benefitsSource} text="복지 출처" label={`${name} 복지 출처`} />}
        </dd>
      </dl>
      {company.note && <p style={{ ...s.sub, marginTop: 8 }}>{company.note}</p>}
      <p style={{ ...s.sub, marginTop: 8 }}>{companyData.checkedAt} 확인. 복지는 직군과 고용 형태에 따라 다를 수 있습니다.</p>
    </section>
  );
}

function SourceLink({ href, text, label }: { href: string; text: string; label: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} style={{ fontSize: 12, marginLeft: 8, whiteSpace: 'nowrap' }}>{text}</a>;
}

function Notes({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div style={{ marginTop: 12, fontSize: 13 }}>
      <strong>{title}</strong>
      <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
    </div>
  );
}

const PANE_HEIGHT = 'max(420px, calc(100vh - 330px))';
const s: Record<string, React.CSSProperties> = {
  center: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 200, color: 'var(--text-muted)' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 16 },
  title: { margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 600 },
  sub: { fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)', margin: 0 },
  alert: { display: 'flex', gap: 8, alignItems: 'center', padding: '8px 12px', borderRadius: 8, fontSize: 13, marginBottom: 8 },
  panel: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 },
  sourceRow: { display: 'flex', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 13 },
  searchRow: { display: 'flex', gap: 8, marginBottom: 10 },
  searchIcon: { position: 'absolute', left: 12, top: 11, color: 'var(--text-muted)', pointerEvents: 'none' },
  filterRow: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  countRow: { display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12, color: 'var(--text-muted)', marginBottom: 6, alignItems: 'center' },
  columns: { gap: 12, alignItems: 'start' },
  list: { height: PANE_HEIGHT, overflowY: 'auto' },
  detail: { maxHeight: PANE_HEIGHT, overflowY: 'auto', padding: 20, boxSizing: 'border-box' },
  row: { width: '100%', padding: '10px 14px', border: 0, borderBottom: '1px solid var(--border)', color: 'var(--text)', textAlign: 'left', contentVisibility: 'auto', containIntrinsicSize: 'auto 62px' },
  rowTitle: { display: 'block', fontSize: 14, lineHeight: '20px', fontWeight: 500 },
  rowMeta: { display: 'block', fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  rowTags: { display: 'flex', gap: 8, fontSize: 12, whiteSpace: 'nowrap' },
  rowDue: { fontSize: 12, color: 'var(--text-secondary)', textAlign: 'right', whiteSpace: 'nowrap' },
  rowScore: { fontSize: 14, fontWeight: 600, textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  mark: { background: 'color-mix(in srgb, var(--warning) 25%, transparent)', color: 'inherit' },
  empty: { padding: '40px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 },
  detailTitle: { margin: '4px 0 0', fontSize: 16, lineHeight: '24px', fontWeight: 600, overflowWrap: 'anywhere' },
  facts: { display: 'grid', gridTemplateColumns: '72px minmax(0, 1fr)', rowGap: 6, margin: 0, fontSize: 13 },
  dt: { color: 'var(--text-muted)' },
  dd: { margin: 0 },
  company: { borderTop: '1px solid var(--border)', marginTop: 16, paddingTop: 12 },
  companyTitle: { margin: '0 0 8px', fontSize: 13, lineHeight: '20px', fontWeight: 600 },
  verdict: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 13, borderTop: '1px solid var(--border)', marginTop: 16, paddingTop: 12 },
  item: { fontSize: 13, marginTop: 10 },
  itemNote: { fontSize: 12, lineHeight: '18px', color: 'var(--text-secondary)', marginLeft: 68, overflowWrap: 'anywhere' },
  track: { flex: 1, height: 6, borderRadius: 3, background: 'var(--surface-raised)', overflow: 'hidden' },
  bar: { display: 'block', height: '100%', background: 'var(--text-secondary)' },
  links: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8, marginTop: 8 },
};
