'use client';

// 장애 영향 칸: 팔레트 자리에 열리고, 항목을 누르면 그 자리로 간다. 관계의 실패 시 동작을 고치면 바로 다시 계산된다.
// 계산은 lib/aa/failure-impact.ts. 저장하지 않는다.
import { StatusText } from '@/components/StatusBadge';
import { IMPACT_LEVELS, type FailureImpact } from '@/lib/aa/failure-impact';
import { useStudio } from '@/lib/aa/studio-store';
import type { InspectorEdits } from './SchemaForm';

const small = { margin: 0, fontSize: 12, lineHeight: 1.6 } as const;

export default function FailureImpactPanel({ impact, edits }: { impact: FailureImpact; edits: InspectorEdits }) {
  const go = (action: () => void) => { edits.flush(); action(); };
  const origin = useStudio((s) => s.impactOrigin);
  return (
    <section aria-label="장애 영향" data-testid="aa-impact-panel" style={{ width: 340, flexShrink: 0, boxSizing: 'border-box', borderRight: '1px solid var(--border)', background: 'var(--bg)', padding: 12, overflowY: 'auto', overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <b style={{ flex: 1, fontSize: 14 }}>장애 영향</b>
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" data-testid="aa-impact-close" onClick={() => useStudio.getState().showImpact(null)}>닫기</button>
      </div>
      <p style={{ ...small, marginTop: 6 }}>
        <button type="button" className="ui-link" onClick={() => origin && go(() => useStudio.getState().focusNode(origin.viewId, origin.nodeId))}>{impact.origin.name}</button> 하나가 멈췄다고 가정합니다.
      </p>
      <p style={{ ...small, color: 'var(--text-muted)' }}>그린 관계로 계산한 결과이며 실제 장애 시험이 아닙니다.</p>
      {impact.notes.map((note) => <p key={note} style={{ ...small, marginTop: 4, color: 'var(--text-secondary)' }}>{note}</p>)}

      {!impact.rows.length && <p data-testid="aa-impact-none" style={{ ...small, marginTop: 16, color: 'var(--text-secondary)' }}>영향받는 다른 컴포넌트를 찾지 못했습니다. 이 노드로 들어오는 관계가 그려져 있는지 확인해 주세요.</p>}
      {IMPACT_LEVELS.map(({ key, label, color }) => {
        const rows = impact.rows.filter((r) => r.level === key);
        return rows.length > 0 && (
          <div key={key} style={{ marginTop: 16 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 600 }}><StatusText label={`${label} ${rows.length}`} color={color} /></h3>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
              {rows.map((r) => (
                <li key={r.componentId} data-testid="aa-impact-item" data-level={r.level}>
                  <button type="button" className="ui-nav" onClick={() => go(() => useStudio.getState().focusNode(r.viewId, r.nodeId))}
                    style={{ width: '100%', height: 'auto', padding: 8, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2, textAlign: 'left', whiteSpace: 'normal' }}>
                    <b style={{ fontWeight: 600, color: 'var(--text)' }}>{r.name}</b>
                    <span style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{r.reason}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {impact.flows.length > 0 && (
        <div style={{ marginTop: 16 }} data-testid="aa-impact-flows">
          <h3 style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>멈춘 컴포넌트가 나오는 흐름 {impact.flows.length}</h3>
          {impact.flows.map((f) => <div key={f.id} style={small}><button type="button" className="ui-link" onClick={() => go(() => useStudio.getState().openFlows(f.id))}>{f.name}</button></div>)}
        </div>
      )}
    </section>
  );
}
