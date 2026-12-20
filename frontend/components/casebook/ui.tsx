'use client';

// Casebook 화면 공통: 입력 칸 스타일, 코드 선택, 설정 코드 목록 훅, 오류 줄
import { useCallback, useEffect, useState } from 'react';
import { getCbSettings } from '@/lib/api';
import { CODE_LIST_LABEL, codeLabel, emptyCodeLists, type CodeListKey, type CodeLists } from '@/lib/casebook/format';
import Icon from '@/components/Icon';

export const inputStyle: React.CSSProperties = {
  background: 'var(--surface-raised)', border: '1px solid var(--border-strong)', borderRadius: 8,
  color: 'var(--text)', fontSize: 12, padding: '6px 9px', minWidth: 0,
};

/** 선택 칸은 라벨이 잘리지 않게 최소 폭을 둔다 */
export const selectStyle: React.CSSProperties = { ...inputStyle, minWidth: 100 };

export const thStyle: React.CSSProperties = {
  textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, padding: '8px 10px',
  borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap',
};

export const tdStyle: React.CSSProperties = {
  fontSize: 12, color: 'var(--text)', padding: '9px 10px', borderBottom: '1px solid var(--border)', verticalAlign: 'top',
};

/** 사용자 설정 코드 목록. 비어 있으면 모든 키가 빈 배열 */
export function useCodeLists() {
  const [lists, setLists] = useState<CodeLists>(emptyCodeLists());
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    try {
      const res = await getCbSettings();
      setLists({ ...emptyCodeLists(), ...(res?.data?.codes ?? {}) });
    } catch {
      setLists(emptyCodeLists());
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { lists, loaded, reload };
}

export function Field({ label, children, width }: { label: string; children: React.ReactNode; width?: number | string }) {
  // 남는 폭을 채우는 칸(%)만 줄어든다. 나머지가 줄면 선택 칸이 옆 칸과 겹친다
  const flexShrink = typeof width === 'string' && width.endsWith('%') ? 1 : 0;
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, width, minWidth: 0, flexShrink }}>
      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{label}</span>
      {children}
    </label>
  );
}

/** 설정 목록에서 고르는 코드 선택 칸 */
export function CodeSelect({ lists, listKey, value, onChange, allowEmpty, emptyLabel = '—', style }: {
  lists: CodeLists; listKey: CodeListKey; value: string; onChange: (v: string) => void;
  allowEmpty?: boolean; emptyLabel?: string; style?: React.CSSProperties;
}) {
  const items = lists[listKey] ?? [];
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={{ ...selectStyle, ...style }}>
      {(allowEmpty || !value) && <option value="">{items.length ? emptyLabel : `${CODE_LIST_LABEL[listKey]} 코드 없음`}</option>}
      {value && !items.some(i => i.code === value) && <option value={value}>{value}</option>}
      {items.map(i => <option key={i.code} value={i.code}>{i.label}</option>)}
    </select>
  );
}

export function CodeText({ lists, listKey, code }: { lists: CodeLists; listKey: CodeListKey; code: string | null | undefined }) {
  return <span title={code ?? undefined}>{codeLabel(lists, listKey, code)}</span>;
}

export function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return <div role="alert" style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 0' }}>{message}</div>;
}

export function Pill({ text, color }: { text: string; color: string }) {
  return (
    <span style={{ fontSize: 12, color, border: `1px solid color-mix(in srgb, ${color} 33%, transparent)`, background: `color-mix(in srgb, ${color} 10%, transparent)`, borderRadius: 999, padding: '1px 8px', whiteSpace: 'nowrap' }}>
      {text}
    </span>
  );
}

/** 설정에 필요한 코드가 없을 때 안내 */
export function MissingCodesNotice({ lists, keys }: { lists: CodeLists; keys: CodeListKey[] }) {
  const missing = keys.filter(k => !(lists[k] ?? []).length);
  if (!missing.length) return null;
  return (
    <div style={{ fontSize: 12, color: 'var(--warning)', background: 'color-mix(in srgb, var(--warning) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', borderRadius: 8, padding: '10px 14px' }}>
      {missing.map(k => CODE_LIST_LABEL[k]).join('·')} 코드가 아직 없습니다. 왼쪽 <Icon name="settings" /> 코드 설정에서 먼저 추가해 주세요.
    </div>
  );
}
