'use client';

// 요구사항 자료로 시작 ① 자료 넣기 (09 §4). 파일은 백엔드가 준 주소로 저장소에 직접 올린다.
// 올리는 순간 원본이 외부 저장소에 남으므로 먼저 권한 확인을 받는다.
import { useState, type CSSProperties, type DragEvent } from 'react';
import { notFound, useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Card from '@/components/Card';
import Icon from '@/components/Icon';
import PageHeader from '@/components/PageHeader';
import { AaApiError, createIntake, discardIntake, extractIntake } from '@/lib/aa/architecture-api';
import { ruleLabel } from '@/lib/aa/export-flow';
import { INTAKE_ENABLED, type IntakeScan } from '@/lib/aa/intake-types';

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_CHARS = 50_000;
const muted: CSSProperties = { color: 'var(--text-secondary)', fontSize: 13, lineHeight: '20px' };

function fileProblem(file: File): string | null {
  if (/\.(doc|hwp|hwpx)$/i.test(file.name)) return '이 형식은 읽을 수 없습니다. Word(.docx)나 PDF로 저장해 올리거나, 내용을 붙여넣어 주세요.';
  if (!/\.(pdf|docx)$/i.test(file.name)) return 'PDF와 Word(.docx) 파일만 올릴 수 있습니다.';
  if (!file.size) return '빈 파일입니다.';
  if (file.size > MAX_BYTES) return '파일이 20MB를 넘습니다.';
  return null;
}

export default function NewIntakePage() {
  if (!INTAKE_ENABLED) notFound();
  const router = useRouter();
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [rights, setRights] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const chars = [...text].length;
  const filled = mode === 'file' ? Boolean(file) : Boolean(text.trim()) && chars <= MAX_CHARS;

  function pick(next: File | undefined) {
    if (!next || busy) return;
    const problem = fileProblem(next);
    setError(problem ?? '');
    setFile(problem ? null : next);
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length > 1) { setError('파일은 한 번에 하나만 올릴 수 있습니다.'); return; }
    pick(event.dataTransfer.files[0]);
  }

  async function submit() {
    if (!filled || !rights || busy) return;
    setError('');
    let id = '';
    try {
      if (mode === 'text') {
        setBusy('저장하는 중…');
        id = (await createIntake({ rightsConfirmed: true, text })).data.id;
      } else if (file) {
        setBusy('올리는 중…');
        const { data, upload } = await createIntake({ rightsConfirmed: true, file: { name: file.name, size: file.size } });
        id = data.id;
        const res = await fetch(upload!.url, { method: upload!.method, headers: { 'Content-Type': upload!.contentType }, body: file });
        if (!res.ok) throw new Error('파일을 올리지 못했습니다. 다시 시도해 주세요.');
        await extractIntake(id);
      }
      router.replace(`/aa/intakes/${id}`);
    } catch (e) {
      if (id) await discardIntake(id).catch(() => {}); // 반쯤 올라간 자료를 남기지 않는다
      const issues = e instanceof AaApiError && e.status === 422 ? (e.details as IntakeScan | null)?.issues : undefined;
      const where = issues?.slice(0, 5).map((x) => `${x.line}줄 ${ruleLabel(x.rule)}`).join(', ');
      const message = e instanceof TypeError ? '파일을 올리지 못했습니다. 인터넷 연결을 확인해 주세요.' : e instanceof Error ? e.message : '자료를 넣지 못했습니다.';
      setError(where ? `${message} (${where})` : message);
      setBusy('');
    }
  }

  return (
    <>
      <PageHeader title="요구사항 자료로 시작" breadcrumbs={[{ label: 'AA Workbench' }, { label: '프로젝트', href: '/aa/projects' }]}
        actions={<Button variant="ghost" onClick={() => router.push('/aa/projects')}>취소</Button>} />
      <main style={{ padding: '24px 28px', display: 'grid', gap: 16, maxWidth: 820 }}>
        <p style={{ ...muted, margin: 0 }}>
          RFP나 요구사항 문서를 넣으면 요구사항·질문·결정·구성도 초안을 뽑아 줍니다. 결과를 확인한 뒤 한 번에 프로젝트로 등록합니다.
        </p>
        <Card style={{ display: 'grid', gap: 16 }}>
          <div role="group" aria-label="넣는 방법" style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
            {([['file', 'PDF·Word 올리기'], ['text', '글 붙여넣기']] as const).map(([key, label]) => (
              <button key={key} type="button" className="ui-tab" aria-current={mode === key ? 'page' : undefined} disabled={Boolean(busy)}
                onClick={() => { setMode(key); setError(''); }}>{label}</button>
            ))}
          </div>

          {mode === 'file' ? (
            <label onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}
              style={{
                display: 'grid', justifyItems: 'center', gap: 8, padding: '36px 20px', borderRadius: 8, cursor: busy ? 'default' : 'pointer', textAlign: 'center',
                border: `1px dashed ${dragging ? 'var(--text)' : 'var(--border-strong)'}`, background: dragging ? 'var(--surface-raised)' : undefined,
              }}>
              <Icon name={file ? 'file' : 'upload'} size={24} color="var(--text-secondary)" />
              {file
                ? <span style={{ fontSize: 14 }}><b>{file.name}</b> <span style={muted}>{(file.size / 1024 / 1024).toFixed(1)}MB · 눌러서 바꾸기</span></span>
                : <span style={{ fontSize: 14 }}>파일을 여기에 놓거나 눌러서 고르세요</span>}
              <span style={{ ...muted, fontSize: 12 }}>PDF, Word(.docx) · 20MB, 5만 자까지 · 스캔한 PDF와 그림 속 글자는 읽지 못합니다</span>
              <input type="file" accept=".pdf,.docx" data-testid="aa-intake-file" disabled={Boolean(busy)} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
                style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
            </label>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              <textarea className="ui-input" aria-label="요구사항 자료" value={text} disabled={Boolean(busy)} onChange={(e) => setText(e.target.value)}
                placeholder="요구사항 문서의 내용을 붙여넣어 주세요" style={{ width: '100%', minHeight: 280, height: 'auto', resize: 'vertical', padding: '10px 12px' }} />
              <span style={{ ...muted, textAlign: 'right', color: chars > MAX_CHARS ? 'var(--danger)' : 'var(--text-secondary)' }}>{chars.toLocaleString('ko-KR')} / {MAX_CHARS.toLocaleString('ko-KR')}자</span>
            </div>
          )}

          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, lineHeight: '20px' }}>
            <input type="checkbox" checked={rights} disabled={Boolean(busy)} onChange={(e) => setRights(e.target.checked)} style={{ marginTop: 3 }} />
            <span>이 자료를 외부 저장소에 올려도 되는지 확인했습니다.
              <span style={{ ...muted, display: 'block' }}>자료는 이 서비스의 DB와 파일 저장소에 저장됩니다. 등록하지 않으면 7일 뒤 지워집니다. 고객 자료는 회사 정책을 먼저 확인해 주세요.</span>
            </span>
          </label>
          {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button variant="primary" disabled={!filled || !rights || Boolean(busy)} onClick={() => void submit()}>{busy || '자료 읽기'}</Button>
          </div>
        </Card>
      </main>
    </>
  );
}
