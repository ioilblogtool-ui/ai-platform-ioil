'use client';

// 대안 비교표. 위쪽은 설계에서 계산한 값(고칠 수 없음), 아래쪽은 사람이 적는 값. onChange가 없으면 읽기 전용이다.
import type { CSSProperties, ReactNode } from 'react';
import Icon from '@/components/Icon';
import type { DecisionOption } from '@/lib/aa/architecture-types';
import { DECISION_LIMITS, factRows } from '@/lib/aa/compare-plans';
import { EFFORT_LABEL } from '@/lib/aa/decision-format';

const cell: CSSProperties = { padding: '10px 12px', borderBottom: '1px solid var(--border)', verticalAlign: 'top', textAlign: 'left', fontSize: 13, lineHeight: '20px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const head: CSSProperties = { ...cell, width: 128, color: 'var(--text-secondary)', fontWeight: 400, whiteSpace: 'normal' };
const section: CSSProperties = { ...cell, padding: '14px 12px 6px', fontSize: 12, fontWeight: 600, color: 'var(--text)' };

export default function CompareTable({ options, onChange, onRemove }: {
  options: DecisionOption[];
  onChange?: (index: number, patch: Partial<DecisionOption>) => void;
  onRemove?: (index: number) => void;
}) {
  const facts = factRows(options);
  const row = (label: string, value: (o: DecisionOption, i: number) => ReactNode) => (
    <tr key={label}><th scope="row" style={head}>{label}</th>{options.map((o, i) => <td key={i} style={cell}>{value(o, i)}</td>)}</tr>
  );
  const text = (label: string, key: 'cost' | 'pros' | 'cons', limit: number) => row(label, (o, i) => !onChange ? o[key] || '–'
    : key === 'cost'
      ? <input className="ui-input" style={{ width: '100%' }} aria-label={`${o.name || `대안 ${i + 1}`} ${label}`} maxLength={limit} value={o[key]} onChange={(e) => onChange(i, { [key]: e.target.value })} />
      : <textarea className="ui-input" rows={3} style={{ width: '100%', height: 'auto', padding: '8px 10px', resize: 'vertical' }} aria-label={`${o.name || `대안 ${i + 1}`} ${label}`} maxLength={limit} value={o[key]} onChange={(e) => onChange(i, { [key]: e.target.value })} />);

  return (
    <div style={{ overflowX: 'auto' }} data-testid="aa-compare-table">
      <table style={{ width: '100%', minWidth: 160 + options.length * 220, borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <thead>
          <tr>
            <th scope="col" style={head}>대안</th>
            {options.map((o, i) => (
              <th key={i} scope="col" style={{ ...cell, fontWeight: 600 }} data-testid="aa-compare-option">
                {onChange ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="ui-input" style={{ flex: 1, minWidth: 0 }} aria-label={`대안 ${i + 1} 이름`} maxLength={DECISION_LIMITS.name} placeholder="예: 현행 유지" value={o.name} onChange={(e) => onChange(i, { name: e.target.value })} />
                      <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`${o.name || `대안 ${i + 1}`} 빼기`} title="비교에서 빼기" onClick={() => onRemove?.(i)}><Icon name="x" /></button>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 400, cursor: 'pointer' }}>
                      <input type="radio" name="aa-chosen-option" checked={o.chosen} onChange={() => onChange(i, { chosen: true })} /> 이 안을 고름
                    </label>
                  </div>
                ) : <>{o.name}{o.chosen && <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--success)' }}><Icon name="check" size={12} /> 고른 안</div>}</>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {facts.length > 0 && <tr><td colSpan={options.length + 1} style={section}>설계에서 계산한 값{facts.some((f) => f.same) && <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}> · 모두 같은 항목은 흐리게 표시합니다</span>}</td></tr>}
          {facts.map((f) => (
            <tr key={f.label} data-testid="aa-compare-fact"><th scope="row" style={head}>{f.label}</th>
              {f.values.map((v, i) => <td key={i} style={{ ...cell, color: f.same || !v ? 'var(--text-muted)' : 'var(--text)' }}>{v || '–'}</td>)}</tr>
          ))}
          <tr><td colSpan={options.length + 1} style={section}>직접 적는 값</td></tr>
          {row('전환 난이도', (o, i) => onChange
            ? <select className="ui-input" style={{ width: '100%' }} aria-label={`${o.name || `대안 ${i + 1}`} 전환 난이도`} value={o.effort ?? ''} onChange={(e) => onChange(i, { effort: (e.target.value || null) as DecisionOption['effort'] })}>
                <option value="">정하지 않음</option>
                {Object.entries(EFFORT_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            : o.effort ? EFFORT_LABEL[o.effort] : '–')}
          {text('운영비', 'cost', DECISION_LIMITS.cost)}
          {text('장점', 'pros', DECISION_LIMITS.note)}
          {text('단점', 'cons', DECISION_LIMITS.note)}
        </tbody>
      </table>
    </div>
  );
}
