'use client';

// Ctrl+K 찾기 창. 목록과 순서는 lib/aa/quick-find.ts가 정하고, 고르면 부모가 옮겨 간다.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import type { ArchitectureModel, TypeRegistry } from '@/lib/aa/architecture-types';
import { findQuick, quickItems, QUICK_LABEL, type QuickAction, type QuickItem, type QuickKind } from '@/lib/aa/quick-find';
import { typeMeta } from './palette-meta';

const INFRA = process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false';
const ICON: Record<QuickKind, string> = { component: 'component', view: 'layers', flow: 'branch', action: 'zap', relation: 'arrow-right', note: 'note' };

export default function QuickFind({ model, viewId, registry, actions, onPick, onClose }: {
  model: ArchitectureModel; viewId: string; registry: TypeRegistry | null; actions: QuickAction[]; onPick: (item: QuickItem) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const items = useMemo(() => quickItems(model, viewId, { registry, actions, infra: INFRA }), [model, viewId, registry, actions]);
  const found = useMemo(() => findQuick(items, query), [items, query]);
  const at = Math.min(active, Math.max(0, found.items.length - 1));

  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at, found]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // 한글을 조합하는 중의 Enter는 글자를 확정하는 키다
    if (e.nativeEvent.isComposing) return;
    const n = found.items.length;
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown' && n) { e.preventDefault(); setActive((at + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setActive((at + n - 1) % n); }
    else if (e.key === 'Enter' && found.items[at]) { e.preventDefault(); onPick(found.items[at]); }
    else if (e.key === 'Tab') e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: '12vh', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="찾기" data-testid="aa-quick-find" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}
        style={{ width: 'min(640px, 92vw)', maxHeight: '70vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <input autoFocus className="ui-input" role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={found.items.length ? `${id}-${at}` : undefined}
            aria-label="찾을 이름" placeholder="컴포넌트, 기술, 연결, 화면, 기능 찾기" value={query} data-testid="aa-quick-input" spellCheck={false}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
        </div>
        <div ref={list} id={`${id}-list`} role="listbox" aria-label="찾은 결과" style={{ overflowY: 'auto', padding: 8 }}>
          {found.items.map((item, i) => (
            <div key={item.key} id={`${id}-${i}`} role="option" aria-selected={i === at} data-testid="aa-quick-item" data-kind={item.kind} className="ui-option"
              onMouseMove={() => { if (i !== at) setActive(i); }} onClick={() => onPick(item)}>
              <Icon name={item.componentType ? typeMeta(item.componentType, registry).icon : ICON[item.kind]} color="var(--text-secondary)" />
              <span style={{ minWidth: 0, flex: 1 }}>
                <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.hint}</span>
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{QUICK_LABEL[item.kind]}</span>
            </div>
          ))}
          {!found.items.length && <div role="status" style={{ padding: 16, color: 'var(--text-secondary)' }}>“{query.trim()}”와 맞는 것이 없습니다</div>}
        </div>
        <div style={{ padding: '8px 16px', borderTop: '1px solid var(--border)', fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 12 }}>
          <span style={{ flex: 1 }}>위아래 키로 고르고 Enter로 이동 · Esc 닫기</span>
          {found.total > found.items.length && <span>{found.total.toLocaleString()}개 중 {found.items.length}개 표시</span>}
        </div>
      </div>
    </div>
  );
}
