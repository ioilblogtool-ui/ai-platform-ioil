'use client';

import { useMemo, useState } from 'react';
import { importCareer } from '@/lib/api';
import { KIND_LABEL, showPeriod, type Career } from '@/lib/my-ai/career';
import { compareImport, parseCareer } from '@/lib/my-ai/career-markdown';
import Dialog from '../apartments/Dialog';

const MAX_SIZE = 300_000;
const muted = { fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' } as const;

/** 이력서 글을 브라우저에서 읽어 보여 주고, 고른 것만 저장한다 */
export default function ImportDialog({ career, onClose, onSaved }: { career: Career; onClose: () => void; onSaved: (message: string) => void }) {
  const [text, setText] = useState('');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const parsed = useMemo(() => parseCareer(text), [text]);
  const found = useMemo(() => compareImport(parsed, career), [parsed, career]);

  function read(next: string) { setText(next); setOff(new Set()); setError(''); }
  async function openFile(file?: File) {
    if (!file) return;
    if (file.size > MAX_SIZE) { setError('300KB보다 큰 파일은 읽지 않습니다. 경력 부분만 붙여넣어 주세요.'); return; }
    const content = await file.text();
    if (content.includes('\u0000') || content.includes('\uFFFD')) { setError('글자로 읽을 수 없는 파일입니다. PDF나 Word는 내용을 복사해 붙여넣어 주세요.'); return; }
    read(content);
  }
  const toggle = (keys: string[], on: boolean) => setOff((old) => {
    const next = new Set(old);
    for (const k of keys) if (on) next.delete(k); else next.add(k);
    return next;
  });

  const employments = parsed.employments.map((e, i) => {
    const { existingId, projects } = found.employments[i];
    return { e, i, existingId, projects: e.projects.map((p, j) => ({ p, key: `p${i}.${j}`, exists: projects[j] })) };
  });
  const picked = employments.map(({ e, i, existingId, projects }) => {
    const chosen = projects.filter((x) => !x.exists && !off.has(x.key)).map((x) => x.p);
    if (existingId) return chosen.length ? { id: existingId, projects: chosen } : null;
    return off.has(`e${i}`) ? null : { ...e, projects: chosen };
  }).filter((x) => x !== null);
  const credentials = parsed.credentials.filter((_, i) => !found.credentials[i] && !off.has(`c${i}`));
  const count = { companies: picked.filter((x) => !('id' in x)).length, projects: picked.reduce((n, x) => n + x.projects.length, 0) };
  const total = count.companies + count.projects + credentials.length;
  const open = parsed.employments.filter((e) => !e.end_month);

  async function save() {
    setBusy(true); setError('');
    try {
      const { data } = await importCareer({ employments: picked, credentials });
      const added = [data.employments && `회사 ${data.employments}곳`, data.projects && `프로젝트 ${data.projects}개`, data.credentials && `학력·자격증 ${data.credentials}개`];
      onSaved(`등록했습니다: ${added.filter(Boolean).join(', ')}`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  const row = (key: string, label: React.ReactNode, sub: string, exists: boolean, keys = [key], disabled = false) => (
    <label key={key} style={{ display: 'flex', gap: 8, padding: '6px 0', alignItems: 'flex-start', cursor: exists ? 'default' : 'pointer' }}>
      <input type="checkbox" style={{ marginTop: 3 }} checked={!exists && !disabled && !off.has(key)} disabled={exists || disabled} onChange={(e) => toggle(keys, e.target.checked)} />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 13, lineHeight: '20px', color: exists ? 'var(--text-muted)' : 'var(--text)' }}>{label}</span>
        <span style={{ display: 'block', ...muted }}>{sub}{exists && ' · 이미 있음'}</span>
      </span>
    </label>
  );

  return (
    <Dialog title="이력서에서 가져오기" width={720} onClose={() => { if (!busy) onClose(); }} footer={<>
      <button type="button" className="ui-btn" disabled={busy} onClick={onClose}>취소</button>
      <button type="button" className="ui-btn ui-btn-primary" disabled={busy || !total} aria-busy={busy} onClick={save}>{busy ? '등록 중' : `${total}개 등록`}</button>
    </>}>
      <p style={{ margin: 0, fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>
        Markdown으로 쓴 이력서나 경력기술서를 이 브라우저에서만 읽습니다. AI로 보내지 않고, 아래에서 고른 것만 저장합니다. 연락처·연봉·인용문(&gt;)은 넣지 않습니다.
      </p>
      <label>
        <span style={{ display: 'block', marginBottom: 4, fontSize: 12, color: 'var(--text-secondary)' }}>파일 (.md, .txt)</span>
        <input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={(e) => openFile(e.target.files?.[0])} style={{ fontSize: 13, maxWidth: '100%' }} />
      </label>
      <label>
        <span style={{ display: 'block', marginBottom: 4, fontSize: 12, color: 'var(--text-secondary)' }}>또는 붙여넣기</span>
        <textarea className="ui-input" rows={text ? 4 : 9} value={text} onChange={(e) => read(e.target.value)} style={{ height: 'auto', padding: '8px 12px', fontFamily: 'monospace', fontSize: 12, lineHeight: '18px', resize: 'vertical' }}
          placeholder={'### 회사 이름 (2021.04 ~ 2026.10) — 부서 직급\n\n#### 프로젝트 이름 (2023.08 ~ 2024.08)\n**담당 업무**\n- 한 일\n**주요 성과**\n- 성과\n**기술**: Java, Kafka'} />
      </label>

      {text.trim() && !parsed.employments.length && !parsed.credentials.length && (
        <div role="status" style={{ fontSize: 13, color: 'var(--warning)' }}>회사나 프로젝트를 찾지 못했습니다. 제목에 기간을 함께 적어 주세요. 예: ### 회사 이름 (2021.04 ~ 2026.10)</div>
      )}
      {employments.length > 0 && (
        <section aria-label="찾은 이력" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
          {employments.map(({ e, i, existingId, projects }) => (
            <div key={i} style={{ marginBottom: 8 }}>
              {row(`e${i}`, <strong style={{ fontWeight: 600 }}>{e.company}</strong>, [showPeriod(e.start_month, e.end_month, '재직 중'), e.department, e.position].filter(Boolean).join(' · '), !!existingId)}
              <div style={{ paddingLeft: 24 }}>
                {projects.map(({ p, key, exists }) => row(key, p.name, `${showPeriod(p.start_month, p.end_month, '진행 중')} · 한 일 ${p.duties.length} · 성과 ${p.outcomes.length} · 기술 ${p.techs.length}`, exists, [key], !existingId && off.has(`e${i}`)))}
              </div>
            </div>
          ))}
        </section>
      )}
      {parsed.credentials.length > 0 && (
        <section aria-label="찾은 학력·자격증" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
          {parsed.credentials.map((c, i) => row(`c${i}`, c.name, [KIND_LABEL[c.kind], c.start_month ? showPeriod(c.start_month, c.end_month) : showPeriod(null, c.end_month), c.issuer].filter(Boolean).join(' · '), found.credentials[i]))}
        </section>
      )}
      {open.length > 0 && <div style={muted}>재직 중으로 읽은 회사: {open.map((e) => e.company).join(', ')}. 이미 퇴사했다면 등록한 뒤 퇴사 월을 적어 주세요.</div>}
      {parsed.skipped.length > 0 && (
        <details>
          <summary style={{ fontSize: 13, cursor: 'pointer', color: 'var(--text-secondary)' }}>넣지 않은 줄 {parsed.skipped.length}개</summary>
          <ul style={{ margin: '8px 0 0', paddingLeft: 18, ...muted }}>{parsed.skipped.map((s) => <li key={s.line} style={{ overflowWrap: 'anywhere' }}>{s.line}줄: {s.text.slice(0, 120)} — {s.reason}</li>)}</ul>
        </details>
      )}
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
    </Dialog>
  );
}
