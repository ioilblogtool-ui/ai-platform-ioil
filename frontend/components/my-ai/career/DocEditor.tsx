'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getCareerDoc, getCareerDocJobs, saveCareerDoc } from '@/lib/api';
import { localDateString } from '@/lib/date';
import type { Career } from '@/lib/my-ai/career';
import { DOC_LABEL, MAX_CONTENT, checkDoc, halfYear, makeDraft, nextTitle, pickProjects, putIntro, type CareerDoc, type DocJob, type DocKind, type DocSettings, type Log } from '@/lib/my-ai/career-docs';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import MarkdownPreview from '@/components/MarkdownPreview';
import DocDownload from './DocDownload';
import DocIntroDialog from './DocIntroDialog';
import DocSettingsForm from './DocSettingsForm';
import { Loading, body, careerUrl, sub } from './shared';

interface Form { kind: DocKind; title: string; content: string; settings: DocSettings }
const keyOf = (id: string | null) => `career-doc:${id ?? 'new'}`;
// 저장하지 않은 글을 이 브라우저 탭에만 둔다. 막혀 있으면 두지 않는다
const kept = {
  read(id: string | null): Form | null { try { return JSON.parse(sessionStorage.getItem(keyOf(id)) ?? 'null'); } catch { return null; } },
  write(id: string | null, form: Form) { try { sessionStorage.setItem(keyOf(id), JSON.stringify(form)); } catch { /* 저장 공간을 못 쓰면 넘어간다 */ } },
  clear(id: string | null) { try { sessionStorage.removeItem(keyOf(id)); } catch { /* 위와 같음 */ } },
};
const blank = (career: Career): Form => ({ kind: 'resume', title: '', content: '', settings: { project_ids: pickProjects('resume', career.projects), open: true, from: null, to: null, job_id: null } });

/** 문서 하나: 넣을 것을 고르고, 초안을 만들어 고치고, 확인할 것을 보고, 저장하거나 받는다 */
export default function DocEditor({ id, career, logs }: { id: string | null; career: Career; logs: Log[] }) {
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(null);
  const [dirty, setDirty] = useState(false);
  const [jobs, setJobs] = useState<DocJob[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [open, setOpen] = useState<'intro' | 'download' | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const saved: Form | CareerDoc = id ? (await getCareerDoc(id)).data : blank(career);
      const old = kept.read(id);
      setForm(old ?? { kind: saved.kind, title: saved.title, content: saved.content, settings: saved.settings });
      setDirty(!!old);
      if (old) setMessage('저장하지 않은 내용을 다시 불러왔습니다.');
    } catch (e) { setError((e as Error).message); }
    // career는 새 문서의 처음 값에만 쓴다. 바뀌어도 고치던 글을 다시 불러오지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => { load(); }, [load]);
  // 공고를 못 불러와도 문서는 만들 수 있다
  useEffect(() => { getCareerDocJobs().then(({ data }) => setJobs(data ?? [])).catch(() => setMessage('채용 공고를 불러오지 못해 공고에 맞추기를 쓸 수 없습니다.')); }, []);

  const checks = useMemo(() => (form?.content ? checkDoc(form.kind, form.settings, career, logs, form.content) : []), [form, career, logs]);

  if (error) return <LoadError what="문서를" message={error} onRetry={load} />;
  if (!form) return <Loading />;

  const change = (over: Partial<Form>) => { const next = { ...form, ...over }; setForm(next); setDirty(true); kept.write(id, next); };
  const { kind, title, content, settings } = form;
  const pickKind = (next: DocKind) => change({
    kind: next, settings: { ...settings, job_id: null, open: next !== 'review', project_ids: pickProjects(next, career.projects), ...(next === 'review' ? halfYear(localDateString()) : { from: null, to: null }) },
  });

  function draft() {
    if (content.trim() && !confirm('지금 글을 새 초안으로 바꿉니다. 고친 내용은 사라집니다. 바꿀까요?')) return;
    change({ content: makeDraft(kind, settings, career, logs), title: title || `${DOC_LABEL[kind]} ${localDateString()}` });
    setMessage('초안을 만들었습니다. 아직 저장하지 않았습니다.'); setPreview(false);
  }
  async function save(asNew: boolean) {
    setBusy(true); setMessage('');
    try {
      const { data } = await saveCareerDoc(asNew ? null : id, { ...form!, title: asNew && id ? nextTitle(title) : title });
      kept.clear(id); setDirty(false);
      if (data.id !== id) { router.replace(careerUrl({ tab: 'docs', doc: data.id })); return; }
      setMessage('저장했습니다.');
    } catch (e) { setMessage(`저장하지 못했습니다: ${(e as Error).message}`); }
    setBusy(false);
  }
  function discard() {
    if (!confirm('저장하지 않은 내용을 버립니다. 버릴까요?')) return;
    kept.clear(id); setMessage(''); setForm(null); load();
  }

  const ready = !!title.trim() && !!content.trim() && content.length <= MAX_CONTENT;
  return (
    <div>
      <div style={{ marginBottom: 12 }}><Link href={careerUrl({ tab: 'docs' })} className="ui-link" style={{ fontSize: 13 }}>문서 목록</Link></div>
      <div className="ui-split">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <DocSettingsForm kind={kind} fixed={!!id} settings={settings} career={career} logs={logs} jobs={jobs} onKind={pickKind} onChange={(over) => change({ settings: { ...settings, ...over } })} onDraft={draft} again={!!content.trim()} />
          {content.trim() && (
            <section aria-label="확인할 것"><Card>
              <CardHeader><CardTitle>확인할 것</CardTitle></CardHeader>
              {!checks.length ? <div style={sub}>빠진 것을 찾지 못했습니다. 숫자와 기간이 맞는지는 직접 확인해 주세요.</div> : (
                <ul style={{ margin: 0, paddingLeft: 18, ...body }}>
                  {checks.map((c, i) => <li key={i} style={{ marginBottom: 4 }}>{c.text}{c.project && <> <Link className="ui-link" style={{ textDecoration: 'underline', whiteSpace: 'nowrap' }} href={careerUrl({ tab: 'projects', project: c.project })}>고치러 가기</Link></>}</li>)}
                </ul>
              )}
            </Card></section>
          )}
        </div>
        <Card>
          <CardHeader><CardTitle>글</CardTitle>
            <button type="button" className="ui-btn ui-btn-ghost" aria-pressed={preview} disabled={!content} onClick={() => setPreview(!preview)}>{preview ? '고치기' : '미리보기'}</button>
          </CardHeader>
          <label style={{ display: 'block', marginBottom: 12 }}><span style={{ display: 'block', marginBottom: 4, ...sub }}>문서 이름</span>
            <input className="ui-input" maxLength={200} value={title} onChange={(e) => change({ title: e.target.value })} />
          </label>
          {!content && !dirty && <EmptyState icon="file" text="넣을 것을 고르고 초안을 만들어 주세요." />}
          {preview ? <MarkdownPreview content={content} mermaid={false} style={{ fontSize: 13 }} /> : (
            <textarea className="ui-input" aria-label="문서 내용" value={content} rows={24} onChange={(e) => change({ content: e.target.value })}
              style={{ height: 'auto', padding: '8px 12px', fontSize: 13, lineHeight: '20px', resize: 'vertical' }} />
          )}
          <div style={{ marginTop: 4, ...sub }}>{content.length.toLocaleString()} / {MAX_CONTENT.toLocaleString()}자. 연락처와 주소는 저장할 수 없고, 파일을 받을 때 넣습니다.</div>
          <div role="status" style={{ minHeight: 20, margin: '8px 0', fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>{message || (dirty ? '저장하지 않은 내용이 있습니다.' : '')}</div>
          <div className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="ui-btn ui-btn-primary" disabled={busy || !ready || !dirty} onClick={() => save(false)}>{busy ? '저장하는 중' : '저장'}</button>
            {id && <button type="button" className="ui-btn" disabled={busy || !ready} onClick={() => save(true)}>새 버전으로 저장</button>}
            <button type="button" className="ui-btn" disabled={!content.trim()} onClick={() => setOpen('intro')}>AI로 소개 글 쓰기</button>
            <button type="button" className="ui-btn" disabled={!content.trim()} onClick={() => setOpen('download')}>파일로 받기</button>
            {dirty && <button type="button" className="ui-btn ui-btn-ghost" disabled={busy} onClick={discard}>변경 버리기</button>}
          </div>
        </Card>
      </div>
      {open === 'download' && <DocDownload title={title || DOC_LABEL[kind]} content={content} onClose={() => setOpen(null)} />}
      {open === 'intro' && <DocIntroDialog kind={kind} settings={settings} job={jobs.find((j) => j.id === settings.job_id) ?? null} onClose={() => setOpen(null)}
        onPut={(intro) => { change({ content: putIntro(content, kind, intro) }); setMessage('소개 글을 넣었습니다. 아직 저장하지 않았습니다.'); setOpen(null); }} />}
    </div>
  );
}
