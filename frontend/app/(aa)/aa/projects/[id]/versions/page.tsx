'use client';
import { TargetNotes } from '@/components/aa/studio/StudioNotes';

// 버전 목록·열람·복원 (Sprint 6 Step 3 · VER-05·07 · Q6·Q8).
// 왼쪽: 발행한 버전 목록(최신 먼저). 오른쪽: 선택한 버전의 읽기 전용 구성도·컴포넌트·관계·발행 당시 요구사항·개요.
// 복원은 확인 창을 거쳐 Draft를 그 버전으로 덮어쓴다(revision +1). 지금 없는 요구사항 연결은 같은 저장에서 빠진다.
import { use, useCallback, useEffect, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Card, { EmptyState } from '@/components/Card';
import MarkdownPreview from '@/components/MarkdownPreview';
import PageHeader from '@/components/PageHeader';
import MiniCanvas from '@/components/aa/MiniCanvas';
import { AaApiError, getAaProject, getDraft, getVersion, listVersions, restoreVersion } from '@/lib/aa/architecture-api';
import type { DraftResponse, VersionDetail, VersionListItem } from '@/lib/aa/architecture-types';
import { miniCanvasLayout } from '@/lib/aa/overview';
import { viewLabel } from '@/lib/aa/compare-format';
import { isDetailView, viewTitle } from '@/lib/aa/detail-views';
import { eksPlacements } from '@/lib/aa/model-ops';
import { layoutNote, summaryParts } from '@/lib/aa/version-format';
import { versionStrategies } from '@/lib/aa/strategy-ops';
import Icon from '@/components/Icon';

const muted: CSSProperties = { color: 'var(--text-muted)', fontSize: 13 };
const cell: CSSProperties = { padding: '7px 10px', textAlign: 'left', borderBottom: '1px solid var(--border)', fontSize: 13, verticalAlign: 'top' };
const fmt = (iso: string) => new Date(iso).toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function errorText(error: unknown) {
  if (error instanceof AaApiError && error.status === 404) return '프로젝트나 버전을 찾을 수 없습니다.';
  return error instanceof Error ? error.message : '불러오지 못했습니다.';
}

export default function VersionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Versions key={id} id={id} />;
}

function Versions({ id }: { id: string }) {
  const router = useRouter();
  const base = `/aa/projects/${id}`;
  const [name, setName] = useState('');
  const [items, setItems] = useState<VersionListItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<DraftResponse | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [notice, setNotice] = useState<{ text: string; warn?: boolean } | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await listVersions(id, { limit: 200 });
      setItems(res.data ?? []);
      setListError(null);
      setSelectedId((cur) => cur ?? res.data?.[0]?.id ?? null);
    } catch (error) {
      setListError(errorText(error));
    }
  }, [id]);

  useEffect(() => {
    getAaProject(id).then((p) => setName(p.name)).catch(() => {});
    void loadList();
  }, [id, loadList]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let alive = true;
    setDetailError(null);
    getVersion(id, selectedId)
      .then((d) => { if (alive) setDetail(d); })
      .catch((e) => { if (alive) { setDetail(null); setDetailError(errorText(e)); } });
    return () => { alive = false; };
  }, [id, selectedId]);

  async function askRestore() {
    setNotice(null);
    try {
      setConfirming(await getDraft(id));   // 확인 창에 지금 Draft revision·base를 보여준다
    } catch (e) {
      setNotice({ text: errorText(e), warn: true });
    }
  }

  async function doRestore() {
    if (!detail || !confirming) return;
    setRestoring(true);
    try {
      const r = await restoreVersion(id, detail.id, confirming.revision);
      const removed = r.warnings.flatMap((w) => w.removedIds ?? []);
      setNotice({
        text: `${detail.label}으로 복원했습니다 (Draft rev ${r.revision}).${removed.length ? ` 지금 프로젝트에 없는 요구사항 연결 ${removed.length}개는 뺐습니다.` : ''}`,
        warn: removed.length > 0,
      });
      setConfirming(null);
    } catch (e) {
      setConfirming(null);
      setNotice({ text: e instanceof AaApiError && e.code === 'REVISION_CONFLICT' ? '그 사이 Draft가 저장되었습니다. 다시 복원을 눌러 최신 revision으로 확인하세요.' : errorText(e), warn: true });
    } finally {
      setRestoring(false);
    }
  }

  const latestId = items?.[0]?.id;

  return (
    <>
      <PageHeader title="버전" badge={name || undefined}
        breadcrumbs={[{ label: 'AA Workbench', href: '/aa/projects' }, { label: name || '프로젝트', href: base }]}
        actions={<div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={() => router.push(`${base}/reviews`)}>리뷰</Button>
          <Button variant="primary" onClick={() => router.push(`${base}/architecture`)}>Studio 열기 <Icon name="chevron-right" /></Button>
        </div>}
      />
      <main style={{ padding: '20px 28px', display: 'grid', gridTemplateColumns: '320px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
            <b style={{ fontSize: 14 }}>발행한 버전</b>
            <span style={{ ...muted, marginLeft: 8 }} data-testid="aa-versions-total">{items ? `${items.length}개` : ''}</span>
          </div>
          {listError && <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--danger)', fontSize: 13 }}>{listError}<Button size="sm" onClick={() => void loadList()}>다시 시도</Button></div>}
          {!items && !listError && <span style={muted}>불러오는 중…</span>}
          {items && items.length === 0 && <EmptyState icon="layers" text="아직 발행한 버전이 없습니다. Studio의 [Publish]로 지금 Draft를 버전으로 남기세요." />}
          <div style={{ display: 'grid', gap: 6 }} data-testid="aa-versions-list">
            {items?.map((v) => {
              const active = v.id === selectedId;
              return (
                <button key={v.id} onClick={() => setSelectedId(v.id)} data-testid="aa-version-item"
                  style={{ textAlign: 'left', cursor: 'pointer', padding: '10px 12px', borderRadius: 8, color: 'var(--text)', font: 'inherit',
                    background: active ? 'var(--surface-raised)' : 'var(--surface-raised)', border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border)'}` }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                    <b>{v.label}</b>
                    {v.id === latestId && <span style={{ fontSize: 12, color: 'var(--text)', border: '1px solid var(--border-strong)', borderRadius: 4, padding: '0 5px' }}>최신</span>}
                    <span style={{ flex: 1 }} />
                    <span style={{ ...muted, fontSize: 12 }}>{fmt(v.createdAt)}</span>
                  </div>
                  {v.note && <div style={{ fontSize: 12, marginTop: 4, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.note}</div>}
                  <div style={{ ...muted, fontSize: 12, marginTop: 4 }}>{summaryParts(v.diffSummary).join(' · ') || '—'}</div>
                </button>
              );
            })}
          </div>
        </Card>

        <div style={{ display: 'grid', gap: 16 }}>
          {notice && <div role="status" data-testid="aa-versions-notice" style={{ color: notice.warn ? 'var(--warning)' : 'var(--warning)', fontSize: 13, display: 'flex', gap: 10, alignItems: 'center' }}>
            {notice.text}<Button size="sm" onClick={() => router.push(`${base}/architecture`)}>Studio에서 보기</Button>
          </div>}
          {detailError && <Card><div role="alert" style={{ color: 'var(--danger)' }}>{detailError}</div></Card>}
          {selectedId && !detail && !detailError && <Card><span style={muted}>버전을 불러오는 중…</span></Card>}
          {detail && <VersionDetailView key={detail.id} projectId={id} detail={detail} onRestore={() => void askRestore()}
            onCompare={(from, to) => router.push(`${base}/compare?from=${from}&to=${to}`)}
            previousId={items?.[(items?.findIndex((v) => v.id === detail.id) ?? -1) + 1]?.id ?? null} />}
        </div>
      </main>

      {confirming && detail && (
        <div onClick={() => !restoring && setConfirming(null)} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
          <div role="dialog" aria-modal="true" aria-label="버전 복원" data-testid="aa-restore-dialog" onClick={(e) => e.stopPropagation()}
            style={{ width: 'min(500px, 94vw)', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 20, display: 'grid', gap: 12, color: 'var(--text)', fontSize: 13 }}>
            <b style={{ fontSize: 16 }}>{detail.label}으로 복원</b>
            <div>지금 Draft(rev {confirming.revision}{confirming.baseVersion ? ` · base ${confirming.baseVersion.label}` : ''})를 {detail.label}의 설계로 덮어씁니다. Draft revision이 하나 올라갑니다.</div>
            <div style={{ color: 'var(--warning)' }}>
              {confirming.baseVersion?.id === latestId
                ? '최신 버전 이후 Draft에서 바꾼 내용은 발행하지 않았다면 사라집니다.'
                : '아직 버전으로 발행하지 않은 Draft 변경은 사라집니다. 필요하면 먼저 Studio에서 Publish하세요.'}
            </div>
            <div style={muted}>다른 탭에서 Studio를 열어 두었다면 그 탭의 저장은 충돌로 멈추고, 그 탭의 편집은 브라우저 복구본으로 남습니다. 지금 프로젝트에 없는 요구사항 연결은 복원하지 않습니다.</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button disabled={restoring} onClick={() => setConfirming(null)}>취소</Button>
              <Button variant="danger" disabled={restoring} onClick={() => void doRestore()} data-testid="aa-restore-confirm">{restoring ? '복원 중…' : '복원'}</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const infraEnabled = process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false';

function VersionDiagram({ detail }: { detail: VersionDetail }) {
  const model = detail.model;
  const views = model.views.filter((v) => v.kind === 'logical' || v.kind === 'deployment'
    || (infraEnabled && (v.kind === 'aws' || v.kind === 'kubernetes')));
  const [selection, setSelection] = useState<{ viewId: string; nodeId?: string }>({ viewId: 'view_logical' });
  const current = views.find((v) => v.id === selection.viewId) ?? views[0];
  const nameOf = (v: (typeof views)[number]) => (isDetailView(v) ? viewTitle(model, v) : viewLabel(v));
  const label = current ? nameOf(current) : 'Logical';
  const layout = current ? miniCanvasLayout(model, current.id) : null;
  const placements = infraEnabled ? eksPlacements(model) : [];
  const links = current?.kind === 'aws' ? placements.filter((p) => p.viewId === current.id) : [];
  const owner = current?.kind === 'kubernetes' && current.clusterRef
    ? placements.filter((p) => p.componentId === current.clusterRef)
    : [];
  const cluster = owner.length === 1 ? owner[0] : undefined;

  return (
    <Card>
      <b style={{ fontSize: 14 }}>구성도 · {label}</b>
      {views.length > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {views.map((v) => (
            <Button key={v.id} size="sm" aria-pressed={current?.id === v.id} onClick={() => setSelection({ viewId: v.id })}>
              {nameOf(v)}
            </Button>
          ))}
        </div>
      )}
      <div style={{ marginTop: 10 }}>
        {layout ? <MiniCanvas layout={layout} label={`${detail.label} ${label}`} testId="aa-version-canvas"
          highlight={selection.nodeId ? new Set([selection.nodeId]) : undefined} /> : <span style={muted}>그린 컴포넌트가 없습니다.</span>}
      </div>
      {links.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
          {links.map((p) => {
            const workloads = views.find((v) => v.kind === 'kubernetes' && v.clusterRef === p.componentId);
            return workloads
              ? <Button key={p.nodeId} size="sm" onClick={() => setSelection({ viewId: workloads.id })}>{p.name} · K8s 워크로드 보기 <Icon name="chevron-right" /></Button>
              : <span key={p.nodeId} style={muted}>{p.name} · 연결된 K8s View 없음</span>;
          })}
        </div>
      )}
      {current?.kind === 'kubernetes' && (
        <div style={{ marginTop: 10 }}>
          {cluster
            ? <Button size="sm" onClick={() => setSelection({ viewId: cluster.viewId, nodeId: cluster.nodeId })}><Icon name="chevron-left" /> {cluster.variant} · {cluster.name}</Button>
            : <span style={muted}>{current.clusterRef ? '연결 불가' : '클러스터 미지정'}</span>}
        </div>
      )}
    </Card>
  );
}

function VersionDetailView({ projectId, detail, onRestore, onCompare, previousId }: { projectId: string; detail: VersionDetail; onRestore: () => void; onCompare: (from: string, to: string) => void; previousId: string | null }) {
  const [showReadme, setShowReadme] = useState(false);
  const [componentId, setComponentId] = useState('');

  const components = Object.values(detail.model.components).sort((a, b) => a.name.localeCompare(b.name));
  const nameOf = (cid: string) => detail.model.components[cid]?.name ?? '?';
  const relations = Object.values(detail.model.relations);
  const reqCode = new Map(detail.requirements.map((r) => [r.id, r.code]));
  const codes = (ids: string[]) => ids.map((rid) => reqCode.get(rid)).filter(Boolean).join(', ') || '—';
  const parts = summaryParts(detail.diffSummary);
  const note = layoutNote(detail.diffSummary);
  const strategies = versionStrategies(detail.model, (rid) => reqCode.get(rid));
  return (
    <>
      <Card>
        <div data-testid="aa-version-detail" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <b style={{ fontSize: 16 }}>{detail.label}</b>
          <span style={muted}>#{detail.versionNo} · {fmt(detail.createdAt)} · Draft rev {detail.sourceRevision}에서 발행</span>
          <span style={{ flex: 1 }} />
          {previousId && <Button size="sm" onClick={() => onCompare(previousId, detail.id)} data-testid="aa-version-compare-prev">이전 버전과 비교</Button>}
          <Button size="sm" onClick={() => onCompare(detail.id, 'draft')} data-testid="aa-version-compare-draft">Draft와 비교</Button>
          <Button size="sm" variant="danger" onClick={onRestore} data-testid="aa-version-restore">이 버전으로 복원</Button>
        </div>
        {detail.note && <div style={{ marginTop: 10, fontSize: 13 }} data-testid="aa-version-note">{detail.note}</div>}
        <div style={{ ...muted, marginTop: 8 }}>{parts.join(' · ') || '—'}{note ? ` (${note})` : ''}</div>
        <div style={{ ...muted, marginTop: 4, fontSize: 12 }}>읽기 전용 — 발행한 버전은 고칠 수 없습니다.</div>
      </Card>

      <Card>
        <b>버전 기록 노트</b>
        <TargetNotes projectId={projectId} targetType="version" targetRef={detail.id} />
        {components.length > 0 && <div style={{ marginTop: 12 }}>
          <label>발행본 컴포넌트 노트{' '}
            <select value={componentId} onChange={(event) => setComponentId(event.target.value)}>
              <option value="">컴포넌트 선택</option>
              {components.map((component) => <option key={component.id} value={component.id}>{component.name}</option>)}
            </select>
          </label>
          {componentId && <TargetNotes projectId={projectId} targetType="component" targetRef={componentId} targetVersionId={detail.id} />}
        </div>}
      </Card>

      <VersionDiagram detail={detail} />

      <Card>
        <b style={{ fontSize: 14 }}>발행 당시 요구사항</b>
        {detail.requirements.length === 0
          ? <div style={{ ...muted, marginTop: 8 }}>설계에 연결된 요구사항이 없었습니다.</div>
          : <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }} data-testid="aa-version-requirements">
              <thead><tr><th style={cell}>코드</th><th style={cell}>제목</th><th style={cell}>목표</th><th style={cell}>측정</th><th style={cell}>지금</th></tr></thead>
              <tbody>
                {detail.requirements.map((r) => (
                  <tr key={r.id}>
                    <td style={cell}>{r.code}</td>
                    <td style={cell}>{r.title}</td>
                    <td style={cell}>{r.target ?? '—'}</td>
                    <td style={cell}>{r.metric ?? '—'}</td>
                    <td style={{ ...cell, color: r.deleted || r.current ? 'var(--warning)' : 'var(--text-muted)' }}>
                      {r.deleted ? '삭제됨' : r.current ? `현재: ${[r.current.title !== r.title ? r.current.title : null, r.current.target !== r.target ? r.current.target ?? '목표 없음' : null, r.current.metric !== r.metric ? r.current.metric ?? '측정 없음' : null, r.current.priority !== r.priority ? r.current.priority : null].filter(Boolean).join(' · ')}` : '같음'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>}
      </Card>

      {strategies.length > 0 && <Card>
        <b style={{ fontSize: 14 }}>발행 당시 배포 전략</b>
        <div style={{ display: 'grid', gap: 12, marginTop: 8 }} data-testid="aa-version-strategies">
          {strategies.map((s) => (
            <div key={s.viewId} data-testid="aa-version-strategy" style={{ fontSize: 13, display: 'grid', gap: 3 }}>
              <div style={{ color: 'var(--text)' }}>{s.variant}</div>
              <div><span style={muted}>릴리스</span> {s.release}{s.environments ? ` · ${s.environments}` : ''}</div>
              {s.gates.map((g, i) => (
                <div key={i}><span style={muted}>중단 기준</span> {g.name} · {g.text}{g.requirements.length ? ` · ${g.requirements.join(', ')}` : ''}</div>
              ))}
              <div><span style={muted}>이미지 롤백</span> {s.rollback}</div>
              {s.fallback && <div>
                <span style={muted}>VM 복귀</span>{' '}
                {s.fallback.status.state === 'ok' ? s.fallback.status.variant
                  : s.fallback.status.state === 'no-executor' ? <span style={{ color: 'var(--warning)' }}><Icon name="alert" /> {s.fallback.status.variant} — 실행 요소 없음</span>
                  : <span style={{ color: 'var(--warning)' }}><Icon name="alert" /> VM 복귀 대상 미지정</span>}
                {' · '}{s.fallback.text}
              </div>}
              <div style={{ ...muted, fontSize: 12 }}>ADR · Validation — Phase 3에서 연결</div>
            </div>
          ))}
        </div>
      </Card>}

      <Card>
        <b style={{ fontSize: 14 }}>컴포넌트 {components.length} · 관계 {relations.length}</b>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
          <thead><tr><th style={cell}>이름</th><th style={cell}>타입</th><th style={cell}>기술</th><th style={cell}>요구사항</th></tr></thead>
          <tbody>{components.map((c) => <tr key={c.id}><td style={cell}>{c.name}</td><td style={cell}>{c.type}</td><td style={cell}>{c.technology ?? '—'}</td><td style={cell}>{codes(c.requirementIds)}</td></tr>)}</tbody>
        </table>
        {relations.length > 0 && <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}>
          <thead><tr><th style={cell}>관계</th><th style={cell}>프로토콜</th><th style={cell}>설명</th><th style={cell}>요구사항</th></tr></thead>
          <tbody>{relations.map((r) => <tr key={r.id}><td style={cell}>{nameOf(r.from)} <Icon name="arrow-right" /> {nameOf(r.to)}</td><td style={cell}>{[r.protocol, r.mode === 'async' ? '비동기' : r.mode === 'sync' ? '동기' : null].filter(Boolean).join(' · ') || (r.type !== 'calls' ? r.type : '—')}</td><td style={cell}>{r.label ?? '—'}</td><td style={cell}>{codes(r.requirementIds)}</td></tr>)}</tbody>
        </table>}
      </Card>

      <Card>
        <button onClick={() => setShowReadme((v) => !v)} style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', fontSize: 13, padding: 0 }} data-testid="aa-version-readme-toggle">
          {showReadme ? '발행 당시 개요 접기' : '발행 당시 개요 보기'}
        </button>
        {showReadme && <div style={{ marginTop: 10 }}>{detail.readmeMd ? <MarkdownPreview content={detail.readmeMd} /> : <span style={muted}>개요가 비어 있었습니다.</span>}</div>}
      </Card>
    </>
  );
}
