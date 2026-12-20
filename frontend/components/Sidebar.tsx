'use client';

// Content Ops·AA·Casebook·채팅이 함께 쓰는 왼쪽 메뉴. 접으면 아이콘만 남는다
import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import Icon from './Icon';
import { ServiceBrandStacked, SwitchService } from './ServiceNav';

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
  const itemClass = collapsed ? 'ui-nav ui-nav-icon' : 'ui-nav';

  async function handleLogout() {
    await createClient().auth.signOut();
    router.push('/auth');
  }

  return (
    <aside style={{
      width: collapsed ? 64 : 240, flexShrink: 0, boxSizing: 'border-box', height: '100vh', position: 'sticky', top: 0,
      background: 'var(--bg)', borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column',
      padding: '20px 12px 16px', overflow: 'hidden auto',
    }}>
      <ServiceBrandStacked name={service} compact={collapsed} />
      <nav aria-label={`${service} 메뉴`} style={{ flex: 1, marginTop: 24 }}>
        {sections.map((items, i) => (
          <div key={items[0].href} style={{
            display: 'flex', flexDirection: 'column', gap: 2,
            ...(i > 0 && { borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12 }),
          }}>
            {items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link key={item.href} href={item.href} className={itemClass} aria-current={active ? 'page' : undefined}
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
        <button type="button" className={itemClass} onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed}
          aria-label={collapsed ? '메뉴 펴기' : '메뉴 접기'} title={collapsed ? '메뉴 펴기' : '메뉴 접기'}>
          <Icon name="panel-left" />{!collapsed && '메뉴 접기'}
        </button>
      </div>
    </aside>
  );
}
