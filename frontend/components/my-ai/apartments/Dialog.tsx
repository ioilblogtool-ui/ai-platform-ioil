'use client';

import { useEffect, useId, useRef } from 'react';
import Icon from '@/components/Icon';

export default function Dialog({ title, onClose, children, footer, width = 520 }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode; width?: number }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus(); };
  }, []);
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--overlay)' }}>
      <div ref={box} className="ui-dialog" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        style={{ boxSizing: 'border-box', width, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', padding: 24, borderRadius: 12, background: 'var(--surface)', boxShadow: 'var(--shadow)', outline: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 id={id} style={{ margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>{title}</h2>
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label="닫기" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>{footer}</div>
      </div>
    </div>
  );
}
