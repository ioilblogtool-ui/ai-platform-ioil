'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { deleteCareerDoc, getCareerDocs, getModuleRecords } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { DOC_LABEL, type DocListItem, type Log } from '@/lib/my-ai/career-docs';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import DocEditor from './DocEditor';
import { Loading, careerUrl, sub, useCareer } from './shared';

/** 이력서·경력기술서·성과평가 자료. 고른 문서는 주소(doc)에 둔다 */
export default function DocsTab() {
  const router = useRouter();
  const wanted = useSearchParams().get('doc');
  const { career, error: careerError, load: loadCareer } = useCareer();
  const [logs, setLogs] = useState<Log[] | null>(null);
  const [docs, setDocs] = useState<DocListItem[] | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const begin = useLatest();

  const load = useCallback(async () => {
    const isLatest = begin();
    setError('');
    try {
      const [list, records] = await Promise.all([getCareerDocs(), getModuleRecords('career')]);
      if (isLatest()) { setDocs(list.data ?? []); setLogs(records.data ?? []); }
    } catch (e) { if (isLatest()) setError((e as Error).message); }
  }, [begin]);
  useEffect(() => { load(); }, [load, wanted]);

  if (careerError || error) return <LoadError what="문서를" message={careerError || error} onRetry={() => { loadCareer(); load(); }} />;
  if (!career || !docs || !logs) return <Loading />;
  if (wanted) return <DocEditor key={wanted} id={wanted === 'new' ? null : wanted} career={career} logs={logs} />;

  async function remove(doc: DocListItem) {
    if (!confirm(`'${doc.title}' 문서를 지웁니다. 되돌릴 수 없습니다. 이력과 업무 기록은 그대로 남습니다. 지울까요?`)) return;
    try {
      await deleteCareerDoc(doc.id);
      setDocs((old) => old?.filter((d) => d.id !== doc.id) ?? null); setMessage('문서를 지웠습니다.');
    } catch (e) { setMessage(`지우지 못했습니다: ${(e as Error).message}`); }
  }
  return (
    <Card>
      <CardHeader><CardTitle>문서</CardTitle><Button onClick={() => router.push(careerUrl({ tab: 'docs', doc: 'new' }))}>새 문서</Button></CardHeader>
      <div style={sub}>이력과 업무 기록으로 이력서, 경력기술서, 성과평가 자료의 초안을 만듭니다. 고쳐서 저장하고 Word로 받을 수 있습니다.</div>
      <div role="status" style={{ fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>{message}</div>
      {!docs.length ? <EmptyState icon="file" text="저장한 문서가 없습니다." /> : (
        <ul aria-label="저장한 문서" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
          {docs.map((d) => (
            <li key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Link href={careerUrl({ tab: 'docs', doc: d.id })} className="ui-link" style={{ fontSize: 14, lineHeight: '20px', overflowWrap: 'anywhere' }}>{d.title}</Link>
                <div style={sub}>{DOC_LABEL[d.kind]} · {new Date(d.updated_at).toLocaleDateString('ko-KR')} 저장</div>
              </div>
              <Button size="sm" variant="ghost" aria-label={`${d.title} 지우기`} onClick={() => remove(d)}>지우기</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
