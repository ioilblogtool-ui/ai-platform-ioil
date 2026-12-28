'use client';

// 연결 현황표: Logical 컴포넌트마다 어느 실행 구성에 연결되어 있고 어떤 API Flow에 나오는지.
import { useEffect, useMemo, type CSSProperties } from 'react';
import Button from '@/components/Button';
import { layerCoverage } from '@/lib/aa/layer-links';
import { useStudio } from '@/lib/aa/studio-store';
import { RUN_LAYERS } from './LayerStrip';

export default function LayerCoverageModal({ onClose, onDraft }: { onClose: () => void; onDraft: () => void }) {
  const model = useStudio((s) => s.model);
  const coverage = useMemo(() => (model ? layerCoverage(model, RUN_LAYERS) : null), [model]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!model || !coverage) return null;
  const { plans, rows, total, placed } = coverage;
  const goNode = (viewId: string, nodeId: string) => { onClose(); useStudio.getState().focusNode(viewId, nodeId); };
  const logical = model.views.find((v) => v.id === 'view_logical');

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="연결 현황" data-testid="aa-coverage-dialog" onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(1040px, 94vw)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 16 }}>연결 현황</b>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>실행 위치가 연결된 컴포넌트 {placed}/{total} · 외부 시스템 제외</span>
          <span style={{ flex: 1 }} />
          {placed < total && <Button variant="secondary" onClick={onDraft} data-testid="aa-coverage-draft">초안 만들기</Button>}
          <Button variant="ghost" onClick={onClose} autoFocus>닫기</Button>
        </div>
        <div style={{ overflow: 'auto', padding: '0 20px 16px' }}>
          {!rows.length ? <p style={{ color: 'var(--text-muted)' }}>Logical에 컴포넌트가 없습니다.</p> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th scope="col" style={head}>Logical</th>
                  {plans.map((p) => <th key={p.key} scope="col" style={head}>{p.label}<div style={{ fontWeight: 400, color: 'var(--text-muted)' }}>{p.done}/{total}</div></th>)}
                  {!plans.length && <th scope="col" style={head}>실행 위치</th>}
                  <th scope="col" style={head}>API Flow</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const node = logical?.nodes.find((n) => n.componentId === row.id);
                  return (
                    <tr key={row.id} data-testid="aa-coverage-row">
                      <th scope="row" style={{ ...cell, fontWeight: 400 }}>{node ? <Go text={row.name} onClick={() => goNode('view_logical', node.id)} /> : row.name}</th>
                      {row.spots.map((spots, i) => (
                        <td key={plans[i].key} style={cell}>
                          {spots.map((s) => <div key={s.nodeId}><Go text={s.label} onClick={() => goNode(s.viewId, s.nodeId)} /></div>)}
                          {!spots.length && (row.external ? <span style={{ color: 'var(--text-muted)' }}>외부 시스템</span> : <span style={{ color: 'var(--warning)' }}>연결 없음</span>)}
                        </td>
                      ))}
                      {!plans.length && <td style={{ ...cell, color: 'var(--text-muted)' }}>{row.external ? '외부 시스템' : '배치안을 아직 만들지 않았습니다'}</td>}
                      <td style={cell}>
                        {row.flows.map((f) => <div key={f.id}><Go text={f.name} onClick={() => { onClose(); useStudio.getState().openFlows(f.id); }} /></div>)}
                        {!row.flows.length && <span style={{ color: 'var(--text-muted)' }}>없음</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {rows.length > 0 && <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            연결하려면 배치안에서 Process·Managed DB·EC2·ALB·RDS·S3·K8s Deployment를 고르고 오른쪽 “구현 대상”에서 Logical 컴포넌트를 체크하세요.
          </p>}
        </div>
      </div>
    </div>
  );
}

const cell: CSSProperties = { padding: '8px 12px 8px 0', textAlign: 'left', verticalAlign: 'top', borderBottom: '1px solid var(--border)', overflowWrap: 'anywhere' };
const head: CSSProperties = { ...cell, position: 'sticky', top: 0, background: 'var(--surface)', paddingTop: 12, fontSize: 12, fontWeight: 600 };
const Go = ({ text, onClick }: { text: string; onClick: () => void }) => (
  <button className="ui-link" style={{ textAlign: 'left' }} onClick={onClick}>{text}</button>
);
