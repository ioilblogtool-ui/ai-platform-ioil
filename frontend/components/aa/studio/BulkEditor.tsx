'use client';

// 여러 개를 골랐을 때의 Inspector: 적은 칸만 고른 것 모두에 한 번에 적용한다 (되돌리기도 한 번).
import { useId, useMemo, useState } from 'react';
import type { PropertyDef } from '@/lib/aa/architecture-types';
import { bulkErrors, bulkTarget, propertyValue, RELATION_FIELDS, relationValue, sharedProperties, sharedValue, type BulkChanges } from '@/lib/aa/bulk-edit';
import { BASES } from '@/lib/aa/basis';
import { componentPlacements, type RequirementTarget } from '@/lib/aa/model-ops';
import { useStudio } from '@/lib/aa/studio-store';
import { fieldStyle, type InspectorEdits } from './SchemaForm';

const muted: React.CSSProperties = { color: 'var(--text-secondary)', fontSize: 12, lineHeight: 1.5 };
const KEEP = '__keep';

export default function BulkEditor({ edits }: { edits: InspectorEdits }) {
  const s = useStudio();
  const [draft, setDraft] = useState<Record<string, string>>({});   // technology · property:키 · relation:키
  const [message, setMessage] = useState<string | null>(null);
  const model = s.model!;
  const target = useMemo(() => bulkTarget(model, s.viewId, s.selectedNodeIds, s.selectedEdgeIds), [model, s.viewId, s.selectedNodeIds, s.selectedEdgeIds]);
  const { componentIds, relationIds } = target;
  const definitions = useMemo(() => sharedProperties(model, s.registry, componentIds), [model, s.registry, componentIds]);
  const components = componentIds.map((id) => model.components[id]);
  const relations = relationIds.map((id) => model.relations[id]);
  const elsewhere = componentIds.filter((id) => componentPlacements(model, id).length > 1).length;
  const otherEdges = s.selectedEdgeIds.length - relationIds.length;
  const suggestions = [...new Set(components.flatMap((c) => s.registry?.types[c.type]?.technologies ?? []))];

  const changes: BulkChanges = { properties: {}, relation: {} };
  for (const [key, raw] of Object.entries(draft)) {
    if (key === 'technology' || key === 'basis' || key === 'relationBasis') changes[key] = raw;
    else if (key.startsWith('property:')) changes.properties![key.slice(9)] = raw;
    else (changes.relation as Record<string, string>)[key.slice(9)] = raw;
  }
  const errors = bulkErrors(definitions, changes);
  const count = Object.keys(draft).length;
  const locked = Boolean(s.recovery) || s.importing || s.reloading;

  const set = (key: string, raw: string | null) => {
    setMessage(null);
    setDraft((cur) => { const next = { ...cur }; if (raw === null) delete next[key]; else next[key] = raw; return next; });
  };
  const apply = () => {
    edits.flush();
    const changed = s.bulkEdit(target, changes);
    setDraft({});
    setMessage(changed ? `${changed}개를 바꿨습니다. 되돌리기 한 번으로 돌아갑니다.` : '이미 같은 값이라 바뀐 것이 없습니다.');
  };
  const field = (key: string, label: string, values: string[], more: { options?: { value: string; label: string }[]; multiline?: boolean; list?: string[]; hint?: string } = {}) => (
    <BulkField key={key} name={key} label={label} values={values} draft={draft[key]} error={errors[key]} onChange={(raw) => set(key, raw)} {...more} />
  );
  const bases = { options: BASES.map((b) => ({ value: b.key, label: b.label })) };
  const forDefinition = (def: PropertyDef) => field(`property:${def.key}`, def.label, components.map((c) => propertyValue(c.properties?.[def.key])), {
    options: (def.type === 'enum' ? def.options ?? [] : def.type === 'boolean' ? ['true', 'false'] : undefined)?.map((value) => ({ value, label: value })),
    multiline: def.type === 'text' || def.type === 'list',
  });

  return (
    <div data-testid="aa-bulk" style={{ display: 'grid', gap: 12 }}>
      <div>
        <strong data-testid="aa-inspector-multi">{s.selectedNodeIds.length + s.selectedEdgeIds.length}개 선택됨</strong>
        <div style={{ ...muted, marginTop: 4 }}>노드 {s.selectedNodeIds.length} · 연결 {s.selectedEdgeIds.length}</div>
      </div>
      {(components.length > 0 || relations.length > 0) && <div style={muted}>적은 칸만 바뀝니다. 나머지는 그대로 둡니다.</div>}

      {components.length > 0 && <section aria-label="컴포넌트 한꺼번에 고치기" style={{ display: 'grid', gap: 10 }}>
        <strong>컴포넌트 {components.length}개</strong>
        {elsewhere > 0 && <div style={muted}>{elsewhere}개는 다른 화면에도 있어 그곳에서도 함께 바뀝니다.</div>}
        {field('technology', '기술', components.map((c) => c.technology ?? ''), { list: suggestions })}
        {field('basis', '근거', components.map((c) => c.basis ?? ''), bases)}
        {definitions.map(forDefinition)}
        {!definitions.length && <div style={muted}>고른 유형이 함께 가진 속성이 없습니다.</div>}
      </section>}

      {relations.length > 0 && <section aria-label="연결 한꺼번에 고치기" style={{ display: 'grid', gap: 10 }}>
        <strong>호출 연결 {relations.length}개</strong>
        {RELATION_FIELDS.map((f) => field(`relation:${f.key}`, f.label, relations.map((r) => relationValue(r, f.key)), { options: f.options, hint: f.hint }))}
        {field('relationBasis', '근거', relations.map((r) => r.basis ?? ''), bases)}
      </section>}
      {otherEdges > 0 && <div style={muted}>호출이 아닌 연결 {otherEdges}개는 여기서 바꾸지 않습니다.</div>}

      {(components.length > 0 || relations.length > 0) && <div style={{ position: 'sticky', bottom: -16, margin: '0 -16px', padding: '10px 16px', background: 'var(--bg)', borderTop: '1px solid var(--border)', display: 'grid', gap: 6 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="ui-btn ui-btn-primary ui-btn-sm" disabled={!count || Object.keys(errors).length > 0 || locked} onClick={apply} data-testid="aa-bulk-apply">{count ? `${count}칸 적용` : '적용'}</button>
          {count > 0 && <button className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setDraft({})}>적은 것 지우기</button>}
        </div>
        {message && <div role="status" data-testid="aa-bulk-message" style={muted}>{message}</div>}
      </div>}

      {components.length > 0 && <BulkRequirements target="components" ids={componentIds} locked={locked} edits={edits} />}
      {relations.length > 0 && <BulkRequirements target="relations" ids={relationIds} locked={locked} edits={edits} />}
    </div>
  );
}

function BulkField({ name, label, values, draft, error, onChange, options, multiline, list, hint }: {
  name: string; label: string; values: string[]; draft?: string; error?: string; onChange: (raw: string | null) => void;
  options?: { value: string; label: string }[]; multiline?: boolean; list?: string[]; hint?: string;
}) {
  const id = useId();
  const now = sharedValue(values);
  const text = (value: string) => options?.find((o) => o.value === value)?.label ?? value.replace(/\n/g, ', ');
  const current = 'mixed' in now ? `여러 값 ${now.mixed}가지` : now.value ? text(now.value) : '비어 있음';
  const clearable = values.some(Boolean);
  const common = { id, 'aria-invalid': Boolean(error), 'aria-describedby': `${id}-more`, style: fieldStyle, 'data-testid': `aa-bulk-${name.replace(':', '-')}` };
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <label htmlFor={id}>{label}</label>
      {options ? (
        <select {...common} value={draft ?? KEEP} onChange={(e) => onChange(e.target.value === KEEP ? null : e.target.value)}>
          <option value={KEEP}>그대로 ({current})</option>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          {clearable && <option value="">비우기</option>}
        </select>
      ) : <>
        {multiline
          ? <textarea {...common} rows={3} value={draft ?? ''} placeholder={draft === '' ? '비움' : current} onChange={(e) => onChange(e.target.value || null)} />
          : <input {...common} value={draft ?? ''} placeholder={draft === '' ? '비움' : current} list={list?.length ? `${id}-list` : undefined} onChange={(e) => onChange(e.target.value || null)} />}
        {list && list.length > 0 && <datalist id={`${id}-list`}>{list.map((value) => <option key={value} value={value} />)}</datalist>}
        {clearable && draft === undefined && <button type="button" className="ui-link" style={{ justifySelf: 'start', fontSize: 12 }} aria-label={`${label} 비우기`} onClick={() => onChange('')}>값 비우기</button>}
        {draft === '' && <button type="button" className="ui-link" style={{ justifySelf: 'start', fontSize: 12 }} aria-label={`${label} 그대로 두기`} onClick={() => onChange(null)}>비우지 않고 그대로 두기</button>}
      </>}
      <span id={`${id}-more`} style={error ? { color: 'var(--danger)', fontSize: 12 } : muted} role={error ? 'alert' : undefined}>{error ?? (draft !== undefined ? hint : undefined)}</span>
    </div>
  );
}

/** 요구사항은 고르면 바로 모두에 연결한다. 일부에만 있는 것은 몇 개에 있는지 보인다 */
function BulkRequirements({ target, ids, locked, edits }: { target: RequirementTarget; ids: string[]; locked: boolean; edits: InspectorEdits }) {
  const model = useStudio((s) => s.model)!;
  const requirements = useStudio((s) => s.requirements);
  const link = useStudio((s) => s.bulkLinkRequirement);
  const [choice, setChoice] = useState('');
  const counts = new Map<string, number>();
  for (const id of ids) for (const req of model[target][id]?.requirementIds ?? []) counts.set(req, (counts.get(req) ?? 0) + 1);
  const linked = requirements.filter((r) => counts.has(r.id));
  const candidates = requirements.filter((r) => r.status === 'active' && !counts.has(r.id));
  const run = (reqId: string, on: boolean) => { edits.flush(); link(target, ids, reqId, on); };
  const name = target === 'components' ? '컴포넌트' : '연결';
  if (!requirements.length) return null;
  return (
    <section aria-label={`${name}의 요구사항`} data-testid={`aa-bulk-requirements-${target}`} style={{ display: 'grid', gap: 7 }}>
      <strong>{name}의 요구사항</strong>
      {linked.map((r) => (
        <div key={r.id} style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          <span style={{ flex: 1, minWidth: 0 }}><b>{r.code}</b> {r.title}<span style={muted}> · {counts.get(r.id)}/{ids.length}</span></span>
          {counts.get(r.id)! < ids.length && r.status === 'active' && <button className="ui-btn ui-btn-sm" disabled={locked} aria-label={`${r.code} 모두에 연결`} onClick={() => run(r.id, true)}>모두 연결</button>}
          <button className="ui-btn ui-btn-sm" disabled={locked} aria-label={`${r.code} 모두에서 해제`} onClick={() => run(r.id, false)}>해제</button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <select style={{ ...fieldStyle, flex: 1, minWidth: 0 }} value={choice} aria-label={`${name}에 연결할 요구사항`} disabled={!candidates.length || locked} onChange={(e) => setChoice(e.target.value)}>
          <option value="">{candidates.length ? '요구사항 선택…' : '더 연결할 요구사항이 없습니다'}</option>
          {candidates.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.title}</option>)}
        </select>
        <button className="ui-btn ui-btn-sm" disabled={!choice || locked} onClick={() => { run(choice, true); setChoice(''); }}>{ids.length}개에 연결</button>
      </div>
    </section>
  );
}
