'use client';

import { topicMeta, type Topic } from '@/lib/my-ai/studio';
import { muted } from './StudioFrame';

/** 소재 한 줄: 제목(원문 링크)·수집처·점수와 오른쪽 버튼 */
export default function TopicRow({ topic, children, below }: { topic: Topic; children?: React.ReactNode; below?: React.ReactNode }) {
  return (
    <li style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
      <div className="ui-wrap" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span className="ui-wide" style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 14, lineHeight: '20px', fontWeight: 500, overflowWrap: 'anywhere' }}>
            {topic.url ? <a href={topic.url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{topic.title}</a> : topic.title}
          </span>
          <span style={{ ...muted, display: 'block' }}>{topicMeta(topic)}</span>
        </span>
        {topic.score !== null && <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{topic.score}점</span>}
        {children}
      </div>
      {below}
    </li>
  );
}
