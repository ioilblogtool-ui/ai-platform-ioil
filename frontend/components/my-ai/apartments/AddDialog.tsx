'use client';

import { useEffect, useMemo, useState } from 'react';
import { createApartment, getAptDistricts, searchAptComplexes } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { AptCandidate, AptDistrict, filterCandidates, shortDate } from '@/lib/my-ai/apartments';
import Dialog from './Dialog';
import WatchFields, { fieldLabel, fromFieldsForm, toFieldsForm } from './WatchFields';

const SHOWN = 50;
const idOf = (c: AptCandidate) => `${c.umd}|${c.jibun}|${c.key}`;

export default function AddDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [districts, setDistricts] = useState<AptDistrict[]>([]);
  const [sido, setSido] = useState('');
  const [code, setCode] = useState('');
  const [list, setList] = useState<AptCandidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<AptCandidate | null>(null);
  const [area, setArea] = useState('');
  const [fields, setFields] = useState(toFieldsForm());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const begin = useLatest();

  useEffect(() => {
    getAptDistricts().then((r) => setDistricts(r.data)).catch((e: Error) => setError(e.message));
  }, []);
  const sidos = useMemo(() => [...new Set(districts.map((d) => d.sido))], [districts]);
  const matches = useMemo(() => filterCandidates(list ?? [], text), [list, text]);

  function reset() { setList(null); setPicked(null); setArea(''); setText(''); setError(''); }
  async function search(next: string) {
    const isLatest = begin();
    setCode(next);
    reset();
    setSearching(!!next);
    if (!next) return;
    try {
      const { data } = await searchAptComplexes(next);
      if (isLatest()) setList(data);
    } catch (e) {
      if (isLatest()) setError((e as Error).message);
    } finally {
      if (isLatest()) setSearching(false);
    }
  }
  function pick(c: AptCandidate) {
    setPicked(c);
    setArea(c.areas.length === 1 ? String(c.areas[0]) : '');
  }
  async function save() {
    const values = fromFieldsForm(fields);
    if (!picked || !area || !values) return;
    setSaving(true);
    setError('');
    try {
      await createApartment({ ...values, lawd_cd: code, umd: picked.umd, jibun: picked.jibun, key: picked.key, area_group: Number(area) });
      onAdded();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Dialog title="관심 단지 추가" onClose={onClose} footer={<>
      <button type="button" className="ui-btn" onClick={onClose}>취소</button>
      <button type="button" className="ui-btn ui-btn-primary" onClick={save} disabled={saving || !picked || !area || !fromFieldsForm(fields)} aria-busy={saving}>{saving ? '추가 중' : '추가'}</button>
    </>}>
      <div className="ui-cols-2" style={{ gap: 12 }}>
        <label>
          <span style={fieldLabel}>시·도</span>
          <select className="ui-input" value={sido} onChange={(e) => { setSido(e.target.value); search(''); }}>
            <option value="">고르기</option>
            {sidos.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>
          <span style={fieldLabel}>시·군·구</span>
          <select className="ui-input" value={code} disabled={!sido} onChange={(e) => search(e.target.value)}>
            <option value="">고르기</option>
            {districts.filter((d) => d.sido === sido).map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
        </label>
      </div>

      <div aria-live="polite" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
        {searching && '최근 6개월 거래에서 단지를 찾는 중입니다. 처음 여는 지역은 1분쯤 걸릴 수 있습니다.'}
        {list?.length === 0 && '최근 6개월 거래가 없습니다. 행정구역이 바뀐 곳이면 다른 이름으로 골라 보세요.'}
      </div>

      {!!list?.length && (
        <div>
          <label>
            <span style={fieldLabel}>단지</span>
            <input className="ui-input" placeholder="동이나 단지 이름으로 찾기" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div role="group" aria-label="단지 목록" style={{ maxHeight: 208, overflowY: 'auto', marginTop: 8, border: '1px solid var(--border)', borderRadius: 8 }}>
            {matches.slice(0, SHOWN).map((c) => (
              <button key={idOf(c)} type="button" className="ui-row" aria-pressed={!!picked && idOf(picked) === idOf(c)} onClick={() => pick(c)}
                style={{ display: 'block', boxSizing: 'border-box', width: '100%', padding: '8px 12px', border: 0, borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text)', ...(picked && idOf(picked) === idOf(c) ? { background: 'var(--surface-pressed)', fontWeight: 600 } : {}) }}>
                <span style={{ display: 'block', fontSize: 13, lineHeight: '20px' }}>{c.name}</span>
                <span style={{ display: 'block', fontSize: 12, lineHeight: '16px', fontWeight: 400, color: 'var(--text-muted)' }}>
                  {c.umd} {c.jibun}{c.build_year ? ` · ${c.build_year}년` : ''} · 매매 {c.sales}건 · 전월세 {c.rents}건 · 최근 {shortDate(c.last_date)}
                </span>
              </button>
            ))}
            {!matches.length && <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>찾는 단지가 없습니다. 최근 6개월 안에 거래가 있는 단지만 나옵니다.</div>}
          </div>
          {matches.length > SHOWN && <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>{matches.length}개 중 {SHOWN}개만 보입니다. 이름을 더 적어 주세요.</div>}
        </div>
      )}

      {picked && (
        <>
          <label>
            <span style={fieldLabel}>전용면적</span>
            <select className="ui-input" value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">고르기</option>
              {picked.areas.map((a) => <option key={a} value={a}>{a}㎡</option>)}
            </select>
          </label>
          <WatchFields value={fields} onChange={setFields} />
        </>
      )}
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</div>}
    </Dialog>
  );
}
