import { CONTENT_STATUS, ContentStatus } from './StatusBadge';
import Icon from './Icon';
import { nextStatuses } from '@/lib/content-status';

const STEPS: ContentStatus[] = ['idea', 'planned', 'designed', 'ready_dev', 'in_dev', 'deployed'];

// 누를 수 없는 단계. 크기는 ui-btn ui-btn-sm과 같게 둔다
const stepStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, boxSizing: 'border-box', height: 32, padding: '0 10px',
  border: '1px solid transparent', borderRadius: 8, color: 'var(--text-secondary)',
  fontSize: 13, lineHeight: '20px', fontWeight: 500, whiteSpace: 'nowrap',
};

/** 파이프라인 단계. 지금 상태에서 바꿀 수 있는 단계만 버튼이고 나머지는 글자다. archived는 단계에 없다 */
export function PipelineStepperFull({ current, onTransition, transitioning }: {
  current: ContentStatus;
  onTransition?: (status: ContentStatus) => void;
  transitioning?: boolean;
}) {
  const currentIdx = STEPS.indexOf(current);
  const allowed = onTransition ? nextStatuses(current) : [];
  return (
    <ol aria-label="진행 단계" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, listStyle: 'none', margin: 0, padding: 0 }}>
      {STEPS.map((step, i) => {
        const isDone = i < currentIdx;
        const isActive = i === currentIdx;
        const { label } = CONTENT_STATUS[step];
        const content = (
          <>
            {isDone ? <Icon name="check" size={14} /> : <span aria-hidden="true">{i + 1}</span>}
            {label}
          </>
        );
        return (
          <li key={step} style={{ display: 'flex', alignItems: 'center', gap: 8, flex: i < STEPS.length - 1 ? 1 : 'none' }}>
            {allowed.includes(step) ? (
              <button type="button" className="ui-btn ui-btn-sm" disabled={transitioning}
                title={`'${label}'(으)로 바꾸기`} onClick={() => onTransition?.(step)}>
                {content}
              </button>
            ) : (
              <span aria-current={isActive ? 'step' : undefined} style={isActive ? { ...stepStyle, border: '1px solid var(--text)', color: 'var(--text)', fontWeight: 600 } : stepStyle}>
                {content}
              </span>
            )}
            {i < STEPS.length - 1 && <span aria-hidden="true" style={{ flex: 1, minWidth: 8, height: 1, background: isDone ? 'var(--border-strong)' : 'var(--border)' }} />}
          </li>
        );
      })}
    </ol>
  );
}
