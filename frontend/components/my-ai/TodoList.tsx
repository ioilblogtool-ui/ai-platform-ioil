'use client';

// 나만의 AI 홈 맨 위의 '확인할 일'. 무엇을 알릴지는 서버가 정한다 (AI 호출 없음)
import Link from 'next/link';
import Icon from '@/components/Icon';
import { todoRows, type MyHome } from '@/lib/my-ai/home';

const note: React.CSSProperties = { padding: '16px 20px', color: 'var(--text-muted)' };

/** failed: 못 불러온 모듈의 이름. 있으면 '확인할 일이 없다'고 하지 않는다 */
export default function TodoList({ home, failed, onRetry }: { home: MyHome | null; failed: string[]; onRetry: () => void }) {
  const rows = home ? todoRows(home.groups) : [];
  return (
    <section aria-label="확인할 일" style={{ marginBottom: 24 }}>
      <h2 style={{ margin: '0 0 12px', fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>확인할 일</h2>
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
        {rows.map((row, i) => (
          <Link key={row.key} href={row.href} className="ui-row" style={{
            display: 'flex', alignItems: 'center', gap: 16, padding: '14px 20px', color: 'inherit', textDecoration: 'none',
            borderTop: i ? '1px solid var(--border)' : 0,
          }}>
            <span className="ui-wrap" style={{ display: 'flex', alignItems: 'center', flex: 1, minWidth: 0, columnGap: 16, rowGap: 2 }}>
              <span style={{ width: 88, fontSize: 13, color: row.tone === 'warning' ? 'var(--warning)' : 'var(--text-secondary)' }}>{row.label}</span>
              <span className="ui-wide" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{row.title}</span>
              {row.when && <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{row.when}</span>}
            </span>
            <Icon name="chevron-right" color="var(--text-muted)" />
          </Link>
        ))}
        {!home && <div style={note}>불러오는 중</div>}
        {home && !rows.length && !failed.length && <div style={note}>지금 확인할 일이 없습니다.</div>}
        {failed.length > 0 && (
          <div role="alert" className="ui-wrap" style={{ ...note, display: 'flex', alignItems: 'center', gap: 12, borderTop: rows.length ? '1px solid var(--border)' : 0 }}>
            <span style={{ flex: 1 }}>불러오지 못한 모듈: {failed.join(', ')}</span>
            <button type="button" className="ui-btn ui-btn-sm" onClick={onRetry}>다시 시도</button>
          </div>
        )}
      </div>
    </section>
  );
}
