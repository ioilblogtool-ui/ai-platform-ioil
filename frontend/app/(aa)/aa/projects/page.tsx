'use client';

// SCR-02 Project List
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import PageHeader from '@/components/PageHeader';
import Button from '@/components/Button';
import Card, { EmptyState } from '@/components/Card';
import DeleteProjectModal from '@/components/aa/DeleteProjectModal';
import NewProjectModal from '@/components/aa/NewProjectModal';
import OpenIntakes from '@/components/aa/intake/OpenIntakes';
import ReadmeExportModal from '@/components/aa/ReadmeExportModal';
import { getProjectFile, listAaProjects, AaApiError } from '@/lib/aa/architecture-api';
import { download } from '@/lib/aa/download';
import { ruleLabel } from '@/lib/aa/export-flow';
import type { AaProjectSummary } from '@/lib/aa/architecture-types';
import Icon from '@/components/Icon';
import { clickableRow } from '@/lib/clickable';
import { INTAKE_ENABLED } from '@/lib/aa/intake-types';

function ago(iso: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

export default function AaProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<AaProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [exporting, setExporting] = useState<AaProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<AaProjectSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function saveFile(p: AaProjectSummary) {
    setNotice(null);
    try {
      const { filename, file, sensitive } = await getProjectFile(p.id);
      download(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), filename);
      const found = [...new Set(sensitive.map((w) => ruleLabel(w.rule)))].join(', ');
      setNotice(`"${p.name}" 프로젝트 파일을 내려받았습니다. 요구사항과 결정 기록도 들어 있습니다.${found ? ` 다른 사람에게 보내기 전에 확인하세요: ${found}` : ''}`);
    } catch (e) {
      setNotice(`"${p.name}" 프로젝트 파일을 만들지 못했습니다. ${e instanceof AaApiError ? e.message : ''}`);
    }
  }

  // 행 메뉴 바깥을 누르면 닫는다
  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuFor]);

  useEffect(() => {
    const t = setTimeout(() => {
      listAaProjects({ status: 'active', q: q.trim() || undefined, limit: 100 })
        .then((res) => { setProjects(res.data); setError(null); })
        .catch((e) => setError(e instanceof AaApiError ? e.message : '목록을 불러오지 못했습니다.'));
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q]);

  const th: React.CSSProperties = { textAlign: 'left', color: 'var(--text-muted)', fontWeight: 500, fontSize: 12, padding: '10px 14px', borderBottom: '1px solid var(--border)' };
  const td: React.CSSProperties = { padding: '12px 14px', borderBottom: '1px solid var(--border)', fontSize: 13 };

  return (
    <>
      <PageHeader
        title="프로젝트"
        badge={projects && !q ? `${projects.length}개` : undefined}
        breadcrumbs={[{ label: 'AA Workbench' }]}
        actions={<Button variant="primary" onClick={() => setShowNew(true)}>새 프로젝트</Button>}
      />
      <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="프로젝트 검색" aria-label="프로젝트 검색" style={{
          width: 304, maxWidth: '100%', boxSizing: 'border-box', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)', borderRadius: 8,
          padding: '8px 11px', color: 'var(--text)', fontSize: 13, 
        }} />

        {notice && <div role="status" style={{ fontSize: 13, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{notice}</div>}
        {INTAKE_ENABLED && !q && <OpenIntakes />}
        <Card style={{ padding: 0, overflow: 'visible' }}>
          {error && <div role="alert" style={{ padding: 16, color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
          {!error && projects === null && <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 13 }}>불러오는 중…</div>}
          {!error && projects?.length === 0 && (
            <div style={{ padding: '12px 0 20px', textAlign: 'center' }}>
              <EmptyState icon="grid" text={q ? '검색 결과가 없습니다' : '첫 아키텍처 프로젝트를 만들어 보세요'} />
              {!q && <Button variant="primary" onClick={() => setShowNew(true)}>새 프로젝트</Button>}
            </div>
          )}
          {!error && !!projects?.length && (
            <table className="ui-stack-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>이름</th><th style={th}>Draft</th><th style={th}>Draft 수정</th><th style={th}>만든 날</th><th style={{ ...th, width: 44 }} aria-label="메뉴" /></tr></thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id} {...clickableRow(() => router.push(`/aa/projects/${p.id}`))} className="ui-row">
                    <td className="ui-cell-main" style={td}>
                      <div style={{ fontWeight: 600 }}>{p.name}</div>
                      {p.description && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{p.description}</div>}
                    </td>
                    <td data-label="Draft" style={{ ...td, color: 'var(--text-secondary)' }}>rev {p.draftRevision ?? '–'}</td>
                    <td data-label="수정" style={{ ...td, color: 'var(--text-secondary)' }}>{ago(p.draftUpdatedAt)}</td>
                    <td data-label="만든 날" style={{ ...td, color: 'var(--text-muted)' }}>{new Date(p.createdAt).toLocaleDateString('ko-KR')}</td>
                    <td className="ui-cell-corner" style={{ ...td, position: 'relative' }} onClick={(e) => e.stopPropagation()}>
                      <button aria-label={`${p.name} 메뉴`} aria-haspopup="menu" aria-expanded={menuFor === p.id} data-testid={`aa-project-menu-${p.id}`}
                        onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === p.id ? null : p.id); }}
                        style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 16, padding: '2px 8px', borderRadius: 8 }}><Icon name="more" /></button>
                      {menuFor === p.id && (
                        <div role="menu" style={{ position: 'absolute', right: 12, top: 40, zIndex: 10, minWidth: 180, padding: 4, borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}>
                          <button role="menuitem" data-testid="aa-menu-readme" onClick={() => { setMenuFor(null); setExporting(p); }}
                            style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: 8, background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', fontSize: 13 }}>
                            README.md 내보내기
                          </button>
                          <button role="menuitem" data-testid="aa-menu-file" onClick={() => { setMenuFor(null); void saveFile(p); }}
                            style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: 8, background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', fontSize: 13 }}>
                            프로젝트 파일 내보내기
                          </button>
                          <button role="menuitem" onClick={() => { setMenuFor(null); setNotice(null); setDeleting(p); }}
                            style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: 8, background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', fontSize: 13 }}>
                            삭제
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      {exporting && <ReadmeExportModal projectId={exporting.id} projectName={exporting.name} onClose={() => setExporting(null)} />}
      {deleting && (
        <DeleteProjectModal project={deleting} onClose={() => setDeleting(null)} onDeleted={() => {
          setProjects((list) => list?.filter((p) => p.id !== deleting.id) ?? null);
          setNotice(`"${deleting.name}" 프로젝트를 삭제했습니다.`);
          setDeleting(null);
        }} />
      )}
      {showNew && <NewProjectModal onClose={() => setShowNew(false)} onCreated={(id) => router.push(`/aa/projects/${id}/architecture`)} />}
    </>
  );
}
