'use client';

// 예산·목표 탭: 연간·월별 저축 목표와 카테고리별 월 예산을 정한다
import { useCallback, useEffect, useState } from 'react';
import { LoadError } from '@/components/Card';
import { useLatest } from '@/hooks/useLatest';
import { deleteSavingsGoal, getBudgetOverview, getSavingsGoal, saveCategoryBudgets, saveSavingsGoal, type BudgetOverview, type SavingsGoal } from '@/lib/api';
import { compactWon, readGoalDraft, readManwon, signedWon, toManwon } from '@/lib/my-ai/budget-plan';
import CategoryDot from './CategoryDot';
import { st } from './style';

const QUICK = [3000, 4000, 5000, 6000, 7000]; // 만원
const BLANK = Array<string>(12).fill('');

function GoalForm({ year, goal, overview, onChanged }: { year: number; goal: SavingsGoal | null; overview: BudgetOverview; onChanged: (goal: SavingsGoal | null) => void }) {
  const [annual, setAnnual] = useState(goal ? toManwon(goal.annual_amount) : '');
  const [months, setMonths] = useState(() => BLANK.map((_, i) => (goal?.month_amounts[i + 1] === undefined ? '' : toManwon(goal.month_amounts[i + 1]))));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const draft = readGoalDraft(annual, months);

  const recent = overview.trend.filter((m) => m.income > 0).slice(-3);
  const last = recent.at(-1);
  const average = recent.length ? recent.reduce((sum, m) => sum + m.balance, 0) / recent.length : null;
  const monthly = draft.ok ? draft.annual / 12 : null;
  const facts = [
    { label: '월평균 필요 저축액', value: monthly === null ? '—' : compactWon(monthly) },
    { label: '최근 월 저축 가능액', value: last ? signedWon(last.balance) : '—', sub: last && average !== null ? `${Number(last.month.slice(5))}월 · 최근 ${recent.length}개월 평균 ${signedWon(average)}` : undefined },
    { label: '월 목표 대비 차이', value: monthly === null || !last ? '—' : signedWon(last.balance - monthly) },
    { label: '목표 충족률', value: monthly === null || !last ? '—' : `${((last.balance / monthly) * 100).toFixed(1)}%`, sub: '최근 월 저축 가능액 기준' },
  ];

  async function run(work: () => Promise<SavingsGoal | null>, done: string) {
    setSaving(true); setMessage(null);
    try { onChanged(await work()); setMessage({ text: done }); }
    catch (e) { setMessage({ text: e instanceof Error ? e.message : '저장하지 못했습니다.', bad: true }); }
    finally { setSaving(false); }
  }
  const save = () => draft.ok && run(async () => (await saveSavingsGoal({ year, annual_amount: draft.annual, month_amounts: draft.months })).data, '저장했습니다.');
  const remove = () => {
    if (!confirm(`${year}년 저축 목표를 지우시겠습니까? 가계부 내역은 그대로 남습니다.`)) return;
    run(async () => { await deleteSavingsGoal(year); setAnnual(''); setMonths(BLANK); return null; }, '목표를 지웠습니다.');
  };

  return (
    <section style={st.card} aria-label="저축 목표 설정">
      <div style={st.head}>{year}년 저축 목표</div>
      <label style={{ display: 'block', maxWidth: 260 }}>
        <span style={st.label}>연간 목표 금액 (만원)</span>
        <input className="ui-input" inputMode="decimal" placeholder="예: 6000" value={annual} onChange={(e) => setAnnual(e.target.value)} style={{ width: '100%' }} />
      </label>
      <div role="group" aria-label="목표 금액 빠른 선택" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        {QUICK.map((amount) => (
          <button key={amount} type="button" className="ui-btn ui-btn-sm" aria-pressed={readManwon(annual) === amount * 10_000} onClick={() => setAnnual(String(amount))}>{amount.toLocaleString('ko-KR')}만</button>
        ))}
      </div>
      <div className="ui-cols-4" style={{ gap: 16, margin: '16px 0' }}>
        {facts.map((f) => <div key={f.label}><div style={st.label}>{f.label}</div><div style={st.value}>{f.value}</div>{f.sub && <div style={st.note}>{f.sub}</div>}</div>)}
      </div>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>월별 목표 (만원)</div>
      <div style={{ ...st.note, marginBottom: 10 }}>상여금이나 여행처럼 다른 달만 적으세요. 비워 둔 달은 남은 금액을 고르게 나눕니다.</div>
      <div className="ui-cols-4" style={{ gap: 10 }}>
        {months.map((text, i) => (
          <label key={i}>
            <span style={st.label}>{i + 1}월</span>
            <input className="ui-input" inputMode="decimal" value={text} style={{ width: '100%' }}
              placeholder={draft.ok && draft.each !== null ? `${Math.round(draft.each / 10_000).toLocaleString('ko-KR')} (자동)` : ''}
              onChange={(e) => setMonths((all) => all.map((v, j) => (j === i ? e.target.value : v)))} />
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
        <button className="ui-btn ui-btn-primary" disabled={!draft.ok || saving} onClick={save}>{saving ? '저장 중' : '목표 저장'}</button>
        {goal && <button className="ui-btn" disabled={saving} onClick={remove}>목표 지우기</button>}
        {draft.ok === false && draft.error ? <span role="alert" style={st.error}>{draft.error}</span>
          : message && <span role={message.bad ? 'alert' : 'status'} style={message.bad ? st.error : st.note}>{message.text}</span>}
      </div>
    </section>
  );
}

function BudgetForm({ overview, onSaved }: { overview: BudgetOverview; onSaved: () => Promise<void> }) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const rows = [...overview.categories, ...added.filter((a) => !overview.categories.some((c) => c.category === a)).map((category) => ({ category, spent: 0, budget: null, source: null }))];
  const saved = (c: (typeof rows)[number]) => (c.source === 'set' ? toManwon(c.budget ?? 0) : '');
  const changed = rows.filter((c) => edits[c.category] !== undefined && readManwon(edits[c.category]) !== readManwon(saved(c)));
  const wrong = changed.find((c) => Number.isNaN(readManwon(edits[c.category])));

  async function save() {
    setSaving(true); setMessage(null);
    try {
      await saveCategoryBudgets(changed.map((c) => ({ category: c.category, amount: readManwon(edits[c.category]) })));
      await onSaved();
      setEdits({}); setAdded([]); setMessage({ text: '저장했습니다.' });
    } catch (e) { setMessage({ text: e instanceof Error ? e.message : '저장하지 못했습니다.', bad: true }); }
    finally { setSaving(false); }
  }
  function add() {
    const category = name.trim();
    if (category && !rows.some((c) => c.category === category)) setAdded((all) => [...all, category]);
    setName('');
  }

  return (
    <section style={st.card} aria-label="카테고리별 월 예산">
      <div style={st.head}>카테고리별 월 예산 (만원)</div>
      <div style={{ ...st.note, marginBottom: 12 }}>매달 같은 예산을 쓰고, 지난달을 볼 때도 지금 정한 예산과 견줍니다. 비워 두면 켜 둔 고정비의 합을 예산으로 씁니다.</div>
      <div className="ui-cols-3" style={{ gap: 10 }}>
        {rows.map((c) => (
          <label key={c.category}>
            <span style={st.label}><CategoryDot category={c.category} />{c.category} · 이번 달 {compactWon(c.spent)}</span>
            <input className="ui-input" inputMode="decimal" style={{ width: '100%' }} value={edits[c.category] ?? saved(c)}
              placeholder={c.source === 'fixed' ? `${toManwon(c.budget ?? 0)} (고정비)` : '예산 없음'}
              onChange={(e) => setEdits((all) => ({ ...all, [c.category]: e.target.value }))} />
          </label>
        ))}
      </div>
      <form style={{ display: 'flex', gap: 8, marginTop: 14, maxWidth: 360 }} onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="ui-input" aria-label="추가할 카테고리" placeholder="다른 카테고리" maxLength={50} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <button className="ui-btn" disabled={!name.trim()}>카테고리 추가</button>
      </form>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
        <button className="ui-btn ui-btn-primary" disabled={!changed.length || !!wrong || saving} onClick={save}>{saving ? '저장 중' : '예산 저장'}</button>
        {wrong ? <span role="alert" style={st.error}>{wrong.category} 예산을 숫자로 입력해주세요.</span>
          : message && <span role={message.bad ? 'alert' : 'status'} style={message.bad ? st.error : st.note}>{message.text}</span>}
      </div>
    </section>
  );
}

export default function PlanTab({ year, today }: { year: number; today: { year: number; month: number } }) {
  const [goal, setGoal] = useState<{ year: number; value: SavingsGoal | null } | null>(null);
  const [overview, setOverview] = useState<BudgetOverview | null>(null);
  const [error, setError] = useState('');
  const begin = useLatest();
  const { year: thisYear, month: thisMonth } = today;

  const loadOverview = useCallback(async () => { setOverview((await getBudgetOverview(thisYear, thisMonth)).data); }, [thisYear, thisMonth]);
  const load = useCallback(async () => {
    const isLatest = begin();
    setError('');
    try {
      const [res] = await Promise.all([getSavingsGoal(year), loadOverview()]);
      if (isLatest()) setGoal({ year, value: res.data });
    } catch (e) { if (isLatest()) setError(e instanceof Error ? e.message : '잠시 후 다시 시도하세요'); }
  }, [year, begin, loadOverview]);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError what="목표와 예산을" message={error} onRetry={load} />;
  if (goal?.year !== year || !overview) return <div style={{ ...st.note, textAlign: 'center', padding: 60 }}>불러오는 중...</div>;
  return (
    <>
      <GoalForm key={year} year={year} goal={goal.value} overview={overview} onChanged={(value) => setGoal({ year, value })} />
      <BudgetForm overview={overview} onSaved={loadOverview} />
    </>
  );
}
