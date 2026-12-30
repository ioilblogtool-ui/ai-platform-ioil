'use client';

import { useState } from 'react';
import { fileName } from '@/lib/my-ai/career-docs';
import Dialog from '../apartments/Dialog';
import { sub } from './shared';

const label = { display: 'block', marginBottom: 4, ...sub } as const;

/** Word나 Markdown으로 받는다. 이름과 연락처는 Word 파일에만 들어가고 서버로 보내지 않는다 */
export default function DocDownload({ title, content, onClose }: { title: string; content: string; onClose: () => void }) {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');

  function download(data: BlobPart, type: string, file: string) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    Object.assign(document.createElement('a'), { href: url, download: file }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('파일을 만들었습니다.');
  }
  async function word() {
    try {
      const { buildDocx } = await import('@/lib/my-ai/career-docx');
      download(buildDocx(content, { name, contact }), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileName(title, 'docx'));
    } catch { setMessage('Word 파일을 만들지 못했습니다. Markdown으로 받아 주세요.'); }
  }
  return (
    <Dialog title="파일로 받기" onClose={onClose} footer={<>
      <span role="status" style={{ marginRight: 'auto', alignSelf: 'center', fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>
      <button type="button" className="ui-btn" onClick={() => download(content, 'text/markdown;charset=utf-8', fileName(title, 'md'))}>Markdown 받기</button>
      <button type="button" className="ui-btn ui-btn-primary" onClick={word}>Word 받기</button>
    </>}>
      <label><span style={label}>이름</span><input className="ui-input" autoComplete="off" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label><span style={label}>연락처 (한 줄에 하나)</span>
        <textarea className="ui-input" rows={3} maxLength={500} value={contact} onChange={(e) => setContact(e.target.value)} style={{ height: 'auto', padding: '8px 12px', lineHeight: '20px', resize: 'vertical' }} />
      </label>
      <div style={sub}>이름과 연락처는 Word 파일의 맨 위에만 들어갑니다. 저장하거나 서버로 보내지 않습니다. 비워 두어도 됩니다.</div>
    </Dialog>
  );
}
