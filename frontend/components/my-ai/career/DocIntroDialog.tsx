'use client';

import { useState } from 'react';
import { writeCareerIntro } from '@/lib/api';
import type { DocIntro, DocJob, DocKind, DocSettings } from '@/lib/my-ai/career-docs';
import Dialog from '../apartments/Dialog';
import { body, sub } from './shared';

/** AI가 쓴 소개 글을 확인하고 고쳐서 문서에 넣는다. 넣기 전에는 아무 데도 남지 않는다 */
export default function DocIntroDialog({ kind, settings, job, onClose, onPut }: { kind: DocKind; settings: DocSettings; job: DocJob | null; onClose: () => void; onPut: (intro: { summary: string; points: string[] }) => void }) {
  const [intro, setIntro] = useState<DocIntro | null>(null);
  const [summary, setSummary] = useState('');
  const [points, setPoints] = useState<{ text: string; evidence: string[]; on: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const review = kind === 'review';
  const chosen = points.filter((p) => p.on && p.text.trim());

  async function write() {
    setBusy(true); setError('');
    try {
      const { data } = await writeCareerIntro(kind, settings);
      setIntro(data); setSummary(data.summary); setPoints(data.points.map((p) => ({ ...p, on: true })));
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return (
    <Dialog title="AI로 소개 글 쓰기" width={640} onClose={onClose} footer={<>
      <button type="button" className="ui-btn" onClick={onClose}>취소</button>
      <button type="button" className={`ui-btn${intro ? '' : ' ui-btn-primary'}`} disabled={busy} onClick={write}>{busy ? '쓰는 중' : intro ? '다시 쓰기' : 'AI로 쓰기'}</button>
      {intro && <button type="button" className="ui-btn ui-btn-primary" disabled={busy || (!summary.trim() && !chosen.length)} onClick={() => onPut({ summary, points: chosen.map((p) => p.text) })}>글에 넣기</button>}
    </>}>
      <div style={sub}>
        {review ? '고른 기간의 정리한 업무 기록을 AI로 보냅니다. 처음 적은 글과 연봉은 보내지 않습니다.' : '고른 프로젝트의 역할·기술·한 일·성과·의사결정·문제 해결과 자격증 이름을 AI로 보냅니다. 근거·회고·면접 준비는 보내지 않습니다.'}
        {job && !review && ' 공고는 바라는 기술 이름만 보냅니다.'} 이력에 적은 회사와 프로젝트의 본래 이름은 바꿔 보냅니다. 글 안에 직접 적은 다른 이름은 가리지 못합니다. 문서에서 고친 글은 보내지 않습니다.
      </div>
      {intro && (
        <>
          {intro.unsupported.length > 0 && <div role="alert" style={{ fontSize: 13, lineHeight: '20px', color: 'var(--warning)' }}>자료에 없는 숫자가 들어 있습니다: {intro.unsupported.join(', ')}. 맞는지 확인하고 고쳐 주세요.</div>}
          <label><span style={{ display: 'block', marginBottom: 4, ...sub }}>{review ? '종합 의견' : '소개'}</span>
            <textarea className="ui-input" aria-label={review ? '종합 의견' : '소개'} rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} style={{ height: 'auto', padding: '8px 12px', lineHeight: '20px', resize: 'vertical' }} />
          </label>
          <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
            <legend style={{ padding: 0, marginBottom: 4, ...sub }}>{review ? '주요 기여' : '핵심 역량'}</legend>
            {points.map((p, i) => {
              const set = (over: Partial<typeof p>) => setPoints(points.map((x, n) => (n === i ? { ...x, ...over } : x)));
              return (
                <div key={i} style={{ display: 'flex', gap: 8, padding: '4px 0', ...body }}>
                  <input type="checkbox" aria-label={`${i + 1}번 문장 넣기`} checked={p.on} onChange={(e) => set({ on: e.target.checked })} style={{ marginTop: 10 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <input className="ui-input" aria-label={`${i + 1}번 문장`} value={p.text} onChange={(e) => set({ text: e.target.value })} />
                    <div style={{ marginTop: 2, ...sub }}>근거: {p.evidence.join(', ')}</div>
                  </div>
                </div>
              );
            })}
            {!points.length && <div style={sub}>근거를 찾은 문장이 없습니다.</div>}
          </fieldset>
        </>
      )}
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
    </Dialog>
  );
}
