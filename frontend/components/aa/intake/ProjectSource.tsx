'use client';

// 프로젝트 개요: 이 프로젝트를 만든 요구사항 자료. 원본을 받거나 지운다. 없으면 아무것도 그리지 않는다
import { useEffect, useState } from 'react';
import Button from '@/components/Button';
import Card, { CardTitle } from '@/components/Card';
import { deleteIntakeSource, getIntakeFile, listIntakes } from '@/lib/aa/architecture-api';
import type { IntakeSummary } from '@/lib/aa/intake-types';

export default function ProjectSource({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<IntakeSummary[]>([]);
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    listIntakes({ projectId }).then((data) => active && setItems(data)).catch(() => {});
    return () => { active = false; };
  }, [projectId]);
  if (!items.length) return null;

  async function remove(id: string) {
    setBusy(true);
    try {
      await deleteIntakeSource(id);
      setItems((list) => list.map((x) => (x.id === id ? { ...x, source: { ...x.source, hasFile: false } } : x)));
      setMessage('원본과 읽은 글을 지웠습니다.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '지우지 못했습니다.');
    } finally {
      setBusy(false);
      setConfirming('');
    }
  }
  const open = (id: string) => getIntakeFile(id).then((url) => window.location.assign(url)).catch(() => setMessage('원본을 열지 못했습니다.'));

  return (
    <Card style={{ display: 'grid', gap: 10 }}>
      <CardTitle>요구사항 자료</CardTitle>
      {items.map((x) => (
        <div key={x.id} data-testid="aa-project-source" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 13 }}>
          <span style={{ flex: 1 }}>{x.source.name} <span style={{ color: 'var(--text-secondary)' }}>{x.registeredAt && `${new Date(x.registeredAt).toLocaleDateString('ko-KR')} 등록`}{x.source.kind !== 'text' && !x.source.hasFile && ' · 원본 지움'}</span></span>
          {x.source.hasFile && (confirming === x.id
            ? <>
                <span>원본과 읽은 글, 분석 결과를 지울까요? 요구사항에 남은 근거 문장은 그대로입니다.</span>
                <Button size="sm" variant="danger" disabled={busy} onClick={() => void remove(x.id)}>지우기</Button>
                <Button size="sm" disabled={busy} onClick={() => setConfirming('')}>취소</Button>
              </>
            : <>
                <Button size="sm" onClick={() => void open(x.id)}>원본 받기</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(x.id)}>원본 삭제</Button>
              </>)}
        </div>
      ))}
      {message && <span role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>}
    </Card>
  );
}
