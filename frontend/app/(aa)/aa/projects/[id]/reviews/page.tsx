'use client';

// SCR-09 Reviews (Sprint 5 Step 4 · P2-10). 외부 AI 수동 리뷰 목록 + 선택한 리뷰의 답변·검토 자료.
// Sprint 12 (Q2·Q3): 답변을 빈 줄 기준 블록으로 나눠, 블록 하나를 골라 Finding을 만든다. 플래그 NEXT_PUBLIC_AA_FINDINGS=false면 숨김.
import { use, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Card, { EmptyState } from '@/components/Card';
import MarkdownPreview from '@/components/MarkdownPreview';
import PageHeader from '@/components/PageHeader';
import AskAiModal from '@/components/aa/AskAiModal';
import FindingModal from '@/components/aa/FindingModal';
import PasteAnswerModal from '@/components/aa/PasteAnswerModal';
import { AaApiError, getAaProject, getReview, listReviews } from '@/lib/aa/architecture-api';
import type { Finding, ReviewAnswer, ReviewDetail, ReviewListItem } from '@/lib/aa/architecture-types';
import { splitAnswerBlocks } from '@/lib/aa/answer-blocks';
import { SEVERITY_COLOR, SEVERITY_LABEL, findingsEnabled } from '@/lib/aa/finding-format';
import { TEMPLATE_LABEL } from '@/lib/aa/bundle-store';
import { requirementsRecordNote, staleNote, targetLabel } from '@/lib/aa/review-basis';

const PAGE = 50;
const FINDINGS = findingsEnabled();
const muted: CSSProperties = { color: 'var(--text-muted)', fontSize: 13 };
const fmt = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function errorText(error: unknown) {
  if (error instanceof AaApiError && error.status === 404) return '프로젝트나 리뷰를 찾을 수 없습니다.';
  return error instanceof Error ? error.message : '불러오지 못했습니다.';
}

export default function ReviewsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Reviews key={id} id={id} />;
}

function Reviews({ id }: { id: string }) {
  const router = useRouter();
  const base = `/aa/projects/${id}`;
  const [name, setName] = useState('');
  const [items, setItems] = useState<ReviewListItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [modal, setModal] = useState<null | 'askai' | 'paste' | 'add'>(null);
  const [findingFor, setFindingFor] = useState<{ answerId: string; excerpt: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadList = useCallback(async (selectAfter?: string) => {
    try {
      const res = await listReviews(id, { limit: PAGE });
      setItems(res.data ?? []);
      setTotal(res.total ?? 0);
      setListError(null);
      setSelectedId((cur) => selectAfter ?? cur ?? res.data?.[0]?.id ?? null);
    } catch (error) {
      setListError(errorText(error));
    }
  }, [id]);

  const loadDetail = useCallback(async (reviewId: string) => {
    setDetailError(null);
    try {
      const d = await getReview(id, reviewId);
      setDetail(d);
    } catch (error) {
      setDetail(null);
      setDetailError(errorText(error));
    }
  }, [id]);

  useEffect(() => {
    getAaProject(id).then((p) => setName(p.name)).catch(() => {});
    void loadList();
  }, [id, loadList]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    if (detail?.id !== selectedId) setDetail(null);
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function saved(result: { reviewId: string; existing: boolean }, kind: 'new' | 'add') {
    setModal(null);
    setNotice(result.existing ? '이미 저장된 요청입니다 (중복 저장하지 않음).' : kind === 'new' ? '리뷰를 저장했습니다.' : '답변을 추가했습니다.');
    await loadList(result.reviewId);
    if (result.reviewId === selectedId) void loadDetail(result.reviewId);
  }

  async function findingCreated(code: string) {
    setFindingFor(null);
    setNotice(`${code}을(를) 만들었습니다.`);
    if (selectedId) await Promise.all([loadDetail(selectedId), loadList()]);
  }

  return (
    <>
      <PageHeader title="리뷰" badge={name || undefined}
        breadcrumbs={[{ label: 'AA Workbench', href: '/aa/projects' }, { label: name || '프로젝트', href: base }]}
        actions={<div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={() => router.push(`${base}/architecture`)}>Studio</Button>
          <Button onClick={() => setModal('askai')} data-testid="aa-reviews-askai">검토 자료 복사</Button>
          <Button variant="primary" onClick={() => setModal('paste')} data-testid="aa-reviews-paste">답변 붙여넣기</Button>
        </div>}
      />
      <main style={{ padding: '20px 28px', display: 'grid', gridTemplateColumns: '360px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
            <b style={{ fontSize: 14 }}>외부 AI 리뷰</b>
            <span style={{ ...muted, marginLeft: 8 }} data-testid="aa-reviews-total">{items ? `${total}건` : ''}</span>
          </div>
          {notice && <div role="status" data-testid="aa-reviews-notice" style={{ color: 'var(--warning)', fontSize: 13, marginBottom: 10 }}>{notice}</div>}
          {listError && <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--danger)', fontSize: 13 }}>{listError}<Button size="sm" onClick={() => void loadList()}>다시 시도</Button></div>}
          {!items && !listError && <span style={muted}>불러오는 중…</span>}
          {items && items.length === 0 && (
            <EmptyState icon="layers" text="아직 리뷰가 없습니다. [검토 자료 복사]로 외부 AI에 물어본 뒤 [답변 붙여넣기]로 저장하세요." />
          )}
          <div style={{ display: 'grid', gap: 6 }} data-testid="aa-reviews-list">
            {items?.map((r) => {
              const active = r.id === selectedId;
              return (
                <button key={r.id} onClick={() => setSelectedId(r.id)} data-testid="aa-review-item"
                  style={{ textAlign: 'left', cursor: 'pointer', padding: '10px 12px', borderRadius: 8, color: 'var(--text)', font: 'inherit',
                    background: active ? 'var(--surface-raised)' : 'var(--surface-raised)', border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border)'}` }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                    <b>{r.tools.join(' · ') || '외부 AI'}</b>
                    <span style={{ ...muted, fontSize: 12 }}>답변 {r.answerCount}</span>
                    {FINDINGS && r.findingCounts && <CountChips counts={r.findingCounts} />}
                    <span style={{ flex: 1 }} />
                    <span style={{ ...muted, fontSize: 12 }}>{fmt(r.createdAt)}</span>
                  </div>
                  <div style={{ ...muted, fontSize: 12, marginTop: 4 }}>
                    {r.bundleLinked ? `${r.scopeLabel ?? ''} · ${r.template ? TEMPLATE_LABEL[r.template] ?? r.template : ''} · ` : ''}
                    {targetLabel(r)}
                    {staleNote(r) && <span data-testid="aa-review-stale" style={{ marginLeft: 6, color: 'var(--warning)' }}>이전 기준 · {staleNote(r)}</span>}
                  </div>
                  {r.question && <div style={{ fontSize: 12, marginTop: 4, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Q. {r.question}</div>}
                </button>
              );
            })}
          </div>
          {items && total > items.length && <div style={{ ...muted, marginTop: 8 }}>최근 {items.length}건만 표시합니다.</div>}
        </Card>

        <div style={{ display: 'grid', gap: 16 }}>
          {detailError && <Card><div role="alert" style={{ color: 'var(--danger)' }}>{detailError}</div></Card>}
          {selectedId && !detail && !detailError && <Card><span style={muted}>리뷰를 불러오는 중…</span></Card>}
          {detail && <ReviewPanel detail={detail} onAdd={() => setModal('add')} onPick={FINDINGS ? (answerId, excerpt) => setFindingFor({ answerId, excerpt }) : undefined} />}
        </div>
      </main>

      {modal === 'askai' && <AskAiModal projectId={id} projectName={name} onClose={() => setModal(null)} />}
      {modal === 'paste' && <PasteAnswerModal projectId={id} onClose={() => setModal(null)} onSaved={(r) => void saved(r, 'new')} />}
      {modal === 'add' && detail && (
        <PasteAnswerModal projectId={id} reviewId={detail.id} answers={detail.answers} onClose={() => setModal(null)} onSaved={(r) => void saved(r, 'add')} />
      )}
      {findingFor && detail && (
        <FindingModal projectId={id} review={detail} answerId={findingFor.answerId} excerpt={findingFor.excerpt}
          onClose={() => setFindingFor(null)} onCreated={(code) => void findingCreated(code)} />
      )}
    </>
  );
}

/** 열린 Finding 수(심각도별). 0이면 그리지 않는다 */
function CountChips({ counts }: { counts: { high: number; medium: number; low: number } }) {
  const parts = (['high', 'medium', 'low'] as const).filter((s) => counts[s] > 0);
  if (!parts.length) return null;
  return (
    <span data-testid="aa-review-finding-counts" title="열린 Finding (열림·수용)" style={{ display: 'inline-flex', gap: 4 }}>
      {parts.map((s) => (
        <span key={s} style={{ fontSize: 12, color: SEVERITY_COLOR[s], border: `1px solid color-mix(in srgb, ${SEVERITY_COLOR[s]} 33%, transparent)`, borderRadius: 4, padding: '0 5px' }}>
          {SEVERITY_LABEL[s]} {counts[s]}
        </span>
      ))}
    </span>
  );
}

/** 답변을 블록으로 나눠 보여 주고, 블록마다 Finding 만들기 버튼. 이미 만든 Finding 코드는 블록 옆에 표시 */
function AnswerBlocks({ answer, findings, onPick }: { answer: ReviewAnswer; findings: Finding[]; onPick: (answerId: string, excerpt: string) => void }) {
  const blocks = useMemo(() => splitAnswerBlocks(answer.answerMd), [answer.answerMd]);
  const codesByExcerpt = useMemo(() => {
    const m = new Map<string, Finding[]>();
    for (const f of findings) if (f.answerId === answer.id && f.excerpt) m.set(f.excerpt, [...(m.get(f.excerpt) ?? []), f]);
    return m;
  }, [findings, answer.id]);
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      {blocks.map((b) => {
        const made = codesByExcerpt.get(b.text) ?? [];
        return (
          <div key={b.index} className="aa-answer-block" data-testid="aa-answer-block" data-block-kind={b.kind}
            style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 10, alignItems: 'start', padding: '2px 8px', margin: '0 -8px', borderRadius: 8,
              background: made.length ? 'var(--surface-raised)' : undefined }}>
            <MarkdownPreview content={b.text} />
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, paddingTop: 6 }}>
              {made.map((f) => (
                <span key={f.id} data-testid="aa-answer-block-finding" title={f.title}
                  style={{ fontSize: 12, color: SEVERITY_COLOR[f.severity], border: `1px solid color-mix(in srgb, ${SEVERITY_COLOR[f.severity]} 40%, transparent)`, borderRadius: 4, padding: '0 5px', whiteSpace: 'nowrap' }}>
                  {f.code}
                </span>
              ))}
              {b.selectable && (
                <button type="button" className="aa-answer-block-pick" data-testid="aa-answer-block-pick" onClick={() => onPick(answer.id, b.text)}
                  title="이 문단으로 Finding 만들기"
                  style={{ fontSize: 12, padding: '2px 8px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
                    color: 'var(--text)', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)' }}>
                  + Finding
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ReviewPanel({ detail, onAdd, onPick }: { detail: ReviewDetail; onAdd: () => void; onPick?: (answerId: string, excerpt: string) => void }) {
  const [showBundle, setShowBundle] = useState(false);
  const indexOf = new Map(detail.answers.map((a, i) => [a.id, i + 1]));
  return (
    <>
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }} data-testid="aa-review-detail">
          <b style={{ fontSize: 16 }}>{detail.source.replace(/^external_ai:/, '외부 AI · ')}</b>
          <span style={muted}>{fmt(detail.createdAt)}</span>
          <span style={{ ...muted, color: 'var(--text)' }} data-testid="aa-review-basis">{targetLabel(detail)}</span>
          {staleNote(detail) && <span data-testid="aa-review-detail-stale" style={{ fontSize: 12, color: 'var(--warning)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', borderRadius: 4, padding: '1px 6px' }}>이전 기준 · {staleNote(detail)}</span>}
          <span style={{ flex: 1 }} />
          <Button size="sm" variant="primary" onClick={onAdd} data-testid="aa-review-add">답변 추가</Button>
        </div>
        <div style={{ ...muted, marginTop: 8, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <span>범위: {detail.scopeLabel ?? '번들 없음'}</span>
          {detail.template && <span>요청: {TEMPLATE_LABEL[detail.template] ?? detail.template}</span>}
          {detail.format && <span>형식: {detail.format === 'ai-md' ? 'Markdown' : 'JSON'}</span>}
        </div>
        {detail.question && <div style={{ marginTop: 8, fontSize: 13 }}>Q. {detail.question}</div>}
        <div role="note" style={{ marginTop: 10, fontSize: 12, color: 'var(--warning)' }}>
          AI 의견이며 검증된 결과가 아닙니다.{onPick ? ' 동의하는 문단은 [+ Finding]으로 지적사항으로 남기세요.' : ''}
        </div>
        {onPick && <div style={{ ...muted, marginTop: 6, fontSize: 12 }} data-testid="aa-review-finding-total">이 리뷰의 Finding {detail.findings.length}건</div>}
        <div style={{ ...muted, marginTop: 6, fontSize: 12 }} data-testid="aa-review-req-record">{requirementsRecordNote(detail)}</div>
        {detail.bundleMd && (
          <div style={{ marginTop: 10 }}>
            <button onClick={() => setShowBundle((v) => !v)} data-testid="aa-review-bundle-toggle" style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', fontSize: 12, padding: 0 }}>
              {showBundle ? '보낸 검토 자료 접기' : '보낸 검토 자료 보기'}
            </button>
            {showBundle && <pre data-testid="aa-review-bundle" style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.55, marginTop: 8, padding: 12, borderRadius: 8, background: 'var(--surface-raised)', maxHeight: 360, overflow: 'auto' }}>{detail.bundleMd}</pre>}
          </div>
        )}
      </Card>
      {detail.answers.map((a, i) => (
        <Card key={a.id}>
          <div data-testid="aa-review-answer" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
            <b style={{ fontSize: 14 }}>#{i + 1} {a.tool}</b>
            {a.followUpOf && <span style={{ ...muted, fontSize: 12 }}>#{indexOf.get(a.followUpOf) ?? '?'}의 후속</span>}
            <span style={{ flex: 1 }} />
            <span style={muted}>{fmt(a.createdAt)}</span>
          </div>
          {a.followUpQuestion && <div style={{ fontSize: 13, marginBottom: 8, color: 'var(--text-secondary)' }}>Q. {a.followUpQuestion}</div>}
          {onPick ? <AnswerBlocks answer={a} findings={detail.findings} onPick={onPick} /> : <MarkdownPreview content={a.answerMd} />}
        </Card>
      ))}
    </>
  );
}
