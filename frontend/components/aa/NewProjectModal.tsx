'use client';

// SCR-03 New Project 모달 — 생성 후 Studio로 이동
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import { createAaProject, AaApiError } from '@/lib/aa/architecture-api';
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

  const trimmed = name.trim();
  const valid = trimmed.length >= 1 && trimmed.length <= 120;

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const p = await createAaProject({ name: trimmed, description: description.trim() || undefined, template });
      onCreated(p.id);
    } catch (e) {
      setError(e instanceof AaApiError ? e.message : '프로젝트를 만들지 못했습니다.');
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
        width: 460, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, boxShadow: 'var(--shadow)',
      }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', fontWeight: 650, fontSize: 16 }}>새 아키텍처 프로젝트</div>
        <div style={{ padding: '16px 20px' }}>
          {INTAKE_ENABLED && (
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
          <div role="radiogroup" aria-label="시작 방식" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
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
          </div>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>이름 *</label>
          <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') onClose(); }}
            placeholder="예: AI Platform Reports" style={input} />
          <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', margin: '14px 0 6px' }}>설명</label>
          <textarea value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} rows={3}
            placeholder="무엇을 설계하나요? (선택)" style={{ ...input, resize: 'vertical' }} />
          {error && <div role="alert" style={{ marginTop: 12, fontSize: 12, color: 'var(--danger)' }}>{error}</div>}
        </div>
        <div style={{ padding: '14px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button variant="ghost" onClick={onClose}>취소</Button>
          <Button variant="primary" onClick={submit} disabled={!valid || busy} style={{ opacity: !valid || busy ? 0.5 : 1 }}>
            {busy ? '만드는 중…' : '만들기'}
          </Button>
        </div>
      </div>
    </div>
  );
}
