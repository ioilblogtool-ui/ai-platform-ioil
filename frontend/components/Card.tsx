import { clickable } from '@/lib/clickable';
import Icon from './Icon';
import Button from './Button';

interface CardProps {
  children: React.ReactNode;
  style?: React.CSSProperties;
  onClick?: () => void;
}

export default function Card({ children, style, onClick }: CardProps) {
  // 누를 수 있는 카드의 배경·테두리는 ui-card-link가 상태에 따라 바꾼다
  if (onClick) {
    return <div {...clickable(onClick)} className="ui-card-link" style={{ padding: 20, cursor: 'pointer', ...style }}>{children}</div>;
  }
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 20, ...style }}>
      {children}
    </div>
  );
}

export function CardHeader({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12, ...style }}>
      {children}
    </div>
  );
}

export function CardTitle({ children }: { children: React.ReactNode }) {
  return <span style={{ fontSize: 14, lineHeight: '22px', fontWeight: 600, color: 'var(--text)' }}>{children}</span>;
}

export function LinkButton({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return <button type="button" className="ui-link" onClick={onClick}>{children}</button>;
}

/** icon은 components/Icon의 이름 */
export function EmptyState({ icon, text, positive }: { icon: string; text: string; positive?: boolean }) {
  return (
    <div style={{ padding: '32px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
      <Icon name={icon} size={20} color={positive ? 'var(--success)' : undefined} style={{ display: 'block', margin: '0 auto 8px' }} />
      <div style={{ fontSize: 13, lineHeight: '20px' }}>{text}</div>
    </div>
  );
}

export function Divider() {
  return <div style={{ height: 1, background: 'var(--border)', margin: '12px 0' }} />;
}

/** 불러오기에 실패했을 때. 빈 목록(EmptyState)과 구분해야 자료가 없는 것으로 오해하지 않는다 */
export function LoadError({ what, message, onRetry }: { what: string; message?: string; onRetry: () => void }) {
  return (
    <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 12, padding: 24, fontSize: 13, color: 'var(--danger)' }}>
      {what} 불러오지 못했습니다{message ? `: ${message}` : ''}
      <Button size="sm" variant="secondary" onClick={onRetry}><Icon name="refresh" /> 다시 시도</Button>
    </div>
  );
}
