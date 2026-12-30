'use client';

import { useCallback, useEffect, useState } from 'react';
import { buildQuery, getCareer } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import type { Career } from '@/lib/my-ai/career';
import EditDialog, { type Editing } from './EditDialog';

export const sub = { fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' } as const;
export const body = { fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)', overflowWrap: 'anywhere' } as const;

/** 커리어 화면의 주소. 고른 것과 거른 것을 주소에 두어 뒤로 가기로 돌아온다 */
export const careerUrl = (params: Record<string, string | undefined> = {}) => `/my-ai/career${buildQuery(params)}`;

/** 이력을 불러오고, 고치는 창을 띄우고, 저장하면 다시 불러온다 */
export function useCareer() {
  const [career, setCareer] = useState<Career | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const begin = useLatest();

  const load = useCallback(async () => {
    const isLatest = begin();
    try {
      const { data } = await getCareer();
      if (isLatest()) { setCareer({ ...data, skills: data.skills ?? [], study: data.study ?? [], designs: data.designs ?? [] }); setError(''); }   // 백엔드가 늦게 배포되면 이 칸들이 없다
    } catch (e) {
      if (isLatest()) setError((e as Error).message);
    }
  }, [begin]);
  useEffect(() => { load(); }, [load]);

  const saved = (text = '저장했습니다.') => { setEditing(null); setMessage(text); load(); };
  const dialog = career && editing ? <EditDialog editing={editing} career={career} onClose={() => setEditing(null)} onSaved={() => saved()} /> : null;
  return { career, error, message, load, saved, edit: setEditing, dialog };
}

export const Loading = () => <div role="status" style={{ padding: 40, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>불러오는 중</div>;

export function Bullets({ title, items }: { title?: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div style={{ marginTop: title ? 12 : 0 }}>
      {title && <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>{title}</div>}
      <ul style={{ margin: '4px 0 0', paddingLeft: 18, ...body }}>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}
