'use client';

// 설계 점검 칸: 팔레트 자리에 열어 두고, 항목을 눌러 그 자리로 가서 고친다. 고치면 목록에서 바로 사라진다.
// 계산은 lib/aa/design-check.ts. '확인함' 표시는 이 브라우저에만 남는다 — 모델과 저장 상태를 바꾸지 않는다.
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/Icon';
import { StatusText } from '@/components/StatusBadge';
import { CHECK_RULES, designChecks, type CheckItem, type CheckLevel } from '@/lib/aa/design-check';
import { useStudio } from '@/lib/aa/studio-store';
import { RUN_LAYERS } from './LayerStrip';
import type { InspectorEdits } from './SchemaForm';

export const LEVEL: Record<CheckLevel, { label: string; color: string }> = {
  risk: { label: '위험', color: 'var(--warning)' },
  blank: { label: '미기재', color: 'var(--text-muted)' },
};
const PAGE = 20;
const KEY = (projectId: string) => `aa:checked:${projectId}`;

function readChecked(projectId: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY(projectId)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((v) => typeof v === 'string') : [];
  } catch { return []; }
}

export default function DesignCheckPanel({ projectId, baseViewId, edits, onClose }: { projectId: string; baseViewId: string | null; edits: InspectorEdits; onClose: () => void }) {
  const router = useRouter();
  const live = useStudio((s) => s.model);
  const model = useDeferredValue(live);   // 끌어 옮기는 동안에는 캔버스가 먼저다
  const requirements = useStudio((s) => s.requirements);
  const requirementsError = useStudio((s) => s.requirementsError);
  const placementWarnings = useStudio((s) => s.placementWarnings);
  const [loaded, setLoaded] = useState(false);
  const [checked, setChecked] = useState<string[]>(() => readChecked(projectId));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());   // 끝까지 펼친 묶음

  // 요구사항은 다른 화면에서 바뀌므로 열 때마다 다시 읽는다
  useEffect(() => {
    let alive = true;
    void useStudio.getState().loadRequirements().then(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [projectId]);

  const ready = loaded && !requirementsError;
  const items = useMemo(() => (model ? designChecks(model, { layers: RUN_LAYERS, baseViewId, requirements: ready ? requirements : null, placementWarnings }) : []), [model, baseViewId, ready, requirements, placementWarnings]);
  const done = useMemo(() => new Set(checked), [checked]);
  const left = items.filter((i) => !done.has(i.id)), hidden = items.filter((i) => done.has(i.id));
  const count = (level: CheckLevel) => left.filter((i) => i.level === level).length;

  const mark = (id: string, on: boolean) => {
    // 다른 탭에서 바꾼 표시를 덮지 않도록 저장된 값에서 고친다
    const next = on ? [...new Set([...readChecked(projectId), id])] : readChecked(projectId).filter((v) => v !== id);
    setChecked(next);
    try { localStorage.setItem(KEY(projectId), JSON.stringify(next)); } catch { /* 저장하지 못해도 화면에는 적용한다 */ }
  };
  const go = (item: CheckItem) => {
    const t = item.target;
    if (!t) return;
    edits.flush();
    if (t.kind === 'node') useStudio.getState().focusNode(t.viewId, t.nodeId);
    else if (t.kind === 'relation') useStudio.getState().focusRelation(t.relationId);
    else router.push(`/aa/projects/${projectId}/requirements`);
  };

  const row = (item: CheckItem) => (
    <li key={item.id} data-testid="aa-check-item" data-rule={item.rule} data-level={item.level} style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
      <button type="button" className="ui-nav" disabled={!item.target} onClick={() => go(item)}
        style={{ flex: 1, minWidth: 0, height: 'auto', padding: 8, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2, textAlign: 'left', whiteSpace: 'normal', cursor: item.target ? 'pointer' : 'default' }}>
        <span style={{ display: 'flex', gap: 8, alignItems: 'baseline', justifyContent: 'space-between' }}>
          <b style={{ fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{item.title}</b>
          <span style={{ flexShrink: 0, fontSize: 12 }}><StatusText {...LEVEL[item.level]} /></span>
        </span>
        <span style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{item.message}</span>
      </button>
      <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" onClick={() => mark(item.id, !done.has(item.id))}
        aria-label={`${item.title} ${done.has(item.id) ? '다시 보기' : '확인함으로 표시'}`} title={done.has(item.id) ? '목록에 다시 보이기' : '확인함: 문제가 아니면 목록에서 뺍니다 (이 브라우저에만)'}>
        <Icon name={done.has(item.id) ? 'undo' : 'check'} />
      </button>
    </li>
  );
  const list = { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 } as const;

  return (
    <section aria-label="설계 점검" data-testid="aa-check-panel" style={{ width: 340, flexShrink: 0, boxSizing: 'border-box', borderRight: '1px solid var(--border)', background: 'var(--bg)', padding: 12, overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <b style={{ fontSize: 14 }}>설계 점검</b>
        <span role="status" data-testid="aa-check-count" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>위험 {count('risk')} · 미기재 {count('blank')}</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={onClose}>닫기</button>
      </div>
      <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.6, color: 'var(--text-muted)' }}>
        설계에 적은 값만 봅니다. 저장이나 발행을 막지 않으며, 여기에 없다고 안전하다는 뜻은 아닙니다.
      </p>

      {CHECK_RULES.map((rule) => {
        const all = left.filter((i) => i.rule === rule.key);
        const shown = open.has(rule.key) ? all : all.slice(0, PAGE);
        return (
          <div key={rule.key} style={{ marginTop: 16 }}>
            <h3 title={rule.hint} style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{rule.label} {all.length > 0 && all.length}</h3>
            {all.length > 0 && <p style={{ margin: '2px 0 4px', fontSize: 12, lineHeight: 1.5, color: 'var(--text-muted)' }}>{rule.hint}</p>}
            {rule.key === 'requirement' && !ready ? (
              <div style={{ marginTop: 4, fontSize: 12, color: requirementsError ? 'var(--danger)' : 'var(--text-muted)' }}>
                {requirementsError && loaded
                  ? <span role="alert">요구사항을 불러오지 못해 점검하지 못했습니다. <button type="button" className="ui-link" onClick={() => void useStudio.getState().loadRequirements()}>다시 시도</button></span>
                  : '요구사항을 불러오는 중…'}
              </div>
            ) : all.length ? <ul style={list}>{shown.map(row)}</ul> : <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>찾은 것 없음</div>}
            {all.length > shown.length && <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setOpen(new Set([...open, rule.key]))}>{all.length - shown.length}개 더 보기</button>}
          </div>
        );
      })}

      {hidden.length > 0 && (
        <details style={{ marginTop: 20, borderTop: '1px solid var(--border)', paddingTop: 12 }} data-testid="aa-check-done">
          <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-secondary)' }}>확인함 {hidden.length}</summary>
          <ul style={list}>{hidden.map(row)}</ul>
        </details>
      )}
    </section>
  );
}
