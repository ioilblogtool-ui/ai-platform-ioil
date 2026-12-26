'use client';

// Content Ops·AA·Casebook이 함께 쓰는 왼쪽 메뉴. 접으면 아이콘만 남는다.
// 좁은 화면(720px 이하)에서는 위쪽 바의 버튼으로 여는 서랍이 된다 (모양은 globals.css의 ui-shell·ui-sidebar)
import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { useDrawer } from '@/hooks/useDrawer';
import Icon from './Icon';
import { ServiceBrand, ServiceBrandStacked, SwitchService } from './ServiceNav';

export interface NavItem { icon: string; label: string; href: string }

interface SidebarProps {
  service: string;
  sections: NavItem[][];
  userEmail?: string;
}

export default function Sidebar({ service, sections, userEmail }: SidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const { open, show, close, dismiss, drawer, menuButton } = useDrawer(pathname);
  const itemClass = collapsed ? 'ui-nav ui-nav-icon' : 'ui-nav';

  async function handleLogout() {
    await createClient().auth.signOut();
    router.push('/auth');
  }

  return (
    <>
    <div className="ui-mobilebar">
      <button ref={menuButton} type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label="메뉴 열기" aria-expanded={open} aria-controls="service-menu"
        onClick={() => { setCollapsed(false); show(); }}><Icon name="menu" size={20} /></button>
      <ServiceBrand name={service} />
    </div>
    {open && <div className="ui-backdrop" aria-hidden="true" onClick={close} />}
    <aside ref={drawer} id="service-menu" className="ui-sidebar" data-collapsed={collapsed || undefined} data-open={open || undefined}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <ServiceBrandStacked name={service} compact={collapsed} />
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-sidebar-close" aria-label="메뉴 닫기" onClick={close}><Icon name="x" size={20} /></button>
      </div>
      <nav aria-label={`${service} 메뉴`} style={{ flex: 1, marginTop: 24 }}>
        {sections.map((items, i) => (
          <div key={items[0].href} style={{
            display: 'flex', flexDirection: 'column', gap: 2,
            ...(i > 0 && { borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12 }),
          }}>
            {items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link key={item.href} href={item.href} className={itemClass} aria-current={active ? 'page' : undefined} onClick={dismiss}
                  aria-label={collapsed ? item.label : undefined} title={collapsed ? item.label : undefined}>
                  <Icon name={item.icon} />{!collapsed && item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 24 }}>
        {userEmail && !collapsed && (
          <div title={userEmail} style={{ padding: '0 10px 8px', fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {userEmail}
          </div>
        )}
        <SwitchService compact={collapsed} />
        <button type="button" className={itemClass} onClick={handleLogout} aria-label="로그아웃" title="로그아웃">
          <Icon name="logout" />{!collapsed && '로그아웃'}
        </button>
        <button type="button" className={`${itemClass} ui-sidebar-fold`} onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed}
          aria-label={collapsed ? '메뉴 펴기' : '메뉴 접기'} title={collapsed ? '메뉴 펴기' : '메뉴 접기'}>
          <Icon name="panel-left" />{!collapsed && '메뉴 접기'}
        </button>
      </div>
    </aside>
    </>
  );
}
