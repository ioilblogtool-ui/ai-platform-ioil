'use client';

import { useState } from 'react';
import { applyCareerLog, type ModuleRecord } from '@/lib/api';
import { SECTION_LABEL, sentencesOf, type LogData, type Section } from '@/lib/my-ai/career-log';
import type { Project } from '@/lib/my-ai/career';
import Dialog from '../apartments/Dialog';

const label = { display: 'block', marginBottom: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-secondary)' } as const;

/** 기록에서 확인한 문장이나 의사결정 하나를 프로젝트 이력에 더한다 */
export default function ApplyDialog({ record, projects, onClose, onSaved }: { record: ModuleRecord; projects: Project[]; onClose: () => void; onSaved: (saved: ModuleRecord) => void }) {
  const data = record.data as LogData;
  const choices = sentencesOf(data);
  const [project, setProject] = useState(projects.some((p) => p.id === data.project_id) ? data.project_id! : '');
  const decisions = data.decisions ?? [];
  const [index, setIndex] = useState(0);
  const [section, setSection] = useState<Section>(record.record_type === '아키텍처 결정' && decisions.length ? 'decisions' : record.record_type === '성과' || data.outcomes?.length ? 'outcomes' : 'duties');
  const [text, setText] = useState(choices[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deciding = section === 'decisions';

  async function save() {
    setBusy(true); setError('');
    try { onSaved((await applyCareerLog(record.id, { project_id: project, section, ...(deciding ? { index } : { text: text.trim() }) })).data); } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <Dialog title="이력에 넣기" onClose={() => { if (!busy) onClose(); }} footer={<>
      <button type="button" className="ui-btn" disabled={busy} onClick={onClose}>취소</button>
      <button type="button" className="ui-btn ui-btn-primary" disabled={busy || !project || (!deciding && !text.trim())} onClick={save}>{busy ? '넣는 중' : '넣기'}</button>
    </>}>
      {!projects.length && <div style={{ fontSize: 13, lineHeight: '20px' }}>이력에 프로젝트가 없습니다. 프로젝트 탭에서 프로젝트를 먼저 추가해 주세요.</div>}
      {data.applied && <div style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>이미 넣은 문장: {data.applied.text}</div>}
      <div className="ui-cols-2" style={{ gap: 12 }}>
        <label><span style={label}>프로젝트</span>
          <select className="ui-input" value={project} onChange={(e) => setProject(e.target.value)}><option value="">고르기</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
        <label><span style={label}>넣을 곳</span>
          <select className="ui-input" value={section} onChange={(e) => setSection(e.target.value as Section)}>{Object.entries(SECTION_LABEL).filter(([k]) => k !== 'decisions' || decisions.length).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
      </div>
      {deciding && (
        <fieldset style={{ margin: 0, padding: 0, border: 0 }}>
          <legend style={label}>넣을 의사결정</legend>
          {decisions.map((d, i) => (
            <label key={i} style={{ display: 'flex', gap: 8, padding: '4px 0', fontSize: 13, lineHeight: '20px' }}>
              <input type="radio" name="decision" checked={index === i} onChange={() => setIndex(i)} />
              <span style={{ overflowWrap: 'anywhere' }}>{d.title}{[d.choice, d.reason].filter(Boolean).map((t) => <span key={t} style={{ display: 'block', color: 'var(--text-secondary)' }}>{t}</span>)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {!deciding && choices.length > 1 && (
        <fieldset style={{ margin: 0, padding: 0, border: 0 }}>
          <legend style={label}>기록에서 고르기</legend>
          {choices.map((c) => (
            <label key={c} style={{ display: 'flex', gap: 8, padding: '4px 0', fontSize: 13, lineHeight: '20px' }}>
              <input type="radio" name="sentence" checked={text === c} onChange={() => setText(c)} /><span style={{ overflowWrap: 'anywhere' }}>{c}</span>
            </label>
          ))}
        </fieldset>
      )}
      {!deciding && <label><span style={label}>넣을 문장</span>
        <textarea className="ui-input" rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))} style={{ height: 'auto', padding: '8px 12px', lineHeight: '20px', resize: 'vertical' }} />
      </label>}
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
    </Dialog>
  );
}
