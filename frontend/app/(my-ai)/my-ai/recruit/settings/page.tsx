'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { getRecruitCriteria, saveRecruitCriteria } from '@/lib/api';
import { RecruitCriteria, joinWords, splitWords } from '@/lib/my-ai/recruit';

type RowKind = 'roles' | 'others' | 'techs' | 'places';
// 입력하는 동안에는 단어를 적은 글자 그대로 둔다 (쉼표를 치는 순간 지워지지 않게)
type Row = { id: number; name: string; words: string; value: string; core: boolean };
type Form = {
  years: string; fields: string; avoidDuties: string; avoidTitles: string; avoidExcept: string;
  rows: Record<RowKind, Row[]>; weights: Record<string, string>; thresholds: Record<string, string>; links: RecruitCriteria['links'];
};

const SECTIONS: { kind: RowKind; title: string; help: string; value?: string; defaultValue: string }[] = [
  { kind: 'roles', title: '관심 직무', help: '점수가 높을수록 더 맞는 직무입니다. "우선"은 제목에 다른 직무 말이 섞여도 점수를 크게 깎지 않습니다.', value: '적합도 (0~100)', defaultValue: '100' },
  { kind: 'others', title: '다른 직무', help: '제목에 있으면 직무 방향이 다르다고 보고 점수를 낮춥니다.', defaultValue: '' },
  { kind: 'techs', title: '기술', help: '공고에 있는 기술의 점수를 더하며, 합이 25점이면 만점입니다.', value: '점수 (1~25)', defaultValue: '5' },
  { kind: 'places', title: '지역', help: '위에서부터 먼저 맞는 줄을 씁니다.', value: '적합도 (0~100)', defaultValue: '100' },
];
const WEIGHTS = [['role', '직무'], ['tech', '기술'], ['career', '경력'], ['place', '지역'], ['work', '근무 조건']] as const;

let nextId = 1;
const toRow = (r: { name: string; keywords: string[]; fit?: number; points?: number; core?: boolean }): Row =>
  ({ id: nextId++, name: r.name, words: joinWords(r.keywords), value: String(r.fit ?? r.points ?? ''), core: !!r.core });
const strings = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));

function toForm(c: RecruitCriteria): Form {
  return {
    years: c.years === null ? '' : String(c.years), fields: joinWords(c.fields),
    avoidDuties: joinWords(c.avoid.duties), avoidTitles: joinWords(c.avoid.titles), avoidExcept: joinWords(c.avoid.except),
    rows: { roles: c.roles.map(toRow), others: c.others.map(toRow), techs: c.techs.map(toRow), places: c.places.map(toRow) },
    weights: strings(c.weights), thresholds: strings(c.thresholds), links: c.links,
  };
}
// 숫자가 아니면 그대로 보내 서버가 어느 칸인지 알려 주게 한다
const num = (v: string) => (v.trim() === '' ? null : Number.isFinite(Number(v)) ? Number(v) : v);
function toCriteria(f: Form) {
  const base = (r: Row) => ({ name: r.name, keywords: splitWords(r.words) });
  const numbers = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, num(v)]));
  return {
    years: num(f.years), fields: splitWords(f.fields),
    roles: f.rows.roles.map((r) => ({ ...base(r), fit: num(r.value), core: r.core })),
    others: f.rows.others.map(base),
    techs: f.rows.techs.map((r) => ({ ...base(r), points: num(r.value) })),
    places: f.rows.places.map((r) => ({ ...base(r), fit: num(r.value) })),
    avoid: { duties: splitWords(f.avoidDuties), titles: splitWords(f.avoidTitles), except: splitWords(f.avoidExcept) },
    weights: numbers(f.weights), thresholds: numbers(f.thresholds), links: f.links,
  };
}

export default function RecruitSettingsPage() {
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    setError('');
    try { setForm(toForm((await getRecruitCriteria()).data.criteria)); }
    catch (e) { setError((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  if (!form) return <div style={s.center}>{error ? <>{error} <button type="button" className="ui-btn ui-btn-sm" onClick={load}>다시 시도</button></> : '불러오는 중...'}</div>;

  const set = (patch: Partial<Form>) => { setMessage(''); setForm({ ...form, ...patch }); };
  const setRows = (kind: RowKind, rows: Row[]) => set({ rows: { ...form.rows, [kind]: rows } });
  const setRow = (kind: RowKind, id: number, patch: Partial<Row>) => setRows(kind, form.rows[kind].map((r) => (r.id === id ? { ...r, ...patch } : r)));

  async function save(criteria: unknown, done: string) {
    setSaving(true); setError(''); setMessage('');
    try {
      const { data } = await saveRecruitCriteria(criteria);
      setForm(toForm(data.criteria));
      setMessage(done);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    let parsed: unknown;
    try { parsed = JSON.parse(await file.text()); }
    catch { setMessage(''); setError('JSON 파일을 읽지 못했습니다.'); return; }
    if (!window.confirm('지금 관심 조건을 파일 내용으로 모두 바꿀까요?')) return;
    await save(parsed, '파일의 조건을 저장했습니다. 다음 수집부터 새 조건으로 점수를 매깁니다.');
  }

  function exportFile() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(toCriteria(form!), null, 2)], { type: 'application/json' }));
    a.download = 'recruit-criteria.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const words = (label: string, key: 'fields' | 'avoidDuties' | 'avoidTitles' | 'avoidExcept', help: string) => (
    <label style={s.field}>
      <span style={s.label}>{label}</span>
      <textarea className="ui-input" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} rows={2} style={s.textarea} />
      <span style={s.help}>{help}</span>
    </label>
  );

  return (
    <div>
      <div className="ui-head" style={s.header}>
        <div>
          <Link href="/my-ai/recruit" className="ui-link"><Icon name="arrow-left" /> 채용</Link>
          <h1 style={s.title}>관심 조건</h1>
          <p style={s.help}>공고 점수를 매기는 기준입니다. 단어는 쉼표로 나눕니다. *는 사이에 다른 말이 8자까지 들어가도 찾습니다.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="ui-btn" onClick={() => fileRef.current?.click()} disabled={saving}><Icon name="upload" /> 가져오기</button>
          <button type="button" className="ui-btn" onClick={exportFile}><Icon name="download" /> 내보내기</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="ui-btn ui-btn-primary" onClick={() => save(toCriteria(form), '저장했습니다. 채용 화면에서 "지금 수집"을 누르면 새 조건으로 점수를 다시 매깁니다.')} disabled={saving} aria-busy={saving}>{saving ? '저장 중' : '저장'}</button>
        </div>
      </div>
      <div aria-live="polite">
        {error && <div style={{ ...s.message, color: 'var(--danger)' }}><Icon name="alert" /> {error}</div>}
        {message && <div style={{ ...s.message, color: 'var(--success)' }}><Icon name="check" /> {message}</div>}
      </div>

      <section style={s.card}>
        <h2 style={s.h2}>기본</h2>
        <label style={s.field}>
          <span style={s.label}>내 경력 (년)</span>
          <input className="ui-input" inputMode="numeric" value={form.years} onChange={(e) => set({ years: e.target.value })} style={{ width: 100 }} />
        </label>
        {words('관심 직군', 'fields', '제목이나 직군에 이 단어가 있는 공고만 자세히 읽습니다. 비워 두면 점수를 매기지 않습니다.')}
      </section>

      {SECTIONS.map((sec) => (
        <section key={sec.kind} style={s.card} aria-label={sec.title}>
          <h2 style={s.h2}>{sec.title}</h2>
          <p style={s.help}>{sec.help}</p>
          {form.rows[sec.kind].map((r) => (
            <div key={r.id} className="ui-form-row" style={s.row}>
              <input className="ui-input" aria-label={`${sec.title} 이름`} placeholder="이름" value={r.name} onChange={(e) => setRow(sec.kind, r.id, { name: e.target.value })} style={{ width: 170 }} />
              <input className="ui-input ui-wide" aria-label={`${r.name || sec.title} 단어`} placeholder="단어, 단어" value={r.words} onChange={(e) => setRow(sec.kind, r.id, { words: e.target.value })} style={{ flex: 1, width: 'auto', minWidth: 0 }} />
              {sec.value && <input className="ui-input" aria-label={`${r.name || sec.title} ${sec.value}`} title={sec.value} inputMode="numeric" value={r.value} onChange={(e) => setRow(sec.kind, r.id, { value: e.target.value })} style={{ width: 64 }} />}
              {sec.kind === 'roles' && <label style={s.check}><input type="checkbox" checked={r.core} onChange={(e) => setRow(sec.kind, r.id, { core: e.target.checked })} /> 우선</label>}
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`${r.name || sec.title} 줄 지우기`} onClick={() => setRows(sec.kind, form.rows[sec.kind].filter((x) => x.id !== r.id))}><Icon name="x" /></button>
            </div>
          ))}
          <button type="button" className="ui-btn ui-btn-sm" onClick={() => setRows(sec.kind, [...form.rows[sec.kind], { id: nextId++, name: '', words: '', value: sec.defaultValue, core: false }])}><Icon name="plus" /> 줄 추가</button>
        </section>
      ))}

      <section style={s.card}>
        <h2 style={s.h2}>피하고 싶은 업무</h2>
        {words('담당업무에 있는 말', 'avoidDuties', '이 업무가 대부분이면 제외하고, 일부면 "확인 필요"로 둡니다.')}
        {words('제목에 있는 말', 'avoidTitles', '')}
        {words('예외', 'avoidExcept', '같은 문장에 이 단어가 있으면 피할 업무로 보지 않습니다.')}
      </section>

      <section style={s.card}>
        <h2 style={s.h2}>배점과 기준</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {WEIGHTS.map(([k, label]) => <label key={k}><span style={s.label}>{label}</span><input className="ui-input" inputMode="numeric" value={form.weights[k]} onChange={(e) => set({ weights: { ...form.weights, [k]: e.target.value } })} style={{ width: 80 }} /></label>)}
          <label><span style={s.label}>추천 기준</span><input className="ui-input" inputMode="numeric" value={form.thresholds.recommend} onChange={(e) => set({ thresholds: { ...form.thresholds, recommend: e.target.value } })} style={{ width: 80 }} /></label>
          <label><span style={s.label}>검토 기준</span><input className="ui-input" inputMode="numeric" value={form.thresholds.consider} onChange={(e) => set({ thresholds: { ...form.thresholds, consider: e.target.value } })} style={{ width: 80 }} /></label>
        </div>
      </section>

      <section style={s.card}>
        <h2 style={s.h2}>직접 확인할 곳</h2>
        <p style={s.help}>자동으로 수집하지 않는 채용 페이지의 링크입니다.</p>
        {form.links.map((l, i) => {
          const setLink = (patch: Partial<typeof l>) => set({ links: form.links.map((x, n) => (n === i ? { ...x, ...patch } : x)) });
          return (
            <div key={i} className="ui-form-row" style={s.row}>
              <input className="ui-input" aria-label="직접 확인할 곳 이름" placeholder="이름" value={l.name} onChange={(e) => setLink({ name: e.target.value })} style={{ width: 170 }} />
              <input className="ui-input ui-wide" aria-label="직접 확인할 곳 주소" placeholder="https://" value={l.url} onChange={(e) => setLink({ url: e.target.value })} style={{ flex: 1, width: 'auto', minWidth: 0 }} />
              <input className="ui-input ui-wide" aria-label="직접 확인하는 이유" placeholder="이유" value={l.why} onChange={(e) => setLink({ why: e.target.value })} style={{ width: 260 }} />
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`${l.name || '링크'} 지우기`} onClick={() => set({ links: form.links.filter((_, n) => n !== i) })}><Icon name="x" /></button>
            </div>
          );
        })}
        <button type="button" className="ui-btn ui-btn-sm" onClick={() => set({ links: [...form.links, { name: '', url: '', why: '' }] })}><Icon name="plus" /> 줄 추가</button>
      </section>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  center: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 200, color: 'var(--text-muted)' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, marginBottom: 16 },
  title: { margin: '4px 0 0', fontSize: 20, lineHeight: '28px', fontWeight: 600 },
  help: { display: 'block', margin: '4px 0 0', fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' },
  message: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 12 },
  card: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 20, marginBottom: 12 },
  h2: { margin: 0, fontSize: 14, fontWeight: 600 },
  field: { display: 'block', marginTop: 12 },
  label: { display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 },
  textarea: { height: 'auto', padding: '8px 12px', resize: 'vertical' },
  row: { display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' },
  check: { display: 'flex', gap: 4, alignItems: 'center', fontSize: 12, whiteSpace: 'nowrap' },
};
