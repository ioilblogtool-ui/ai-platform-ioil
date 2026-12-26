'use client';

// 휴대폰은 보기 전용 화면을, 나머지는 편집 Studio를 연다. 둘 다 고른 뒤에 내려받는다.
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';

const Loading = () => <div style={{ height: '100%', background: 'var(--bg)', color: 'var(--text-muted)', padding: 24, fontSize: 13 }}>Studio 불러오는 중…</div>;
const ArchitectureStudio = dynamic(() => import('./ArchitectureStudio'), { ssr: false, loading: Loading });
const StudioViewer = dynamic(() => import('./StudioViewer'), { ssr: false, loading: Loading });

// 눕힌 휴대폰은 폭이 넓어도 높이가 낮다
const PHONE = '(max-width: 720px), (pointer: coarse) and (max-height: 500px)';

export default function StudioEntry({ projectId }: { projectId: string }) {
  const [viewer, setViewer] = useState(() => window.matchMedia(PHONE).matches);
  // 넓어지면 편집으로 바꾼다. 반대로는 바꾸지 않는다: 편집하다 창을 좁혀도 하던 일이 닫히지 않게
  useEffect(() => {
    const phone = window.matchMedia(PHONE);
    const onChange = () => { if (!phone.matches) setViewer(false); };
    phone.addEventListener('change', onChange);
    return () => phone.removeEventListener('change', onChange);
  }, []);
  return viewer ? <StudioViewer key={projectId} projectId={projectId} /> : <ArchitectureStudio projectId={projectId} />;
}
