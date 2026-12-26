// 네 서비스가 함께 쓰는 로고 줄과 [서비스 전환]
import Link from 'next/link';
import Brand, { BrandMark } from './Brand';
import Icon from './Icon';

/** 서비스 이름 앞의 작은 사각형. 서비스 색은 data-service가 정한다 */
export function ServiceName({ name }: { name: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, background: 'var(--accent)', flex: 'none' }} />
      {name}
    </span>
  );
}

/** 가로 상단바용: 로고 | 서비스 이름 */
export function ServiceBrand({ name }: { name: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 'none' }}>
      <Brand />
      <span aria-hidden="true" style={{ width: 1, height: 20, background: 'var(--border)' }} />
      <ServiceName name={name} />
    </div>
  );
}

/** 세로 사이드바용 */
export function ServiceBrandStacked({ name, compact }: { name: string; compact?: boolean }) {
  if (compact) return <div title={`AI Platform ${name}`} style={{ display: 'grid', placeItems: 'center', height: 40 }}><BrandMark /></div>;
  return (
    <div style={{ padding: '0 10px' }}>
      <Brand />
      <div style={{ marginTop: 8, paddingLeft: 6 }}><ServiceName name={name} /></div>
    </div>
  );
}

export function SwitchService({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <Link href="/portal" className={className ?? (compact ? 'ui-nav ui-nav-icon' : 'ui-nav')} aria-label="서비스 전환" title="서비스 전환">
      <Icon name="swap" />{!compact && <span>서비스 전환</span>}
    </Link>
  );
}
