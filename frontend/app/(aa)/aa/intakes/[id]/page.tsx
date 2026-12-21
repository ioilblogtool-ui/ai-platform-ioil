'use client';

// 요구사항 자료로 시작 ②~⑤: 읽은 글 확인 → 분석 → 확인·등록 (09 §4).
// 오래 걸리는 작업은 서버에서 돌고, 이 화면은 상태만 조회한다. 창을 닫아도 계속된다.
import { use, useCallback, useEffect, useState } from 'react';
import { notFound, useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Card from '@/components/Card';
import PageHeader from '@/components/PageHeader';
import IntakePreview from '@/components/aa/intake/IntakePreview';
import IntakeReview from '@/components/aa/intake/IntakeReview';
import { clearReview } from '@/components/aa/intake/review-storage';
import { AaApiError, discardIntake, extractIntake, getIntake, retryIntake } from '@/lib/aa/architecture-api';
import { INTAKE_ENABLED, type IntakeDetail } from '@/lib/aa/intake-types';

const POLL_MS = 3000;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : '요청에 실패했습니다.');

export default function IntakePage({ params }: { params: Promise<{ id: string }> }) {
  if (!INTAKE_ENABLED) notFound();
  const { id } = use(params);
  return <Intake key={id} id={id} />;
}

function Intake({ id }: { id: string }) {
  const router = useRouter();
  const [detail, setDetail] = useState<IntakeDetail | null>(null);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((v) => v + 1), []);

  const working = detail?.status === 'extracting' || detail?.status === 'running';
  useEffect(() => {
    let active = true;
    getIntake(id).then((next) => { if (active) { setDetail(next); setError(''); } })
      .catch((e) => {
        if (!active) return;
        if (e instanceof AaApiError && e.status === 404) setGone(true);
        else setError(messageOf(e));
      });
    return () => { active = false; };
  }, [id, tick]);
  // 조회가 한 번 실패해도 계속 묻는다
  useEffect(() => {
    if (!working || gone) return;
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [working, gone, reload]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      reload();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    setBusy(true);
    try {
      await discardIntake(id);
      clearReview(id);
      router.push('/aa/projects');
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
      setConfirming(false);
    }
  }

  const crumbs = [{ label: 'AA Workbench' }, { label: '프로젝트', href: '/aa/projects' }];
  if (gone) {
    return <>
      <PageHeader title="요구사항 자료" breadcrumbs={crumbs} />
      <main style={{ padding: '24px 28px' }}><Card style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span>자료를 찾을 수 없습니다. 버렸거나 7일이 지나 지워졌을 수 있습니다.</span>
        <Button onClick={() => router.push('/aa/projects')}>목록으로</Button>
      </Card></main>
    </>;
  }

  const status = detail?.status;
  const title = status === 'ready' ? '분석 결과 확인' : '요구사항 자료';
  const discardButton = status && status !== 'registered' && (confirming
    ? <>
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>파일과 결과를 모두 지울까요?</span>
        <Button variant="danger" disabled={busy} onClick={() => void discard()}>지우기</Button>
        <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>취소</Button>
      </>
    : <Button variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>버리기</Button>);

  if (detail?.status === 'ready' && detail.result) {
    return <IntakeReview detail={detail} result={detail.result} title={title} breadcrumbs={crumbs} discardButton={discardButton}
      busy={busy} error={error} onRetryDiagram={() => void run(() => retryIntake(id))} />;
  }

  return (
    <>
      <PageHeader title={title} badge={detail?.source.name ?? undefined} breadcrumbs={crumbs} actions={discardButton} />
      <main style={{ padding: '24px 28px', display: 'grid', gap: 16, maxWidth: 980 }}>
        {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 12 }}>{error}<Button size="sm" onClick={reload}>새로고침</Button></div>}
        {!detail && !error && <Card><span role="status">불러오는 중…</span></Card>}
        {status === 'uploading' && <Card style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <span>파일 올리기가 끝나지 않았습니다. 다 올라갔다면 읽기를 시작하고, 아니라면 버리고 다시 올려 주세요.</span>
          <Button variant="primary" disabled={busy} onClick={() => void run(() => extractIntake(id))}>파일 읽기</Button>
        </Card>}
        {status === 'extracting' && <Card><Step state="now" label="파일에서 글을 읽는 중" /></Card>}
        {detail && status === 'extracted' && <IntakePreview detail={detail} onStarted={reload} />}
        {detail && status === 'running' && <Running detail={detail} />}
        {detail && status === 'failed' && <Card style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
          <b>{detail.chars ? '분석하지 못했습니다' : '파일을 읽지 못했습니다'}</b>
          <span role="alert" style={{ fontSize: 14 }}>{detail.error?.message ?? '알 수 없는 문제가 생겼습니다.'}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="primary" disabled={busy} onClick={() => void run(() => (detail.chars ? retryIntake(id) : extractIntake(id)))}>다시 시도</Button>
            {!detail.chars && <Button onClick={() => router.push('/aa/intakes/new')}>다른 자료 넣기</Button>}
          </div>
          {detail.runs > 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>다시 시도하면 Claude 사용 비용이 새로 듭니다.</span>}
        </Card>}
        {status === 'registered' && <Card style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>이미 프로젝트로 등록한 자료입니다.</span>
          <Button variant="primary" onClick={() => router.push(`/aa/projects/${detail!.projectId}`)}>프로젝트 열기</Button>
        </Card>}
      </main>
    </>
  );
}

function Step({ state, label, note }: { state: 'done' | 'now' | 'next'; label: string; note?: string }) {
  const color = { done: 'var(--success)', now: 'var(--text)', next: 'var(--text-muted)' }[state];
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, fontSize: 14, color }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: 'currentColor', flex: 'none', animation: state === 'now' ? 'pulse 1.2s infinite' : undefined }} />
      <span role={state === 'now' ? 'status' : undefined}>{label}{state === 'done' && ' · 끝남'}</span>
      {note && <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{note}</span>}
    </div>
  );
}

function Running({ detail }: { detail: IntakeDetail }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const extract = detail.result?.extract;
  const seconds = now && detail.analyzedAt ? Math.max(0, Math.round((now - new Date(detail.analyzedAt).getTime()) / 1000)) : null;
  return (
    <Card style={{ display: 'grid', gap: 14 }}>
      <Step state={extract ? 'done' : 'now'} label="요구사항·질문·결정 뽑기" note={extract ? `요구사항 ${extract.requirements.length}개, 질문 ${extract.questions.length}개, 결정 ${extract.decisions.length}개` : undefined} />
      <Step state={extract ? 'now' : 'next'} label="구성도 초안 만들기" />
      <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
        {seconds !== null && `${Math.floor(seconds / 60)}분 ${seconds % 60}초 지남. `}짧은 문서는 2분, 긴 문서는 5분쯤 걸립니다. 창을 닫아도 계속되고, 프로젝트 목록에서 이어서 볼 수 있습니다.
      </span>
    </Card>
  );
}
