'use client';

// 프로젝트 목록 위: 아직 등록하지 않은 자료 이어서 하기. 없으면 아무것도 그리지 않는다
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Card, { CardTitle } from '@/components/Card';
import { StatusText } from '@/components/StatusBadge';
import { listIntakes } from '@/lib/aa/architecture-api';
import type { IntakeStatus, IntakeSummary } from '@/lib/aa/intake-types';

const STATUS: Record<IntakeStatus, { label: string; color: string; pulse?: boolean }> = {
  uploading: { label: '올리기 끝나지 않음', color: 'var(--text-muted)' },
  extracting: { label: '읽는 중', color: 'var(--info)', pulse: true },
  extracted: { label: '분석 전', color: 'var(--text-secondary)' },
  running: { label: '분석 중', color: 'var(--info)', pulse: true },
  ready: { label: '확인 대기', color: 'var(--success)' },
  registered: { label: '등록함', color: 'var(--text-muted)' },
  failed: { label: '실패', color: 'var(--danger)' },
};

export default function OpenIntakes() {
  const router = useRouter();
  const [items, setItems] = useState<IntakeSummary[]>([]);
  useEffect(() => {
    let active = true;
    listIntakes().then((data) => active && setItems(data)).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!items.length) return null;
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}><CardTitle>등록하지 않은 요구사항 자료</CardTitle></div>
      {items.map((x) => (
        <button key={x.id} type="button" className="ui-row" onClick={() => router.push(`/aa/intakes/${x.id}`)} data-testid="aa-open-intake"
          style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '10px 14px', border: 0, color: 'var(--text)', font: 'inherit', fontSize: 13, textAlign: 'left' }}>
          <span style={{ flex: 1, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.source.name}</span>
          <StatusText {...STATUS[x.status]} />
          <span style={{ color: 'var(--text-muted)' }}>{new Date(x.createdAt).toLocaleDateString('ko-KR')}</span>
        </button>
      ))}
    </Card>
  );
}
