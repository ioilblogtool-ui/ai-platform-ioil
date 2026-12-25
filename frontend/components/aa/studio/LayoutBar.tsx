'use client';

// 캔버스 위 막대의 오른쪽: 표현 수준과 자동 정렬.
// 표현 수준과 정렬 방향은 브라우저에만 저장한다 — 바꿔도 Draft가 달라지지 않는다.
import { useCallback, useEffect, useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import Icon from '@/components/Icon';
import type { LayoutDirection } from '@/lib/aa/auto-layout';
import { DETAIL_LEVELS, type DetailLevel } from '@/lib/aa/detail-level';
import { useStudio } from '@/lib/aa/studio-store';
import type { InspectorEdits } from './SchemaForm';

type Prefs = { level: DetailLevel; direction: LayoutDirection };
const KEY = (projectId: string) => `aa:display:${projectId}`;
const DEFAULTS: Prefs = { level: 'detail', direction: 'RIGHT' };

export function useDisplayPrefs(projectId: string | null | undefined) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  useEffect(() => {
    if (!projectId) return;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY(projectId)) ?? 'null');
      setPrefs({
        level: DETAIL_LEVELS.some((l) => l.key === saved?.level) ? saved.level : DEFAULTS.level,
        direction: saved?.direction === 'DOWN' ? 'DOWN' : 'RIGHT',
      });
    } catch { setPrefs(DEFAULTS); }
  }, [projectId]);
  const update = useCallback((next: Partial<Prefs>) => setPrefs((cur) => {
    const merged = { ...cur, ...next };
    try { if (projectId) localStorage.setItem(KEY(projectId), JSON.stringify(merged)); } catch { /* 저장하지 못해도 화면에는 적용한다 */ }
    return merged;
  }), [projectId]);
  return { ...prefs, update };
}

export default function LayoutBar({ prefs, edits }: { prefs: ReturnType<typeof useDisplayPrefs>; edits: InspectorEdits }) {
  const { getNodes, fitView } = useReactFlow();
  const aligning = useStudio((s) => s.aligning);
  const selected = useStudio((s) => s.selectedNodeIds.length);
  const empty = useStudio((s) => !s.model?.views.find((v) => v.id === s.viewId)?.nodes.length);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const align = async (scope: 'all' | 'selection') => {
    edits.flush();
    setMessage(null);
    // 상자(컨테이너·그룹)는 정렬이 크기를 정하므로 잰 값을 넘기지 않는다
    const measured = new Map(getNodes().flatMap((n) => (
      (n.type === 'component' || n.type === 'note') && n.measured?.width && n.measured.height ? [[n.id, { width: n.measured.width, height: n.measured.height }] as const] : [])));
    const result = await useStudio.getState().alignView(prefs.direction, scope, measured);
    if (result.status === 'done') {
      setMessage({ text: '정렬했습니다. 되돌리기 한 번으로 이전 배치로 돌아갑니다.', failed: false });
      if (scope === 'all') setTimeout(() => void fitView({ maxZoom: 1, duration: 250 }), 60);
    } else if (result.status === 'same') setMessage({ text: '이미 정렬되어 있습니다.', failed: false });
    else setMessage({ text: result.message, failed: true });
  };

  return (
      <div style={{ position: 'relative', marginLeft: 'auto' }}>
        <div data-testid="aa-layout-bar" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div role="group" aria-label="표현 수준" style={{ display: 'flex', gap: 2 }}>
            {DETAIL_LEVELS.map((l) => (
              <button key={l.key} aria-pressed={prefs.level === l.key} title={l.hint} data-testid={`aa-level-${l.key}`}
                className={`ui-btn ui-btn-sm ${prefs.level === l.key ? '' : 'ui-btn-ghost'}`} onClick={() => prefs.update({ level: l.key })}>{l.label}</button>
            ))}
          </div>
          <span aria-hidden="true" style={{ width: 1, height: 20, background: 'var(--border)' }} />
          <select aria-label="정렬 방향" data-testid="aa-align-direction" value={prefs.direction} onChange={(e) => prefs.update({ direction: e.target.value as LayoutDirection })}
            style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)', borderRadius: 6, padding: '4px 6px', fontSize: 12 }}>
            <option value="RIGHT">왼쪽 → 오른쪽</option>
            <option value="DOWN">위 → 아래</option>
          </select>
          <button className="ui-btn ui-btn-sm" data-testid="aa-align-all" disabled={aligning || empty} onClick={() => void align('all')} title="이 View 전체를 다시 배치합니다">
            <Icon name="grid" size={14} /> {aligning ? '정렬 중…' : '전체 정렬'}
          </button>
          <button className="ui-btn ui-btn-sm" data-testid="aa-align-selection" disabled={aligning || !selected} onClick={() => void align('selection')}
            title="고른 항목만 정렬합니다. 상자 하나를 고르면 그 안쪽을 정렬합니다">선택 정렬</button>
        </div>
        {message && <div role={message.failed ? 'alert' : 'status'} data-testid="aa-align-message" style={{
          position: 'absolute', top: 'calc(100% + 12px)', right: 0, zIndex: 6, width: 'max-content', maxWidth: 420, padding: '6px 10px', borderRadius: 8, fontSize: 12, background: 'var(--surface)', border: '1px solid var(--border)',
          color: message.failed ? 'var(--warning)' : 'var(--text-secondary)',
        }}>{message.text}</div>}
      </div>
  );
}
