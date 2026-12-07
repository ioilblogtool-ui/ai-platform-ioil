'use client';

// Sprint 12 Q3 — 답변 블록 하나로 Finding 만들기 (REV-M4, D-46).
// 대상 컴포넌트는 리뷰의 기준 모델에서 고른다: 버전 리뷰는 그 버전 스냅샷, Draft 리뷰는 revision이 같을 때만 현재 Draft.
// Draft가 바뀌었으면 대상 선택을 잠그고 프로젝트 전체 Finding만 만든다(서버도 409 STALE_BASIS로 막는다).
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import Button from '@/components/Button';
import { AaApiError, createFindings, getDraft, getVersion } from '@/lib/aa/architecture-api';
import type { Component, FindingArea, FindingSeverity, ReviewDetail } from '@/lib/aa/architecture-types';
import {
  AREA_LABEL, FINDING_LIMITS, SEVERITY_COLOR, SEVERITY_LABEL, componentChoices, createErrorText, suggestComponents,
} from '@/lib/aa/finding-format';
import { titleFromExcerpt } from '@/lib/aa/answer-blocks';
import { targetLabel } from '@/lib/aa/review-basis';

type Basis = { state: 'loading' } | { state: 'ready'; components: Record<string, Component> } | { state: 'stale'; current: number } | { state: 'error'; message: string };

const label: CSSProperties = { display: 'block', fontSize: 12, color: 'rgba(255,255,255,0.55)', margin: '12px 0 6px' };
const input: CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: 8, padding: '8px 10px', color: 'rgba(255,255,255,0.9)', fontSize: 13, fontFamily: 'inherit', outline: 'none',
};

export default function FindingModal({ projectId, review, answerId, excerpt, onClose, onCreated }: {
  projectId: string;
  review: ReviewDetail;
  answerId: string;
  /** 답변 블록 원문 (읽기 전용) */
  excerpt: string;
  onClose: () => void;
  onCreated: (code: string) => void;
}) {
  const [title, setTitle] = useState(() => titleFromExcerpt(excerpt, FINDING_LIMITS.title));
  const [area, setArea] = useState<FindingArea>('reliability');
  const [severity, setSeverity] = useState<FindingSeverity>('medium');
  const [rationale, setRationale] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [basis, setBasis] = useState<Basis>({ state: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 기준 모델 불러오기
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (review.target.type === 'version') {
          const v = await getVersion(projectId, review.target.versionId);
          if (cancelled) return;
          setBasis({ state: 'ready', components: v.model.components });
          setSelected(suggestComponents(excerpt, v.model.components));
        } else {
          const d = await getDraft(projectId);
          if (cancelled) return;
          if (d.revision !== review.target.revision) { setBasis({ state: 'stale', current: d.revision }); return; }
          setBasis({ state: 'ready', components: d.model.components });
          setSelected(suggestComponents(excerpt, d.model.components));
        }
      } catch (e) {
        if (!cancelled) setBasis({ state: 'error', message: e instanceof Error ? e.message : '기준 모델을 불러오지 못했습니다.' });
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, review.target, excerpt]);

  const choices = useMemo(() => (basis.state === 'ready' ? componentChoices(basis.components) : []), [basis]);
  const trimmed = title.trim();
  const valid = trimmed.length >= 1 && trimmed.length <= FINDING_LIMITS.title && basis.state !== 'loading';

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const [made] = await createFindings(projectId, review.id, [{
        title: trimmed, area, severity, rationale, recommendation,
        componentIds: basis.state === 'ready' ? selected : [],
        answerId, excerpt,
      }]);
      onCreated(made.code);
    } catch (e) {
      if (e instanceof AaApiError) {
        if (e.code === 'STALE_BASIS') { setBasis({ state: 'stale', current: Number((e.details as { currentRevision?: number })?.currentRevision ?? 0) }); setSelected([]); }
        setError(createErrorText(e.code, e.message));
      } else {
        setError('Finding을 만들지 못했습니다.');
      }
      setBusy(false);
    }
  }

  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="Finding 만들기" data-testid="aa-finding-dialog" onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        style={{ width: 'min(760px, 96vw)', maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: '#111114', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 15 }}>Finding 만들기</b>
          <span style={{ fontSize: 12, color: '#c8a96e' }}>{targetLabel(review)}</span>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={onClose}>닫기</Button>
        </div>

        <div style={{ padding: '4px 20px 16px', overflow: 'auto' }}>
          <label style={label}>발췌 (답변 원문 그대로, 고칠 수 없음)</label>
          <pre data-testid="aa-finding-excerpt" style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.6, padding: 10, borderRadius: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', maxHeight: 160, overflow: 'auto', fontFamily: 'inherit', color: 'rgba(255,255,255,0.75)' }}>{excerpt}</pre>

          <label style={label} htmlFor="aa-finding-title">제목 *</label>
          <input id="aa-finding-title" data-testid="aa-finding-title" autoFocus value={title} maxLength={FINDING_LIMITS.title} onChange={(e) => setTitle(e.target.value)} style={input} />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={label} htmlFor="aa-finding-area">영역</label>
              <select id="aa-finding-area" data-testid="aa-finding-area" value={area} onChange={(e) => setArea(e.target.value as FindingArea)} style={input}>
                {(Object.keys(AREA_LABEL) as FindingArea[]).map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
              </select>
            </div>
            <div>
              <span style={label}>심각도</span>
              <div role="radiogroup" aria-label="심각도" style={{ display: 'flex', gap: 6 }}>
                {(['high', 'medium', 'low'] as FindingSeverity[]).map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={severity === s} data-testid={`aa-finding-severity-${s}`} onClick={() => setSeverity(s)}
                    style={{ flex: 1, padding: '7px 0', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, color: severity === s ? SEVERITY_COLOR[s] : 'rgba(255,255,255,0.7)',
                      background: severity === s ? 'rgba(255,255,255,0.06)' : 'transparent', border: `1px solid ${severity === s ? SEVERITY_COLOR[s] : 'rgba(255,255,255,0.1)'}` }}>
                    {SEVERITY_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <span style={label}>대상 컴포넌트 (없으면 프로젝트 전체)</span>
          {basis.state === 'loading' && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)' }}>기준 모델을 불러오는 중…</div>}
          {basis.state === 'error' && <div role="alert" style={{ fontSize: 12, color: '#f87171' }}>{basis.message}</div>}
          {basis.state === 'stale' && (
            <div role="note" data-testid="aa-finding-stale" style={{ fontSize: 12, color: '#f5a524', lineHeight: 1.6 }}>
              리뷰 이후 Draft가 바뀌어 컴포넌트를 연결할 수 없습니다 — 발행 버전 기준으로 검토하면 연결할 수 있습니다. 이 Finding은 프로젝트 전체로 만듭니다.
            </div>
          )}
          {basis.state === 'ready' && (
            <div data-testid="aa-finding-components" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 150, overflow: 'auto' }}>
              {choices.length === 0 && <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)' }}>기준 모델에 컴포넌트가 없습니다.</span>}
              {choices.map((c) => {
                const on = selected.includes(c.id);
                return (
                  <button key={c.id} type="button" aria-pressed={on} data-testid="aa-finding-component" data-component-id={c.id} onClick={() => toggle(c.id)}
                    title={`${c.type} · ${c.layer}`}
                    style={{ padding: '5px 10px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12,
                      color: on ? '#111' : 'rgba(255,255,255,0.75)', background: on ? '#c8a96e' : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${on ? '#c8a96e' : 'rgba(255,255,255,0.1)'}` }}>
                    {c.name}{c.layer !== 'logical' && <span style={{ opacity: 0.6 }}> · {c.layer}</span>}
                  </button>
                );
              })}
            </div>
          )}

          <label style={label} htmlFor="aa-finding-rationale">근거 (선택)</label>
          <textarea id="aa-finding-rationale" value={rationale} maxLength={FINDING_LIMITS.text} rows={3} onChange={(e) => setRationale(e.target.value)} style={{ ...input, resize: 'vertical' }} />
          <label style={label} htmlFor="aa-finding-recommendation">권고 (선택)</label>
          <textarea id="aa-finding-recommendation" value={recommendation} maxLength={FINDING_LIMITS.text} rows={3} onChange={(e) => setRecommendation(e.target.value)} style={{ ...input, resize: 'vertical' }} />
          {error && <div role="alert" data-testid="aa-finding-error" style={{ marginTop: 12, fontSize: 12.5, color: '#f87171' }}>{error}</div>}
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)' }}>
            {basis.state === 'ready' && selected.length > 0 ? `${selected.length}개 컴포넌트에 연결` : '프로젝트 전체'}
          </span>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={onClose}>취소</Button>
          <Button variant="primary" onClick={submit} disabled={!valid || busy} data-testid="aa-finding-save" style={{ opacity: !valid || busy ? 0.5 : 1 }}>
            {busy ? '만드는 중…' : 'Finding 만들기'}
          </Button>
        </div>
      </div>
    </div>
  );
}
