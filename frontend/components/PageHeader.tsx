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
    <header className="ui-page-header">
      <div style={{ minWidth: 0 }}>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label="현재 위치" className="ui-breadcrumbs">
            {breadcrumbs.map((b, i) => (
              <span key={i} style={{ display: 'flex', gap: 6 }}>
                {i > 0 && <span aria-hidden="true">/</span>}
                {b.href ? <Link href={b.href} className="ui-link" style={{ fontSize: 12, lineHeight: '16px' }}>{b.label}</Link> : b.label}
              </span>
            ))}
          </nav>
        )}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <h1>{title}</h1>
          {badge && <span style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{badge}</span>}
        </div>
      </div>
      {actions && <div className="ui-page-actions">{actions}</div>}
    </header>
  );
}
