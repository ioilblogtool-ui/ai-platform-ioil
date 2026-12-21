'use client';

// ④ 확인 화면 → ⑤ 등록 (09 §4). 기본은 모두 선택, 원문에서 근거를 못 찾은 항목만 해제.
// 고친 내용은 이 탭에만 두고(review-storage), 등록할 때 한 번에 보낸다.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Card, { CardTitle } from '@/components/Card';
import Icon from '@/components/Icon';
import MiniCanvas from '@/components/aa/MiniCanvas';
import PageHeader from '@/components/PageHeader';
import { AaApiError, getIntake, getIntakeFile, registerIntake } from '@/lib/aa/architecture-api';
import { buildModel, buildRegistration, excerpt, initialReview, lineWith, newRequirement, reviewProblem, type Review, type ReviewNote, type ReviewRequirement, type ReviewTab } from '@/lib/aa/intake-model';
import type { Evidence, IntakeDetail, IntakeResult } from '@/lib/aa/intake-types';
import { miniCanvasLayout } from '@/lib/aa/overview';
import { clearReview, loadReview, saveReview } from './review-storage';

const CATEGORIES = { availability: '가용성', performance: '성능', scalability: '확장성', security: '보안', operability: '운영성', cost: '비용', other: '기타' };
const PRIORITIES = { must: '필수', should: '권장', could: '선택' };
const AREAS = { design: '설계에 영향', delivery: '사업 수행' };
const FILTERS = { all: '전체', check: '확인 필요', unnumbered: '번호 없음', same: '같은 내용', delivery: '사업 수행', off: '뺀 항목' };
type Filter = keyof typeof FILTERS;

const muted: CSSProperties = { color: 'var(--text-secondary)', fontSize: 13, lineHeight: '20px' };
const field: CSSProperties = { display: 'grid', gap: 6, fontSize: 13, color: 'var(--text-secondary)' };
const area: CSSProperties = { width: '100%', height: 'auto', padding: '8px 10px', resize: 'vertical', lineHeight: '20px' };
const split: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(380px, 440px)', gap: 16, alignItems: 'start' };
const side: CSSProperties = { position: 'sticky', top: 16, display: 'grid', gap: 14, maxHeight: 'calc(100vh - 32px)', overflow: 'auto', boxSizing: 'border-box' };

export default function IntakeReview({ detail, result, title, breadcrumbs, discardButton, busy, error, onRetryDiagram }: {
  detail: IntakeDetail;
  result: IntakeResult;
  title: string;
  breadcrumbs: { label: string; href?: string }[];
  discardButton: ReactNode;
  busy: boolean;
  error: string;
  onRetryDiagram: () => void;
}) {
  const router = useRouter();
  const { id } = detail;
  const [review, setReview] = useState<Review>(() => loadReview(id) ?? initialReview(result, detail.readmeMd));
  const [tab, setTab] = useState<ReviewTab>('requirements');
  const [selected, setSelected] = useState<string | null>(review.requirements[0]?.key ?? null);
  const [source, setSource] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ message: string; lines?: string[] } | null>(null);

  useEffect(() => { saveReview(id, review); }, [id, review]);
  useEffect(() => {
    let active = true;
    getIntake(id, { include: 'source' }).then((d) => active && setSource(d.sourceText ?? '')).catch(() => {});
    return () => { active = false; };
  }, [id]);

  const patch = (next: Partial<Review>) => setReview((r) => ({ ...r, ...next }));
  const setRequirement = (key: string, next: Partial<ReviewRequirement>) =>
    setReview((r) => ({ ...r, requirements: r.requirements.map((x) => (x.key === key ? { ...x, ...next } : x)) }));
  const setNote = (key: string, next: Partial<ReviewNote>) =>
    setReview((r) => ({ ...r, notes: r.notes.map((x) => (x.key === key ? { ...x, ...next } : x)) }));

  const model = useMemo(() => buildModel(result, { requirements: review.requirements, excluded: review.excluded, withDiagram: review.withDiagram }),
    [result, review.requirements, review.excluded, review.withDiagram]);
  const count = {
    requirements: review.requirements.filter((r) => r.on).length,
    notes: review.notes.filter((n) => n.on).length,
    components: model ? Object.keys(model.components).length : 0,
  };

  async function register() {
    if (saving || busy) return;
    const found = reviewProblem(review);
    if (found) {
      setProblem({ message: found.message });
      if (found.tab) setTab(found.tab);
      if (found.tab === 'requirements' && found.key) setSelected(found.key);
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      const { projectId } = await registerIntake(id, buildRegistration(result, review));
      clearReview(id);
      router.push(`/aa/projects/${projectId}/architecture`);
    } catch (e) {
      const details = e instanceof AaApiError ? e.details : null;
      const lines = Array.isArray(details) ? details.map((d) => (d as { message?: string }).message).filter((m): m is string => Boolean(m)).slice(0, 5) : [];
      setProblem({ message: e instanceof Error ? e.message : '등록하지 못했습니다.', lines });
      setSaving(false);
    }
  }

  function addRequirement(preset?: Partial<ReviewRequirement>) {
    const item = newRequirement(review.requirements, preset);
    patch({ requirements: [...review.requirements, item] });
    setTab('requirements');
    setSelected(item.key);
  }

  const tabs: [ReviewTab, string, number | null][] = [
    ['requirements', '요구사항', count.requirements], ['diagram', '구성도', count.components], ['notes', '질문·결정', count.notes], ['overview', '개요', null],
  ];

  return (
    <>
      <PageHeader title={title} badge={detail.source.name ?? undefined} breadcrumbs={breadcrumbs} actions={<>
        {discardButton}
        <Button variant="primary" disabled={saving || busy} onClick={() => void register()} data-testid="aa-intake-register">
          {saving ? '등록하는 중…' : `프로젝트로 등록 (${count.requirements + count.notes + count.components}개)`}
        </Button>
      </>} />
      <main style={{ padding: '16px 28px 28px', display: 'grid', gap: 16 }}>
        {(problem || error) && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>
          {problem?.message ?? error}
          {Boolean(problem?.lines?.length) && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{problem!.lines!.map((l, i) => <li key={i}>{l}</li>)}</ul>}
        </div>}
        <label style={{ ...field, maxWidth: 560 }}>프로젝트 이름
          <input className="ui-input" value={review.name} maxLength={120} disabled={saving} onChange={(e) => patch({ name: e.target.value })} style={{ width: '100%' }} />
        </label>
        <Checks result={result} source={source} requirements={review.requirements} onAdd={addRequirement} />

        <nav aria-label="분석 결과" style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
          {tabs.map(([key, label, n]) => (
            <button key={key} type="button" className="ui-tab" aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>
              {label}{n !== null && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{n}</span>}
              {key === 'diagram' && result.composeError && <Icon name="alert" size={14} color="var(--warning)" />}
            </button>
          ))}
        </nav>

        <fieldset disabled={saving} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          {tab === 'requirements' && <Requirements result={result} review={review} source={source} selected={selected} hasFile={detail.source.hasFile} intakeId={id}
            onSelect={setSelected} onChange={setRequirement} onAll={(keys, on) => patch({ requirements: review.requirements.map((r) => (keys.has(r.key) ? { ...r, on } : r)) })}
            onAdd={() => addRequirement()} onRemove={(key) => { patch({ requirements: review.requirements.filter((r) => r.key !== key) }); setSelected(null); }} />}
          {tab === 'diagram' && <Diagram result={result} review={review} model={model} busy={busy} onRetry={onRetryDiagram} onChange={patch} />}
          {tab === 'notes' && <Notes result={result} notes={review.notes} onChange={setNote} />}
          {tab === 'overview' && <Card style={{ maxWidth: 820 }}>
            <label style={field}>프로젝트 개요 (Markdown)
              <textarea className="ui-input" value={review.readmeMd} onChange={(e) => patch({ readmeMd: e.target.value })} style={{ ...area, minHeight: 420, fontFamily: 'var(--font-mono)' }} />
            </label>
          </Card>}
        </fieldset>
      </main>
    </>
  );
}

/** 원문 번호를 다 찾았는지, 통째로 빠진 번호 묶음이 있는지 */
function Checks({ result, source, requirements, onAdd }: { result: IntakeResult; source: string; requirements: ReviewRequirement[]; onAdd: (preset: Partial<ReviewRequirement>) => void }) {
  const { sourceIds, missingIds, otherIds, noEvidence } = result.checks;
  const added = new Set(requirements.filter((r) => r.key.startsWith('N')).map((r) => r.title.split(' ')[0]));
  const missing = missingIds.filter((x) => !added.has(x));
  const ok = !missing.length && !otherIds.length && !noEvidence.length;
  return (
    <div data-testid="aa-intake-checks" style={{ display: 'grid', gap: 8, fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>
      <span>
        <Icon name={ok ? 'check' : 'info'} size={14} color={ok ? 'var(--success)' : undefined} />{' '}
        {sourceIds > 0 ? `원문 번호 ${sourceIds}개 중 ${sourceIds - missingIds.length}개 찾음` : '원문에 요구사항 번호가 없습니다'}
        {noEvidence.length > 0 && ` · 원문에서 근거 문장을 못 찾아 빼 둔 항목 ${noEvidence.length}개`}
      </span>
      {missing.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, color: 'var(--warning)' }}>
        <span><Icon name="alert" size={14} /> 결과에 없는 번호:</span>
        {missing.map((x) => <Button key={x} size="sm" aria-label={`${x} 직접 더하기`} onClick={() => onAdd({ title: x, description: lineWith(source, x) })}><Icon name="plus" size={14} /> {x}</Button>)}
      </div>}
      {otherIds.length > 0 && <span style={{ color: 'var(--warning)' }}><Icon name="alert" size={14} /> 요구사항이 아닌 것으로 보고 넘어간 번호가 있습니다: {otherIds.map((g) => `${g.examples.join(', ')}${g.count > g.examples.length ? ` 등 ${g.count}개` : ''}`).join(' / ')}</span>}
    </div>
  );
}

function Requirements({ result, review, source, selected, hasFile, intakeId, onSelect, onChange, onAll, onAdd, onRemove }: {
  result: IntakeResult; review: Review; source: string; selected: string | null; hasFile: boolean; intakeId: string;
  onSelect: (key: string) => void;
  onChange: (key: string, next: Partial<ReviewRequirement>) => void;
  onAll: (keys: Set<string>, on: boolean) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const found = useMemo(() => new Map(result.extract.requirements.map((r) => [r.key, r])), [result]);
  const match: Record<Filter, (r: ReviewRequirement) => boolean> = {
    all: () => true,
    check: (r) => found.has(r.key) && !found.get(r.key)!.evidence,
    unnumbered: (r) => !found.get(r.key)?.externalId,
    same: (r) => Boolean(found.get(r.key)?.sameAs.length),
    delivery: (r) => r.area === 'delivery',
    off: (r) => !r.on,
  };
  const shown = review.requirements.filter(match[filter]);
  const allOn = shown.length > 0 && shown.every((r) => r.on);
  const current = review.requirements.find((r) => r.key === selected);

  return (
    <div style={split}>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
          <input type="checkbox" aria-label="보이는 항목 모두 선택" checked={allOn} disabled={!shown.length} onChange={() => onAll(new Set(shown.map((r) => r.key)), !allOn)} />
          <select className="ui-input" aria-label="요구사항 거르기" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} style={{ width: 170 }}>
            {(Object.keys(FILTERS) as Filter[]).map((key) => <option key={key} value={key}>{FILTERS[key]} ({review.requirements.filter(match[key]).length})</option>)}
          </select>
          <span style={{ flex: 1 }} />
          <Button size="sm" onClick={() => { setFilter('all'); onAdd(); }}><Icon name="plus" size={14} /> 직접 더하기</Button>
        </div>
        {!shown.length && <div style={{ ...muted, padding: 20 }}>해당하는 요구사항이 없습니다.</div>}
        {shown.map((r) => {
          const origin = found.get(r.key);
          const same = origin?.sameAs.map((k) => found.get(k)?.externalId || review.requirements.find((x) => x.key === k)?.title).filter(Boolean);
          return (
            <div key={r.key} data-testid="aa-intake-requirement" style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '0 0 0 14px', borderBottom: '1px solid var(--border)', background: r.key === selected ? 'var(--surface-raised)' : undefined }}>
              <input type="checkbox" checked={r.on} aria-label={`${r.title || '새 요구사항'} 등록`} onChange={(e) => onChange(r.key, { on: e.target.checked })} style={{ marginTop: 14 }} />
              <button type="button" onClick={() => onSelect(r.key)} aria-pressed={r.key === selected} style={{
                flex: 1, minWidth: 0, textAlign: 'left', padding: '10px 14px 10px 0', border: 0, background: 'none', color: r.on ? 'var(--text)' : 'var(--text-muted)', font: 'inherit', cursor: 'pointer',
              }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 14, lineHeight: '22px' }}>
                  <span style={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title || '제목 없음'}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{origin?.externalId || (origin ? '번호 없음' : '직접 더함')}</span>
                </div>
                <div style={{ fontSize: 12, lineHeight: '18px', color: 'var(--text-secondary)' }}>
                  {[r.kind.toUpperCase(), r.category && CATEGORIES[r.category], PRIORITIES[r.priority], r.area === 'delivery' && AREAS.delivery, r.target && `목표 ${r.target}`].filter(Boolean).join(' · ')}
                </div>
                {origin && !origin.evidence && <div style={{ fontSize: 12, color: 'var(--warning)' }}><Icon name="alert" size={12} /> 확인 필요: 원문에서 근거 문장을 찾지 못함</div>}
                {Boolean(same?.length) && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}><Icon name="copy" size={12} /> 같은 내용: {same!.join(', ')}</div>}
              </button>
            </div>
          );
        })}
      </Card>

      <Card style={side}>
        {!current ? <span style={muted}>왼쪽에서 요구사항을 고르면 원문 근거를 보고 고칠 수 있습니다.</span> : <>
          <Source key={current.key} evidence={found.get(current.key)?.evidence ?? null} quote={found.get(current.key)?.quote ?? ''} section={found.get(current.key)?.section ?? ''}
            source={source} manual={!found.has(current.key)} hasFile={hasFile} intakeId={intakeId} />
          <label style={field}>제목<input className="ui-input" value={current.title} maxLength={120} onChange={(e) => onChange(current.key, { title: e.target.value })} style={{ width: '100%' }} /></label>
          <label style={field}>설명<textarea className="ui-input" value={current.description} maxLength={5000} rows={4} onChange={(e) => onChange(current.key, { description: e.target.value })} style={area} /></label>
          <label style={field}>목표 수치<input className="ui-input" value={current.target} maxLength={500} onChange={(e) => onChange(current.key, { target: e.target.value })} style={{ width: '100%' }} /></label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Pick label="유형" value={current.kind} options={{ fr: 'FR · 기능', nfr: 'NFR · 비기능' }} onChange={(kind) => onChange(current.key, { kind })} />
            <Pick label="분류" value={current.category} options={{ '': '미지정', ...CATEGORIES }} onChange={(category) => onChange(current.key, { category })} />
            <Pick label="우선순위" value={current.priority} options={PRIORITIES} onChange={(priority) => onChange(current.key, { priority })} />
            <Pick label="구분" value={current.area} options={AREAS} onChange={(value) => onChange(current.key, { area: value })} />
          </div>
          {!found.has(current.key) && <div><Button size="sm" variant="danger" onClick={() => onRemove(current.key)}>이 항목 지우기</Button></div>}
        </>}
      </Card>
    </div>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <label style={field}>{label}
      <select className="ui-input" value={value} onChange={(e) => onChange(e.target.value as T)} style={{ width: '100%' }}>
        {(Object.entries(options) as [T, string][]).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}

function Source({ evidence, quote, section, source, manual, hasFile, intakeId }: {
  evidence: Evidence; quote: string; section: string; source: string; manual: boolean; hasFile: boolean; intakeId: string;
}) {
  const [error, setError] = useState('');
  if (manual) return <span style={muted}>직접 더한 항목이라 원문 근거가 없습니다.</span>;
  const part = source ? excerpt(source, evidence) : null;
  const open = () => getIntakeFile(intakeId).then((url) => { setError(''); window.location.assign(url); }).catch(() => setError('원본을 열지 못했습니다.'));
  return (
    <section aria-label="원문 근거" style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <CardTitle>원문 근거</CardTitle>
        <span style={{ ...muted, fontSize: 12, flex: 1 }}>{[evidence?.page && `${evidence.page}쪽`, section].filter(Boolean).join(' · ')}</span>
        {hasFile && <Button size="sm" variant="ghost" onClick={() => void open()}><Icon name="download" size={14} /> 원본</Button>}
      </div>
      {error && <span role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</span>}
      {!evidence && <span style={{ fontSize: 13, color: 'var(--warning)' }}><Icon name="alert" size={14} /> 이 문장을 원문에서 찾지 못했습니다. 원문을 확인한 뒤 등록해 주세요.</span>}
      <div data-testid="aa-intake-evidence" tabIndex={0} aria-label="원문 앞뒤 내용" style={{
        maxHeight: 200, overflow: 'auto', padding: 12, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)',
        fontSize: 13, lineHeight: '20px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--text-secondary)',
      }}>
        {part ? <>{part.before}<mark ref={showMark} style={{ background: 'color-mix(in srgb, var(--warning) 25%, transparent)', color: 'var(--text)' }}>{part.hit}</mark>{part.after}</> : quote || '문장 없음'}
      </div>
    </section>
  );
}
/** 강조한 문장이 상자 가운데에 오게 한다 (바깥 화면은 움직이지 않는다) */
function showMark(el: HTMLElement | null) {
  const box = el?.parentElement;
  if (el && box) box.scrollTop = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 60;
}

function Diagram({ result, review, model, busy, onRetry, onChange }: {
  result: IntakeResult; review: Review; model: ReturnType<typeof buildModel>; busy: boolean; onRetry: () => void; onChange: (next: Partial<Review>) => void;
}) {
  if (!result.compose) {
    return <Card style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
      <span role="alert" style={{ fontSize: 14 }}><Icon name="alert" color="var(--warning)" /> 구성도 초안을 만들지 못했습니다. {result.composeError?.message}</span>
      <span style={muted}>구성도 없이 등록하면 Studio가 빈 화면으로 시작합니다. 다시 시도하면 구성도만 새로 만들고, 고친 요구사항은 그대로 둡니다.</span>
      <Button disabled={busy} onClick={onRetry}><Icon name="refresh" size={14} /> 구성도만 다시 만들기</Button>
    </Card>;
  }
  const layout = miniCanvasLayout(model);
  const off = new Set(review.excluded);
  const removed = new Map(result.checks.removedTechnology?.map((x) => [x.key, x.technology]));
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card style={{ display: 'grid', gap: 12 }}>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" checked={review.withDiagram} onChange={(e) => onChange({ withDiagram: e.target.checked })} /> 구성도 초안도 등록 (등록한 뒤 Studio에서 고칠 수 있습니다)
        </label>
        {layout ? <MiniCanvas layout={layout} height={460} label="구성도 초안 미리보기" testId="aa-intake-canvas" /> : <span style={muted}>구성도 없이 등록합니다. Studio가 빈 화면으로 시작합니다.</span>}
      </Card>
      {review.withDiagram && <Card style={{ padding: 0, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{['등록', '구성요소', '기술', '출처', '연결된 요구사항'].map((h) => <th key={h} scope="col" style={{ textAlign: 'left', padding: '10px 14px', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>{h}</th>)}</tr></thead>
          <tbody>{result.compose.components.map((c) => {
            const cell: CSSProperties = { padding: '10px 14px', borderBottom: '1px solid var(--border)', color: off.has(c.key) ? 'var(--text-muted)' : undefined };
            const linked = c.requirementKeys.map((k) => review.requirements.find((r) => r.key === k && r.on)?.title).filter(Boolean);
            return <tr key={c.key}>
              <td style={{ ...cell, width: 48 }}><input type="checkbox" checked={!off.has(c.key)} aria-label={`${c.name} 등록`}
                onChange={(e) => onChange({ excluded: e.target.checked ? review.excluded.filter((k) => k !== c.key) : [...review.excluded, c.key] })} /></td>
              <td style={cell}><b style={{ fontWeight: 600 }}>{c.name}</b> <span style={{ color: 'var(--text-muted)' }}>{c.type}</span></td>
              <td style={cell}>{c.technology || (removed.has(c.key) ? <span style={{ color: 'var(--warning)' }}>원문에 없어 뺌: {removed.get(c.key)}</span> : '정하지 않음')}</td>
              <td style={{ ...cell, whiteSpace: 'nowrap' }}>{c.basis === 'stated' ? '원문에 있음' : <span style={{ color: 'var(--warning)' }}>AI 제안 (원문에 없음)</span>}</td>
              <td style={{ ...cell, color: 'var(--text-secondary)' }}>{linked.join(', ') || '없음'}</td>
            </tr>;
          })}</tbody>
        </table>
      </Card>}
    </div>
  );
}

const QUESTION_KIND = { conflict: '서로 다른 값', undecided: '정해지지 않음', missing: '빠진 정보' };
function Notes({ result, notes, onChange }: { result: IntakeResult; notes: ReviewNote[]; onChange: (key: string, next: Partial<ReviewNote>) => void }) {
  const kinds = new Map(result.extract.questions.map((q) => [q.key, q.kind]));
  if (!notes.length) return <span style={muted}>자료에서 찾은 질문과 결정이 없습니다.</span>;
  return (
    <div style={{ display: 'grid', gap: 12, maxWidth: 900 }}>
      {notes.map((n) => (
        <Card key={n.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: 16 }}>
          <input type="checkbox" checked={n.on} aria-label={`${n.title} 등록`} onChange={(e) => onChange(n.key, { on: e.target.checked })} style={{ marginTop: 3 }} />
          <div style={{ flex: 1, display: 'grid', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{n.kind === 'question' ? `질문 · ${QUESTION_KIND[kinds.get(n.key) ?? 'missing']}` : '결정 · 자료에 확정으로 적힌 것'}</span>
            <input className="ui-input" aria-label="제목" value={n.title} maxLength={120} onChange={(e) => onChange(n.key, { title: e.target.value })} style={{ width: '100%' }} />
            <textarea className="ui-input" aria-label="내용" value={n.body} rows={Math.min(8, n.body.split('\n').length + 2)} onChange={(e) => onChange(n.key, { body: e.target.value })} style={area} />
          </div>
        </Card>
      ))}
    </div>
  );
}
