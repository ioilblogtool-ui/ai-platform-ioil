'use client';

// 코드 설정: 패키지·단계·스텝·구간·그룹·결과 코드 목록. 케이스·이벤트 입력은 여기 있는 코드만 받는다.
import { useState } from 'react';
import PageHeader from '@/components/PageHeader';
import Card, { CardHeader, CardTitle } from '@/components/Card';
import Button from '@/components/Button';
import { saveCbSettings } from '@/lib/api';
import { CODE_LIST_KEYS, CODE_LIST_LABEL, type CodeItem, type CodeListKey, type CodeLists } from '@/lib/casebook/format';
import { ErrorLine, inputStyle, useCodeLists } from '@/components/casebook/ui';
import Icon from '@/components/Icon';

export default function CasebookSettingsPage() {
  const { lists, loaded } = useCodeLists();
  const [edited, setDraft] = useState<CodeLists | null>(null);
  const draft = edited ?? (loaded ? lists : null); // 고치기 전에는 불러온 값을 그대로 보여 준다
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function update(key: CodeListKey, items: CodeItem[]) {
    setSaved(false);
    setDraft({ ...(draft ?? lists), [key]: items });
  }

  async function save() {
    if (!draft) return;
    setError(null);
    try {
      const cleaned = Object.fromEntries(CODE_LIST_KEYS.map(k => [k, draft[k].filter(i => i.code.trim())])) as CodeLists;
      const res = await saveCbSettings(cleaned);
      setDraft(res.data.codes);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="코드 설정" actions={
        <>
          {saved && <span style={{ fontSize: 12, color: 'var(--success)' }}>저장됨</span>}
          <Button variant="primary" size="sm" disabled={!draft} onClick={save}>저장</Button>
        </>
      } />
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 28px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          코드는 영문·숫자·_.- 1~40자, 라벨은 40자 이하입니다. 이미 케이스에 쓰인 코드를 지워도 기록은 남고 코드 그대로 표시됩니다.
        </div>
        <ErrorLine message={error} />
        {draft && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 16 }}>
            {CODE_LIST_KEYS.map(k => <CodeListEditor key={k} title={CODE_LIST_LABEL[k]} items={draft[k]} onChange={(items) => update(k, items)} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function CodeListEditor({ title, items, onChange }: { title: string; items: CodeItem[]; onChange: (items: CodeItem[]) => void }) {
  const set = (i: number, patch: Partial<CodeItem>) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <Card style={{ padding: '14px 16px' }}>
      <CardHeader><CardTitle>{title}</CardTitle><span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{items.length}개</span></CardHeader>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map((it, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr auto auto auto', gap: 6, alignItems: 'center' }}>
            <input value={it.code} placeholder="code" onChange={(e) => set(i, { code: e.target.value })} style={inputStyle} aria-label={`${title} 코드`} />
            <input value={it.label} placeholder="라벨" maxLength={40} onChange={(e) => set(i, { label: e.target.value })} style={inputStyle} aria-label={`${title} 라벨`} />
            <button onClick={() => move(i, -1)} style={iconBtn} aria-label="위로"><Icon name="arrow-up" /></button>
            <button onClick={() => move(i, 1)} style={iconBtn} aria-label="아래로"><Icon name="arrow-down" /></button>
            <button onClick={() => onChange(items.filter((_, j) => j !== i))} style={iconBtn} aria-label="삭제"><Icon name="x" /></button>
          </div>
        ))}
        <button onClick={() => onChange([...items, { code: '', label: '' }])} style={{ ...iconBtn, width: 'auto', padding: '6px 0', textAlign: 'left', color: 'var(--text)' }}>+ 추가</button>
      </div>
    </Card>
  );
}

const iconBtn: React.CSSProperties = { background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', width: 20, padding: 0 };
