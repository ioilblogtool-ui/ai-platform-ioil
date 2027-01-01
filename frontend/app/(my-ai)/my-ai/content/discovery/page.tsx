'use client';

import { useState } from 'react';
import Icon from '@/components/Icon';
import { useStudio } from '@/components/my-ai/content/StudioContext';
import { muted, panel } from '@/components/my-ai/content/StudioFrame';
import TopicRow from '@/components/my-ai/content/TopicRow';
import { freshTopics, searchTopics, type Topic } from '@/lib/my-ai/studio';

export default function DiscoveryPage() {
  const { brand, topics, patchTopic } = useStudio();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [undo, setUndo] = useState<Topic | null>(null);
  const fresh = freshTopics(topics);
  const sources = [...new Set(fresh.map((t) => t.source))].sort();
  const shown = searchTopics(fresh, query, sources.includes(source) ? source : '');

  async function choose(topic: Topic, status: 'waiting' | 'dropped') {
    setUndo(null);
    if (await patchTopic(topic, { status })) setUndo({ ...topic, status });
  }

  return (
    <div>
      <div className="ui-wrap" style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <input className="ui-input ui-wide" type="search" aria-label="새 소재 검색" placeholder="제목, 수집처 검색" value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1, width: 'auto', minWidth: 0 }} />
        <select className="ui-input" aria-label="수집처" value={sources.includes(source) ? source : ''} onChange={(e) => setSource(e.target.value)} style={{ width: 200 }}>
          <option value="">모든 수집처</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      <p aria-live="polite" style={{ ...muted, margin: '0 0 8px' }}>
        {shown.length}건 · 점수는 수집처 안의 인기 50, 최신성 20, 화면으로 보여 주기 좋은 말 30으로 계산합니다.
        {undo && <> {undo.status === 'waiting' ? '담았습니다' : '버렸습니다'}: {undo.title.slice(0, 30)} <button type="button" className="ui-link" onClick={() => { patchTopic(undo, { status: 'new' }); setUndo(null); }}>되돌리기</button></>}
      </p>
      <ul style={{ ...panel, listStyle: 'none', margin: 0, padding: 0 }}>
        {shown.map((t) => (
          <TopicRow key={t.id} topic={t}>
            <button type="button" className="ui-btn ui-btn-sm" onClick={() => choose(t, 'waiting')} aria-label={`소재함에 담기: ${t.title}`}><Icon name="plus" /> 담기</button>
            <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={() => choose(t, 'dropped')} aria-label={`버리기: ${t.title}`}>버리기</button>
          </TopicRow>
        ))}
        {shown.length === 0 && (
          <li style={{ padding: 40, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
            {fresh.length ? '조건에 맞는 소재가 없습니다.' : brand?.last_success_at ? '새로 고를 소재가 없습니다.' : '아직 모은 소재가 없습니다. 위의 [지금 모으기]를 눌러 주세요.'}
          </li>
        )}
      </ul>
    </div>
  );
}
