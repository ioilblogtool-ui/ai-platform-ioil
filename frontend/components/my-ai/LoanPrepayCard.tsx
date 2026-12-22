'use client';

// 대출 추가 상환 계산 카드 (자산 관리 화면). 입력값만 계산하고 저장하지 않는다.
import { useId, useMemo, useState } from 'react';
import type { UserAsset } from '@/lib/api';
import { localDateString } from '@/lib/date';
import { calcPrepay, remainingMonths, REPAYMENT_METHODS, type LoanPlan, type RepaymentMethod } from '@/lib/my-ai/loan-prepay';

type Form = { balance: string; rate: string; months: string; method: RepaymentMethod; extra: string; fee: string };

const EMPTY: Form = { balance: '', rate: '', months: '', method: '원리금균등', extra: '', fee: '' };

function won(n: number) {
  return `${Math.round(n).toLocaleString()}원`;
}

function period(months: number) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m}개월`;
  return m === 0 ? `${y}년` : `${y}년 ${m}개월`;
}

function formFromLoan(loan: UserAsset): Form {
  const m = loan.metadata ?? {};
  const left = remainingMonths(m.start_date, Number(m.loan_term_years) || undefined, localDateString());
  return {
    ...EMPTY,
    balance: String(Number(loan.amount) || ''),
    rate: m.interest_rate != null ? String(m.interest_rate) : '',
    months: left != null && left > 0 ? String(left) : '',
    method: REPAYMENT_METHODS.includes(m.repayment_method) ? m.repayment_method : '원리금균등',
  };
}

export default function LoanPrepayCard({ loans }: { loans: UserAsset[] }) {
  const id = useId();
  const [loanId, setLoanId] = useState('');
  const [form, setForm] = useState<Form>(EMPTY);
  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [key]: e.target.value }));

  function pickLoan(value: string) {
    setLoanId(value);
    const loan = loans.find(l => l.id === value);
    setForm(loan ? formFromLoan(loan) : EMPTY);
  }

  const result = useMemo(() => calcPrepay(
    { balance: Number(form.balance), annualRatePct: Number(form.rate), months: Number(form.months), method: form.method },
    Number(form.extra),
    Number(form.fee || 0),
  ), [form]);

  const rows: { label: string; plan: LoanPlan }[] = result ? [
    { label: '추가 상환 안 함', plan: result.base },
    { label: form.method === '원금균등' ? '월 원금 유지 (기간 단축)' : '월 납입액 유지 (기간 단축)', plan: result.shorten },
    { label: '기간 유지 (월 납입액 감소)', plan: result.reduce },
  ] : [];
  if (result && form.method === '만기일시') rows.splice(2, 1); // 만기일시는 두 방식의 결과가 같다

  const field = (key: keyof Form, label: string, unit: string, placeholder?: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} style={st.label}>{label} ({unit})</label>
      <input id={`${id}-${key}`} className="ui-input" type="number" inputMode="decimal" min="0"
        value={form[key]} onChange={set(key)} placeholder={placeholder} />
    </div>
  );

  return (
    <div style={st.card}>
      <div style={st.title}>대출 추가 상환 계산</div>
      <div style={st.grid}>
        <div>
          <label htmlFor={`${id}-loan`} style={st.label}>대출 불러오기</label>
          <select id={`${id}-loan`} className="ui-input" value={loanId} onChange={e => pickLoan(e.target.value)}>
            <option value="">직접 입력</option>
            {loans.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        {field('balance', '남은 원금', '원')}
        {field('rate', '연 금리', '%')}
        {field('months', '남은 기간', '개월')}
        <div>
          <label htmlFor={`${id}-method`} style={st.label}>상환 방법</label>
          <select id={`${id}-method`} className="ui-input" value={form.method} onChange={set('method')}>
            {REPAYMENT_METHODS.map(m => <option key={m} value={m}>{m}상환</option>)}
          </select>
        </div>
        {field('extra', '추가 상환액', '원')}
        {field('fee', '중도상환수수료율', '%', '0')}
      </div>

      {!result ? (
        <div style={st.empty}>남은 원금·연 금리·남은 기간·추가 상환액을 넣으면 줄어드는 이자와 기간을 계산합니다.</div>
      ) : (
        <>
          <table style={st.table}>
            <thead>
              <tr>
                <th style={st.th}>방식</th>
                <th style={st.thNum}>남은 기간</th>
                <th style={st.thNum}>다음 달 납입액</th>
                <th style={st.thNum}>앞으로 낼 이자</th>
                <th style={st.thNum}>줄어드는 이자</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ label, plan }, i) => (
                <tr key={label}>
                  <td style={st.td}>{label}</td>
                  <td style={st.tdNum}>{period(plan.months)}{i > 0 && plan.months < result.base.months ? ` (−${period(result.base.months - plan.months)})` : ''}</td>
                  <td style={st.tdNum}>{won(plan.firstPayment)}</td>
                  <td style={st.tdNum}>{won(plan.totalInterest)}</td>
                  <td style={st.tdNum}>{i === 0 ? '—' : won(result.base.totalInterest - plan.totalInterest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={st.note}>
            {result.fee > 0 && <>중도상환수수료 {won(result.fee)}를 빼면 기간 단축 시 실제 절감액은 {won(result.base.totalInterest - result.shorten.totalInterest - result.fee)}입니다. </>}
            고정 금리·매달 같은 날 납입을 가정한 추정치이며, 실제 금액은 은행 계산과 다를 수 있습니다. 입력값은 저장하지 않습니다.
          </div>
        </>
      )}
    </div>
  );
}

const st: Record<string, React.CSSProperties> = {
  card:   { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px', marginBottom: 16 },
  title:  { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 14 },
  grid:   { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 16 },
  label:  { display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 5, fontWeight: 500 },
  empty:  { fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0', lineHeight: 1.8 },
  table:  { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th:     { textAlign: 'left', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', padding: '8px 10px', borderBottom: '1px solid var(--border)' },
  thNum:  { textAlign: 'right', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', padding: '8px 10px', borderBottom: '1px solid var(--border)' },
  td:     { padding: '10px', color: 'var(--text)', borderBottom: '1px solid var(--border)' },
  tdNum:  { padding: '10px', color: 'var(--text)', textAlign: 'right', fontFamily: 'var(--font-mono)', borderBottom: '1px solid var(--border)' },
  note:   { fontSize: 12, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.7 },
};
