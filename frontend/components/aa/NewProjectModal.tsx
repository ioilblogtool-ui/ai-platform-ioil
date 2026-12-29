'use client';

// SCR-03 New Project 모달 — 생성 후 Studio로 이동
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import { createAaProject, importProjectFile, previewProjectFile, AaApiError } from '@/lib/aa/architecture-api';
import type { FileIssue, ProjectFilePreview } from '@/lib/aa/architecture-types';
import { ruleLabel } from '@/lib/aa/export-flow';
import { issuesOf, parseProjectFile, previewLine } from '@/lib/aa/project-file';
import type { AaTemplateKey } from '@/lib/aa/aa-client';
import { INTAKE_ENABLED } from '@/lib/aa/intake-types';
import Icon from '@/components/Icon';

// 템플릿을 고를 때 채우는 기본 이름 (사용자가 직접 쓴 이름은 덮지 않는다)
const DEFAULT_NAMES: Partial<Record<AaTemplateKey, string>> = {
  'web-api': '주문 API (Web/API)',
  'sample-reports': 'AI Platform Reports (샘플)',
  'sample-migration': 'TIDAMUNGU 조회 API (사례·합성)',
};

export default function NewProjectModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState<AaTemplateKey>('empty');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<FileIssue[]>([]);
  const [picked, setPicked] = useState<{ file: unknown; filename: string; preview: ProjectFilePreview } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function fail(e: unknown, fallback: string) {
    setError(e instanceof AaApiError ? e.message : fallback);
    setIssues(e instanceof AaApiError ? issuesOf(e.details) : []);
  }
  /** 고른 파일을 서버에 보내 무엇이 들어오는지 본다. 아직 저장하지 않는다 */
  async function pick(chosen: File | undefined) {
    if (!chosen || busy) return;
    setError(null);
    setIssues([]);
    setBusy(true);
    try {
      const parsed = parseProjectFile(await chosen.text());
      if ('error' in parsed) { setError(parsed.error); return; }
      const preview = await previewProjectFile(parsed.file);
      setPicked({ file: parsed.file, filename: chosen.name, preview });
      setName(preview.name);
    } catch (e) {
      fail(e, '파일을 확인하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  const trimmed = name.trim();
  const valid = trimmed.length >= 1 && trimmed.length <= 120;

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const p = picked ? await importProjectFile(picked.file, trimmed)
        : await createAaProject({ name: trimmed, description: description.trim() || undefined, template });
      onCreated(p.id);
    } catch (e) {
      fail(e, '프로젝트를 만들지 못했습니다.');
      setBusy(false);
    }
  }

  const input: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
    borderRadius: 8, padding: '9px 11px', color: 'var(--text)', fontSize: 13, fontFamily: 'inherit', 
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-label="새 프로젝트" onClick={(e) => e.stopPropagation()} style={{
        width: 460, maxWidth: '100%', maxHeight: '100dvh', overflow: 'auto', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, boxShadow: 'var(--shadow)',
      }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', fontWeight: 650, fontSize: 16 }}>새 아키텍처 프로젝트</div>
        <div style={{ padding: '16px 20px' }}>
          {INTAKE_ENABLED && !picked && (
            <button type="button" className="ui-card-link" data-testid="aa-start-intake" onClick={() => router.push('/aa/intakes/new')}
              style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '12px 14px', marginBottom: 14, textAlign: 'left', color: 'var(--text)', font: 'inherit', cursor: 'pointer' }}>
              <Icon name="upload" />
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>요구사항 자료로 시작</span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>PDF·Word를 넣으면 요구사항과 구성도 초안을 만듭니다</span>
              </span>
              <Icon name="chevron-right" />
            </button>
          )}
          <input ref={fileInput} type="file" accept=".json,application/json" hidden data-testid="aa-import-file"
            onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          {picked ? (
            <div data-testid="aa-import-preview" style={{ padding: '12px 14px', marginBottom: 14, border: '1px solid var(--border)', borderRadius: 8, fontSize: 13, lineHeight: '20px' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'start' }}>
                <strong style={{ flex: 1, fontWeight: 600, overflowWrap: 'anywhere' }}>{picked.filename}</strong>
                <Button size="sm" disabled={busy} onClick={() => { setPicked(null); setName(''); setTemplate('empty'); setError(null); setIssues([]); }}>빼기</Button>
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>{previewLine(picked.preview)}</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 12 }}>새 프로젝트로 만듭니다. 있던 프로젝트는 바뀌지 않습니다.</div>
              {picked.preview.warnings.length > 0 && <div style={{ fontSize: 12, color: 'var(--warning)', marginTop: 6 }}>배치 경고 {picked.preview.warnings.length}개: Studio의 점검에서 볼 수 있습니다.</div>}
              {picked.preview.sensitive.length > 0 && <div style={{ fontSize: 12, color: 'var(--warning)', marginTop: 6 }}>확인할 값 {picked.preview.sensitive.length}개: {[...new Set(picked.preview.sensitive.map((w) => ruleLabel(w.rule)))].join(', ')}</div>}
            </div>
          ) : (
            <button type="button" className="ui-card-link" data-testid="aa-start-import" disabled={busy} onClick={() => fileInput.current?.click()}
              style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '12px 14px', marginBottom: 14, textAlign: 'left', color: 'var(--text)', font: 'inherit', cursor: 'pointer' }}>
              <Icon name="file" />
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>프로젝트 파일 가져오기</span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>내보낸 .aa-project.json에서 설계, 요구사항, 결정 기록을 넣습니다</span>
              </span>
              <Icon name="chevron-right" />
            </button>
          )}
          {!picked && <div role="radiogroup" aria-label="시작 방식" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
            {([
              ['web-api', 'Web/API 기본 구성', 'Spring Boot · Redis · PostgreSQL 5개'],
              ['empty', '빈 프로젝트', '직접 그리거나 Mermaid로 가져오기'],
              ['sample-reports', '샘플: AI Platform Reports', '웹 앱 · API · DB · 인증 4개 컴포넌트'],
              ['sample-migration', '샘플: TIDAMUNGU 조회 API', 'VM → AWS EKS 병행 전환 · 합성 데이터'],
            ] as const).filter(([key]) => key !== 'sample-migration' || process.env.NEXT_PUBLIC_AA_INFRA_VIEWS !== 'false').map(([key, title, sub]) => (
              <button key={key} type="button" role="radio" aria-checked={template === key} data-testid={`aa-template-${key}`}
                onClick={() => {
                  setTemplate(key);
                  const untouched = !name.trim() || Object.values(DEFAULT_NAMES).includes(name);
                  if (untouched) setName(DEFAULT_NAMES[key] ?? '');
                }}
                style={{
                  textAlign: 'left', padding: '10px 12px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
                  background: template === key ? 'var(--surface-raised)' : 'var(--surface-raised)',
                  border: `1px solid ${template === key ? 'var(--border-strong)' : 'var(--border)'}`, color: 'var(--text)',
                }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>{sub}</div>
              </button>
            ))}
          </div>}
          <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>이름 *</label>
          <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') onClose(); }}
            placeholder="예: AI Platform Reports" style={input} />
          {!picked && <><label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', margin: '14px 0 6px' }}>설명</label>
          <textarea value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} rows={3}
            placeholder="무엇을 설계하나요? (선택)" style={{ ...input, resize: 'vertical' }} /></>}
          {error && <div role="alert" style={{ marginTop: 12, fontSize: 12, color: 'var(--danger)' }}>{error}
            {issues.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 160, overflow: 'auto', overflowWrap: 'anywhere' }}>{issues.map((x, i) => <li key={i}>{x.path}: {x.message}</li>)}</ul>}
          </div>}
        </div>
        <div style={{ padding: '14px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button variant="ghost" onClick={onClose}>취소</Button>
          <Button variant="primary" onClick={submit} disabled={!valid || busy} style={{ opacity: !valid || busy ? 0.5 : 1 }}>
            {busy ? '처리하는 중…' : picked ? '가져오기' : '만들기'}
          </Button>
        </div>
      </div>
    </div>
  );
}
