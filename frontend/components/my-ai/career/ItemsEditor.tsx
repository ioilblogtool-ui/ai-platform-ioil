'use client';

import Button from '@/components/Button';

export type Item = Record<string, string>;
export interface Part { key: string; label: string; rows?: number }

/** 여러 칸으로 된 항목을 더하고 고치고 지운다. 첫 칸이 항목의 이름이다 */
export default function ItemsEditor({ label, parts, items, onChange }: { label: string; parts: Part[]; items: Item[]; onChange: (items: Item[]) => void }) {
  const blank = Object.fromEntries(parts.map((p) => [p.key, '']));
  const shown = items.length ? items : [blank];
  const set = (at: number, key: string, value: string) => onChange(shown.map((item, i) => (i === at ? { ...item, [key]: value } : item)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {shown.map((item, i) => (
        <fieldset key={i} style={{ margin: 0, minWidth: 0, padding: 12, border: '1px solid var(--border)', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <legend style={{ padding: '0 4px', fontSize: 12, color: 'var(--text-secondary)' }}>{label} {i + 1}</legend>
          {parts.map((p, n) => {
            const props = { className: 'ui-input', value: item[p.key] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(i, p.key, e.target.value) };
            return (
              <label key={p.key}>
                <span style={{ display: 'block', marginBottom: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-secondary)' }}>{p.label}{!n && ' (필수)'}</span>
                {p.rows ? <textarea {...props} rows={p.rows} style={{ height: 'auto', padding: '8px 12px', lineHeight: '20px', resize: 'vertical' }} /> : <input {...props} type="text" />}
              </label>
            );
          })}
          {items.length > 0 && <Button size="sm" variant="ghost" style={{ alignSelf: 'flex-end' }} aria-label={`${label} ${i + 1} 빼기`} onClick={() => onChange(items.filter((_, x) => x !== i))}>빼기</Button>}
        </fieldset>
      ))}
      <Button size="sm" style={{ alignSelf: 'flex-start' }} disabled={items.length >= 20} onClick={() => onChange([...shown, blank])}>{label} 더하기</Button>
    </div>
  );
}
