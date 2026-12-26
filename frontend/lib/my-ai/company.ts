// 채용 화면의 회사 정보(위치·임직원·실적·복지). 값은 companies.json에 있고 모두 출처가 붙는다.

export interface Sourced<T> { value: T; source: string }
export interface Money extends Sourced<number> { /** 억원 */ year: number; /** 연결·별도. 출처에 없으면 빈 문자열 */ basis: string; /** 금융사는 매출 대신 영업수익 */ label?: string }
export interface Company {
  /** 공고의 회사 이름과 같아야 한다 */
  name: string;
  hq: Sourced<string> | null;
  employees: (Sourced<number> & { asOf: string }) | null;
  revenue: Money | null;
  operatingProfit: Money | null;
  benefits: string[];
  benefitsSource: string | null;
  /** 숫자를 읽을 때 알아야 할 점 */
  note?: string;
}

export const findCompany = (companies: Company[], name: string): Company | null => companies.find((c) => c.name === name) ?? null;

/** 억원 → "1조 2,345억원" */
export function formatMoney(eok: number): string {
  const abs = Math.abs(eok);
  const jo = Math.floor(abs / 10000);
  const rest = abs % 10000;
  const text = [jo ? `${jo.toLocaleString('ko-KR')}조` : '', rest || !jo ? `${rest.toLocaleString('ko-KR')}억` : ''].filter(Boolean).join(' ');
  return `${eok < 0 ? '-' : ''}${text}원`;
}

export interface Fact { label: string; value: string; when: string; source: string | null }
/** 화면에 보일 줄. 확인하지 못한 값도 빠뜨리지 않고 "확인하지 못함"으로 보인다 */
export function companyFacts(c: Company): Fact[] {
  const missing = (label: string): Fact => ({ label, value: '확인하지 못함', when: '', source: null });
  const money = (label: string, m: Money | null): Fact => (m
    ? { label: m.label ?? label, value: `${formatMoney(m.value)}${label === '영업이익' && m.value < 0 ? ' (손실)' : ''}`, when: [`${m.year}년`, m.basis].filter(Boolean).join(' '), source: m.source }
    : missing(label));
  return [
    c.hq ? { label: '본사', value: c.hq.value, when: '', source: c.hq.source } : missing('본사'),
    c.employees ? { label: '임직원', value: `${c.employees.value.toLocaleString('ko-KR')}명`, when: `${c.employees.asOf.replace('-', '.')} 기준`, source: c.employees.source } : missing('임직원'),
    money('매출', c.revenue),
    money('영업이익', c.operatingProfit),
  ];
}

export const mapUrl = (address: string) => `https://map.naver.com/p/search/${encodeURIComponent(address)}`;
