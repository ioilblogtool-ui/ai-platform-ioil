'use client';

// 프로젝트 삭제 확인. 되돌릴 수 없으므로 프로젝트 이름을 입력해야 지울 수 있다 (서버도 이름을 다시 확인한다).
import { useState } from 'react';
import Button from '@/components/Button';
import { AaApiError, deleteAaProject } from '@/lib/aa/architecture-api';
import { confirmsDelete } from '@/lib/aa/project-delete';

export default function DeleteProjectModal({ project, onClose, onDeleted }: {
  project: { id: string; name: string };
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = confirmsDelete(typed, project.name);

  const close = () => { if (!busy) onClose(); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAaProject(project.id, project.name);
      onDeleted();
    } catch (err) {
      // 다른 탭에서 이미 지웠으면 지운 것으로 본다
      if (err instanceof AaApiError && err.status === 404) { onDeleted(); return; }
      setError(err instanceof AaApiError && err.code === 'CONFIRM_MISMATCH'
        ? '그사이 프로젝트 이름이 바뀌었습니다. 목록을 새로고침한 뒤 다시 시도하세요.'
        : err instanceof AaApiError ? err.message : '프로젝트를 삭제하지 못했습니다.');
      setBusy(false);
    }
  }

  return (
    <div onClick={close} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <form role="dialog" aria-modal="true" aria-label="프로젝트 삭제" onSubmit={submit}
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
        style={{ width: 460, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, boxShadow: 'var(--shadow)', color: 'var(--text)' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 16 }}>프로젝트 삭제</div>
        <div style={{ padding: '16px 20px', fontSize: 13, lineHeight: 1.7 }}>
          <div style={{ fontWeight: 600, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{project.name}</div>
          <div style={{ color: 'var(--text-secondary)', marginTop: 6 }}>
            설계 초안, 발행한 버전, 요구사항, 노트, 리뷰와 Finding, 올린 원본 자료가 모두 지워지고 되돌릴 수 없습니다.
          </div>
          <label htmlFor="aa-delete-confirm" style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', margin: '16px 0 6px' }}>
            삭제하려면 프로젝트 이름을 입력하세요
          </label>
          <input id="aa-delete-confirm" className="ui-input" autoFocus autoComplete="off" value={typed} disabled={busy}
            onChange={(e) => setTyped(e.target.value)} />
          {error && <div role="alert" style={{ color: 'var(--danger)', marginTop: 10 }}>{error}</div>}
        </div>
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>취소</Button>
          <Button type="submit" variant="danger" disabled={!ready || busy}>{busy ? '삭제 중' : '프로젝트 삭제'}</Button>
        </div>
      </form>
    </div>
  );
}
