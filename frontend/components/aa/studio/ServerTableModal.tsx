'use client';

// 서버 표 넣기: Excel에서 복사한 목록을 붙여넣고, 열을 맞추고, 묶인 결과를 본 뒤 새 Deployment 배치안으로 만든다.
// 표 원문은 이 화면에서만 읽는다. 묶은 결과만 설계로 저장된다. 계산은 lib/aa/server-table.ts.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import Button from '@/components/Button';
import { newId } from '@/lib/aa/ids';
import { insertFailure } from '@/lib/aa/import-outcome';
import { VARIANT_MAX } from '@/lib/aa/model-ops';
import { FIELDS, guessHeader, guessMapping, insertServers, parseTable, readServers, serverFragment, tableError, type Field, type Mapping } from '@/lib/aa/server-table';
import { IMPORT_MAX_COMPONENTS, useStudio } from '@/lib/aa/studio-store';
import { fieldStyle } from './SchemaForm';

const SHOWN_GROUPS = 100, SHOWN_ROWS = 4;
const muted: CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 };
const cell: CSSProperties = { padding: '6px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left', whiteSpace: 'nowrap', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' };
const number: CSSProperties = { ...cell, textAlign: 'right' };
const box: CSSProperties = { border: '1px solid var(--border)', borderRadius: 8, overflow: 'auto' };

export default function ServerTableModal({ flushEdits, onClose, onInserted }: { flushEdits: () => void; onClose: () => void; onInserted: () => void }) {
  const model = useStudio((s) => s.model);
  const [text, setText] = useState('');
  const [headerChoice, setHeader] = useState<number | null>(null);
  const [mappingChoice, setMapping] = useState<Mapping | null>(null);
  const [fillDown, setFillDown] = useState(false);
  const [names, setNames] = useState(false);
  const [ips, setIps] = useState(false);
  const [variant, setVariant] = useState('서버 목록');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const rows = useMemo(() => parseTable(text), [text]);
  const limit = tableError(rows);
  const usable = rows.length > 1 && !limit;
  const header = headerChoice ?? guessHeader(rows);
  const mapping = useMemo(() => mappingChoice ?? guessMapping(rows[header] ?? []), [mappingChoice, rows, header]);
  const table = useMemo(() => (usable ? readServers(rows, header, mapping, fillDown) : null), [usable, rows, header, mapping, fillDown]);
  const groups = table?.groups ?? [];
  const servers = groups.reduce((n, g) => n + g.count, 0);
  const total = (key: 'cpu' | 'memory') => Math.round(groups.reduce((n, g) => n + (g[key] ?? 0) * g.count, 0) * 100) / 100;
  const unknown = groups.reduce((n, g) => n + (g.cpu === null || g.memory === null ? g.count : 0), 0);
  // 환경 상자도 컴포넌트다
  const adding = groups.length + new Set(groups.map((g) => g.env.toLowerCase()).filter(Boolean)).size;
  const room = IMPORT_MAX_COMPONENTS - Object.keys(model?.components ?? {}).length;
  const tooMany = adding > room;

  function choose(index: number, field: Field | null) {
    setMapping(mapping.map((f, i) => (i === index ? field : f === field ? null : f)));
  }

  async function insert() {
    flushEdits();
    setMessage(null);
    const state = useStudio.getState();
    const fragment = serverFragment(groups, { variant, names, ips }, newId);
    setBusy(true);
    try {
      const outcome = await state.applyImport((latest) => insertServers(latest, fragment));
      if (outcome.status !== 'saved') { setMessage(insertFailure(outcome)); return; }
      useStudio.setState({ viewId: fragment.view.id, panel: 'canvas', selectedNodeIds: [], selectedEdgeIds: [], focusNodeId: fragment.view.nodes[0]?.id ?? null });
      onInserted();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="서버 표 넣기" data-testid="aa-server-table"
        style={{ width: 'min(1120px, 94vw)', height: 'min(860px, 92vh)', display: 'flex', flexDirection: 'column', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <b style={{ fontSize: 16 }}>서버 표 넣기</b>
          <span style={{ ...muted, flex: 1 }}>같은 서버끼리 묶어 새 Deployment 배치안을 만듭니다</span>
          <Button variant="ghost" onClick={onClose} disabled={busy}>닫기</Button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'grid', gap: 18, alignContent: 'start' }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <b style={{ fontWeight: 600 }}>표 붙여넣기</b>
            <span style={muted}>Excel에서 제목 줄까지 골라 복사한 뒤 붙여넣으세요. 표는 이 브라우저에서만 읽고, 아래에 보이는 묶은 결과만 설계에 저장합니다.</span>
            <textarea autoFocus value={text} disabled={busy} data-testid="aa-server-table-text" spellCheck={false} wrap="off" rows={table ? 4 : 12}
              onChange={(e) => { setText(e.target.value); setHeader(null); setMapping(null); setMessage(null); }}
              placeholder={'시스템\t환경\t역할\t서버명\tOS\tCPU\t메모리(GB)\n주문\t운영\tWAS\tord-was1\tRHEL 9\t8\t32'} style={{ ...fieldStyle, fontFamily: 'monospace', fontSize: 12, resize: 'vertical' }} />
          </label>
          {limit && <div role="alert" style={{ color: 'var(--danger)' }}>{limit}</div>}
          {rows.length === 1 && <div style={muted}>제목 줄 아래에 서버가 한 줄 이상 있어야 합니다.</div>}

          {table && <>
            <section style={{ display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600, flex: 1 }}>열 맞추기</h3>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>제목 줄
                  <select value={header} disabled={busy} style={{ ...fieldStyle, width: 72 }} onChange={(e) => { setHeader(Number(e.target.value)); setMapping(null); }}>
                    {rows.slice(0, 20).map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
                  </select>
                </label>
              </div>
              <div style={box}>
                <table style={{ borderCollapse: 'collapse', fontSize: 12, minWidth: '100%' }}>
                  <thead>
                    <tr>{mapping.map((field, i) => <th key={i} style={{ ...cell, minWidth: 116 }}>
                      <select aria-label={`${i + 1}번째 열 ${rows[header][i]}`} value={field ?? ''} disabled={busy} onChange={(e) => choose(i, (e.target.value || null) as Field | null)}
                        style={{ ...fieldStyle, fontSize: 12, padding: '5px 6px', ...(field ? {} : { color: 'var(--text-muted)' }) }}>
                        <option value="">쓰지 않음</option>
                        {(Object.keys(FIELDS) as Field[]).map((f) => <option key={f} value={f}>{FIELDS[f]}</option>)}
                      </select>
                    </th>)}</tr>
                    <tr>{rows[header].map((title, i) => <th key={i} style={{ ...cell, fontWeight: 600 }} title={title}>{title || '–'}</th>)}</tr>
                  </thead>
                  <tbody>{rows.slice(header + 1, header + 1 + SHOWN_ROWS).map((row, r) => <tr key={r}>{row.map((v, i) => <td key={i} title={v} style={{ ...cell, color: mapping[i] ? 'var(--text)' : 'var(--text-muted)' }}>{v}</td>)}</tr>)}</tbody>
                </table>
              </div>
              {table.blanks > 0 && <Check checked={fillDown} disabled={busy} onChange={setFillDown} testId="aa-server-table-fill">
                비어 있는 시스템·환경 {table.blanks}칸을 바로 위 값으로 채우기 <span style={muted}>(병합한 셀은 첫 줄에만 값이 있습니다)</span>
              </Check>}
            </section>

            <section style={{ display: 'grid', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>묶은 결과</h3>
              <div data-testid="aa-server-table-summary" role="status">
                {table.rows.toLocaleString()}줄, 서버 {servers.toLocaleString()}대 → VM {groups.length.toLocaleString()}개
                <span style={muted}> · 합계 {total('cpu').toLocaleString()} vCPU, {total('memory').toLocaleString()} GiB{unknown > 0 && ` (${unknown.toLocaleString()}대는 비어 있는 사양이 있어 그만큼 빠짐)`}</span>
              </div>
              {tooMany && <div role="alert" style={{ color: 'var(--danger)' }}>컴포넌트 {adding}개가 필요한데 {Math.max(0, room)}개만 더 넣을 수 있습니다. 표를 나누거나, 서버마다 값이 다른 열을 &lsquo;쓰지 않음&rsquo;으로 바꿔 보세요.</div>}
              {table.skipped.length > 0 && <details open={table.skipped.length <= 5} data-testid="aa-server-table-skipped">
                <summary style={{ cursor: 'pointer', color: 'var(--warning)' }}>넣지 않는 줄 {table.skipped.length}개</summary>
                <ul style={{ ...muted, margin: '6px 0 0', paddingLeft: 18, maxHeight: 160, overflowY: 'auto' }}>{table.skipped.map((s) => <li key={s.line}>{s.line}번째 줄 · {s.reason} <span style={{ color: 'var(--text-muted)' }}>({s.text})</span></li>)}</ul>
              </details>}
              {groups.length > 0 && <div style={{ ...box, maxHeight: 280 }}>
                <table style={{ borderCollapse: 'collapse', fontSize: 12, minWidth: '100%' }}>
                  <thead><tr>{['환경', '시스템', '역할', 'OS', '미들웨어', 'DB'].map((t) => <th key={t} style={cell}>{t}</th>)}{['vCPU', '메모리(GiB)', '대수'].map((t) => <th key={t} style={number}>{t}</th>)}</tr></thead>
                  <tbody>{groups.slice(0, SHOWN_GROUPS).map((g, i) => <tr key={i}>
                    {[g.env, g.system, g.role, g.os, g.middleware, g.db].map((v, k) => <td key={k} style={cell} title={v}>{v || '–'}</td>)}
                    {[g.cpu, g.memory, g.count].map((v, k) => <td key={k} style={number}>{v ?? '–'}</td>)}
                  </tr>)}</tbody>
                </table>
              </div>}
              {groups.length > SHOWN_GROUPS && <span style={muted}>앞 {SHOWN_GROUPS}개만 보입니다. 나머지 {groups.length - SHOWN_GROUPS}개도 함께 넣습니다.</span>}
            </section>

            <section style={{ display: 'grid', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>넣는 방법</h3>
              <label style={{ display: 'grid', gap: 4, maxWidth: 360 }}>새 배치안 이름
                <input value={variant} maxLength={VARIANT_MAX} disabled={busy} onChange={(e) => { setVariant(e.target.value); setMessage(null); }} style={fieldStyle} data-testid="aa-server-table-variant" />
              </label>
              {mapping.includes('name') && <Check checked={names} disabled={busy} onChange={setNames} testId="aa-server-table-names">서버 이름을 VM 설명에 적기</Check>}
              {mapping.includes('ip') && <Check checked={ips} disabled={busy} onChange={setIps} testId="aa-server-table-ips">IP를 VM 설명에 적기</Check>}
              <span style={muted}>서버 사이의 연결은 표에 없어 만들지 않습니다. 넣은 뒤 직접 이어 주세요.</span>
            </section>
          </>}
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span role={message ? 'alert' : undefined} data-testid="aa-server-table-message" style={{ flex: 1, minWidth: 0, color: 'var(--danger)', lineHeight: 1.5 }}>{message}</span>
          <Button variant="primary" data-testid="aa-server-table-insert" disabled={busy || !model || !groups.length || tooMany || !variant.trim()} onClick={() => void insert()}>{busy ? '넣는 중…' : '배치안 만들기'}</Button>
        </div>
      </div>
    </div>
  );
}

function Check({ checked, disabled, onChange, testId, children }: { checked: boolean; disabled: boolean; onChange: (v: boolean) => void; testId: string; children: React.ReactNode }) {
  return <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', lineHeight: 1.6 }}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testId} style={{ marginTop: 4 }} /><span>{children}</span>
  </label>;
}
