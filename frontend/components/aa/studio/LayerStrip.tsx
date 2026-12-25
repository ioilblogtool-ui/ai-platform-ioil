'use client';

// 레이어 띠: 고른 컴포넌트가 Logical·Deployment·AWS·K8s·API Flow의 어디에 있는지 한 줄로 보여 준다.
// 칸을 누르면 그 노드나 흐름으로 간다. 탭을 옮겨도 남는다 (studio-store의 linkedIds).
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { flowsWith, layerCoverage, layerSpots, needsRunLocation, type RunLayer } from '@/lib/aa/layer-links';
import { useStudio } from '@/lib/aa/studio-store';

export const RUN_LAYERS: readonly RunLayer[] = process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false' ? ['deployment', 'aws', 'kubernetes'] : ['deployment'];
const LAYER_LABEL: Record<RunLayer, string> = { deployment: 'Deployment', aws: 'AWS', kubernetes: 'K8s' };

export default function LayerStrip({ flush, onOpenCoverage }: { flush: () => void; onOpenCoverage: () => void }) {
  const model = useStudio((s) => s.model);
  const linkedIds = useStudio((s) => s.linkedIds);
  const [picked, setPicked] = useState<string | null>(null);
  const coverage = useMemo(() => (model ? layerCoverage(model, RUN_LAYERS) : null), [model]);
  if (!model || !coverage) return null;

  const choices = linkedIds.flatMap((id) => model.components[id] ?? []);
  const component = choices.find((c) => c.id === picked) ?? choices[0];
  const go = (viewId: string, nodeId: string) => { flush(); useStudio.getState().focusNode(viewId, nodeId); };

  let cells: ReactNode = <span style={{ alignSelf: 'center', color: 'var(--text-muted)' }}>컴포넌트를 고르면 레이어마다 어디에 있는지 여기에 보입니다</span>;
  if (component) {
    const spots = layerSpots(model, component.id);
    const flows = flowsWith(model, component.id);
    const logicalNode = model.views.find((v) => v.id === 'view_logical')?.nodes.find((n) => n.componentId === component.id)?.id;
    const own = needsRunLocation(component);
    cells = <>
      <Cell label="Logical" testId="logical">
        {choices.length > 1 && (
          <select className="ui-input" aria-label="볼 컴포넌트" value={component.id} onChange={(e) => setPicked(e.target.value)} style={{ height: 28, padding: '0 6px', fontSize: 12, maxWidth: 160 }}>
            {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {logicalNode
          ? <Go text={choices.length > 1 ? '보기' : component.name} onClick={() => go('view_logical', logicalNode)} />
          : choices.length === 1 && <span>{component.name}</span>}
      </Cell>
      {RUN_LAYERS.map((layer) => {
        const here = spots.filter((spot) => spot.layer === layer);
        const drawn = model.views.some((v) => v.kind === layer);
        return (
          <Cell key={layer} label={LAYER_LABEL[layer]} testId={layer}>
            {here.map((spot) => <Go key={spot.nodeId} text={spot.label} onClick={() => go(spot.viewId, spot.nodeId)} />)}
            {!here.length && (!drawn ? <Quiet>안 씀</Quiet>
              : !own ? <Quiet>외부 시스템</Quiet>
                : spots.length ? <Quiet>없음</Quiet>
                  : <span style={{ color: 'var(--warning)' }}>연결 없음</span>)}
          </Cell>
        );
      })}
      <Cell label="API Flow" testId="flows">
        {flows.map((f) => <Go key={f.id} text={f.name} onClick={() => { flush(); useStudio.getState().openFlows(f.id); }} />)}
        {!flows.length && <Quiet>없음</Quiet>}
      </Cell>
    </>;
  }

  return (
    <div data-testid="aa-layer-strip" style={{ flexShrink: 0, display: 'flex', alignItems: 'stretch', gap: 20, minHeight: 56, boxSizing: 'border-box', padding: '6px 16px', fontSize: 12, borderTop: '1px solid var(--border)', background: 'var(--bg)' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', gap: 20, overflowX: 'auto' }}>{cells}</div>
      <button className="ui-btn ui-btn-sm" style={{ alignSelf: 'center', flexShrink: 0 }} data-testid="aa-coverage-open"
        title="외부 시스템을 뺀 Logical 컴포넌트 중 실행 위치가 연결된 수" onClick={() => { flush(); onOpenCoverage(); }}>
        연결 현황 {coverage.placed}/{coverage.total}
      </button>
    </div>
  );
}

function Cell({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div data-testid={`aa-layer-${testId}`} style={{ flexShrink: 0 }}>
      <div style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 28, whiteSpace: 'nowrap' }}>{children}</div>
    </div>
  );
}

const goStyle: CSSProperties = { display: 'block', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' };
const Go = ({ text, onClick }: { text: string; onClick: () => void }) => <button className="ui-link" style={goStyle} title={text} onClick={onClick}>{text}</button>;
const Quiet = ({ children }: { children: ReactNode }) => <span style={{ color: 'var(--text-muted)' }}>{children}</span>;
