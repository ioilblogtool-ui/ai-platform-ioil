'use client';

import { AptWatchFields, formatWon, parseEok, toEok } from '@/lib/my-ai/apartments';

export interface FieldsForm { role: AptWatchFields['role']; target_kind: AptWatchFields['target_kind']; target: string; note: string }
export const toFieldsForm = (w?: AptWatchFields): FieldsForm =>
  ({ role: w?.role ?? 'interest', target_kind: w?.target_kind ?? 'sale', target: toEok(w?.target_price ?? null), note: w?.note ?? '' });
/** 목표가를 읽지 못하면 null */
export function fromFieldsForm(f: FieldsForm): AptWatchFields | null {
  const target_price = parseEok(f.target);
  return target_price === undefined ? null : { role: f.role, target_kind: f.target_kind, target_price, note: f.note.trim() };
}

/** 등록과 편집이 함께 쓰는 칸: 구분, 목표가, 메모 */
export default function WatchFields({ value, onChange }: { value: FieldsForm; onChange: (next: FieldsForm) => void }) {
  const price = parseEok(value.target);
  return (
    <>
      <div className="ui-cols-2" style={{ gap: 12 }}>
        <label>
          <span style={fieldLabel}>구분</span>
          <select className="ui-input" value={value.role} onChange={(e) => onChange({ ...value, role: e.target.value as FieldsForm['role'] })}>
            <option value="interest">관심</option>
            <option value="own">보유</option>
          </select>
        </label>
        <label>
          <span style={fieldLabel}>목표가 종류</span>
          <select className="ui-input" value={value.target_kind} onChange={(e) => onChange({ ...value, target_kind: e.target.value as FieldsForm['target_kind'] })}>
            <option value="sale">매매</option>
            <option value="jeonse">전세</option>
          </select>
        </label>
      </div>
      <label>
        <span style={fieldLabel}>목표가 (억, 선택)</span>
        <input className="ui-input" inputMode="decimal" placeholder="예: 7.8" value={value.target} aria-invalid={price === undefined} onChange={(e) => onChange({ ...value, target: e.target.value })} />
        <span style={{ display: 'block', minHeight: 16, marginTop: 4, fontSize: 12, lineHeight: '16px', color: price === undefined ? 'var(--danger)' : 'var(--text-muted)' }}>
          {price === undefined ? '숫자로 적어 주세요. 예: 7.8' : price ? formatWon(price) : ''}
        </span>
      </label>
      <label>
        <span style={fieldLabel}>메모 (선택)</span>
        <input className="ui-input" maxLength={300} value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} />
      </label>
    </>
  );
}

export const fieldLabel: React.CSSProperties = { display: 'block', marginBottom: 4, fontSize: 12, lineHeight: '16px', color: 'var(--text-secondary)' };
