import { CONTENT_STATUS, ContentStatus } from './StatusBadge';
import Icon from './Icon';

const STEPS: ContentStatus[] = ['idea', 'planned', 'designed', 'ready_dev', 'in_dev', 'deployed'];

/** 파이프라인 단계. 현재 단계를 뺀 나머지를 누르면 그 상태로 바꾼다. archived는 단계에 없다 */
export function PipelineStepperFull({ current, onTransition, transitioning }: {
  current: ContentStatus;
  onTransition?: (status: ContentStatus) => void;
  transitioning?: boolean;
}) {
  const currentIdx = STEPS.indexOf(current);
  return (
    <ol aria-label="진행 단계" style={{ display: 'flex', alignItems: 'center', gap: 8, listStyle: 'none', margin: 0, padding: 0 }}>
      {STEPS.map((step, i) => {
        const isDone = i < currentIdx;
        const isActive = i === currentIdx;
        const { label } = CONTENT_STATUS[step];
        return (
          <li key={step} style={{ display: 'flex', alignItems: 'center', gap: 8, flex: i < STEPS.length - 1 ? 1 : 'none' }}>
            <button
              type="button"
              className={`ui-btn ui-btn-sm ${isActive ? '' : 'ui-btn-ghost'}`}
              aria-current={isActive ? 'step' : undefined}
              aria-disabled={isActive || !onTransition || undefined}
              disabled={transitioning}
              title={isActive ? '현재 단계' : `'${label}'(으)로 바꾸기`}
              onClick={() => { if (!isActive) onTransition?.(step); }}
              style={isActive ? { borderColor: 'var(--text)', fontWeight: 600, cursor: 'default' } : undefined}
            >
              {isDone ? <Icon name="check" size={14} /> : <span aria-hidden="true">{i + 1}</span>}
              {label}
            </button>
            {i < STEPS.length - 1 && <span aria-hidden="true" style={{ flex: 1, minWidth: 8, height: 1, background: isDone ? 'var(--border-strong)' : 'var(--border)' }} />}
          </li>
        );
      })}
    </ol>
  );
}
