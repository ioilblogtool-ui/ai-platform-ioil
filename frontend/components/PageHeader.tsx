import Link from 'next/link';

interface Breadcrumb { label: string; href?: string }

interface PageHeaderProps {
  title: string;
  breadcrumbs?: Breadcrumb[];
  actions?: React.ReactNode;
  badge?: string;
}

export default function PageHeader({ title, breadcrumbs, actions, badge }: PageHeaderProps) {
  return (
    <header style={{
      minHeight: 72, flexShrink: 0, boxSizing: 'border-box', padding: '12px 32px', background: 'var(--bg)',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16,
    }}>
      <div style={{ minWidth: 0 }}>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label="현재 위치" style={{ display: 'flex', gap: 6, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>
            {breadcrumbs.map((b, i) => (
              <span key={i} style={{ display: 'flex', gap: 6 }}>
                {i > 0 && <span aria-hidden="true">/</span>}
                {b.href ? <Link href={b.href} className="ui-link" style={{ fontSize: 12, lineHeight: '16px' }}>{b.label}</Link> : b.label}
              </span>
            ))}
          </nav>
        )}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h1>
          {badge && <span style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{badge}</span>}
        </div>
      </div>
      {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>{actions}</div>}
    </header>
  );
}
