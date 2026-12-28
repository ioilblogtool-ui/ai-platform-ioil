'use client';

import { useMemo, useState } from 'react';
import { localDateString } from '@/lib/date';
import type { Career } from '@/lib/my-ai/career';
import { careerMarkdown, leakedNames } from '@/lib/my-ai/career-markdown';
import Dialog from '../apartments/Dialog';

export default function ExportDialog({ career, onClose }: { career: Career; onClose: () => void }) {
  const [open, setOpen] = useState(true);
  const [message, setMessage] = useState('');
  const text = useMemo(() => careerMarkdown(career, { open }), [career, open]);
  const leaked = useMemo(() => (open ? leakedNames(career) : []), [career, open]);

  async function copy() {
    try { await navigator.clipboard.writeText(text); setMessage('복사했습니다.'); } catch { setMessage('복사하지 못했습니다. 아래 글을 직접 골라 복사하세요.'); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `경력기술서_${open ? '공개용' : '원본'}_${localDateString()}.md` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <Dialog title="경력기술서 내보내기" width={720} onClose={onClose} footer={<>
      <span role="status" style={{ marginRight: 'auto', alignSelf: 'center', fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>
      <button type="button" className="ui-btn" onClick={copy}>복사</button>
      <button type="button" className="ui-btn ui-btn-primary" onClick={download}>Markdown 받기</button>
    </>}>
      <fieldset style={{ margin: 0, padding: 0, border: 0, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
        <legend style={{ padding: 0, marginBottom: 6, fontSize: 12, color: 'var(--text-secondary)' }}>프로젝트 이름</legend>
        <label><input type="radio" name="career-names" checked={open} onChange={() => setOpen(true)} /> 공개용 이름으로 (제출할 때)</label>
        <label><input type="radio" name="career-names" checked={!open} onChange={() => setOpen(false)} /> 본래 이름으로 (백업, 다시 가져오기)</label>
      </fieldset>
      {leaked.length > 0 && <div role="alert" style={{ fontSize: 13, lineHeight: '20px', color: 'var(--warning)' }}>공개용 이름을 정했지만 글에 본래 이름이 남아 있습니다: {leaked.join(', ')}</div>}
      <textarea className="ui-input" aria-label="내보낼 글" readOnly value={text} rows={18} style={{ height: 'auto', padding: '8px 12px', fontFamily: 'monospace', fontSize: 12, lineHeight: '18px', resize: 'vertical' }} />
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>연락처·커리어 목표·메모는 넣지 않습니다. 근거·회고·면접 준비는 본래 이름으로 내보낼 때만 넣습니다. 고객사 이름은 공개용 이름을 적은 프로젝트에서만 바뀝니다.</div>
    </Dialog>
  );
}
