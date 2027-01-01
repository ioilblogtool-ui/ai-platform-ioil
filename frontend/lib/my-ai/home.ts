// 나만의 AI 홈의 '확인할 일' 순서·문구·이동할 주소 (런타임 import 없음, Node 테스트 대상).
// 무엇을 알릴지는 backend/lib/myHome.js가 정한다.

export type TodoKind = 'recruit_deadline' | 'snapshot_due' | 'budget_over' | 'recruit_new' | 'apt_new' | 'record_gap';
export interface TodoItem {
  id?: string; title?: string; deadline?: string; daysLeft?: number; count?: number; at?: string; more?: number;
  month?: string; last?: string; closing?: boolean; category?: string; over?: number; module?: string; days?: number;
}
export interface TodoGroup { kind: TodoKind; total: number; items: TodoItem[] }
type LastRecord = { date: string; title: string };
/** 기록이 하나도 없으면 null */
export interface MyWidgets {
  learning: { minutes: number; days: number; before: number } | null;
  health: { exerciseDays: number; sleep: number | null; weight: number | null } | null;
  career: { year: number; last: LastRecord } | null;
  parenting: { recent: number; last: LastRecord } | null;
  portfolio: { count: number; value: number; profit: number; rate: number | null } | null;
  recruit: { interested: number; fresh: number } | null;
  content: { waiting: number; testing: number; fresh: number } | null;
  realestate: { count: number; sale: { name: string; price: number; date: string } | null } | null;
  news: { title: string; at: string } | null;
}
/** GET /api/my-ai/home. 켜지 않았거나 못 불러온 모듈의 숫자는 null */
export interface MyHome {
  groups: TodoGroup[];
  numbers: {
    netWorth: { value: number; date: string | null; mom: number | null } | null;
    goal: { name: string; target: number; rate: number; achieved: boolean } | null;
    month: { income: number; expense: number; saving: number; target: number | null; budget: { total: number; spent: number } | null } | null;
  };
  trends: { assets: { month: string; value: number | null }[]; budget: { month: string; income: number; expense: number; balance: number }[] };
  widgets: Partial<MyWidgets>;
  failed: string[];
}
export interface TodoRow { key: string; label: string; tone: 'warning' | 'normal'; title: string; when: string; href: string }

const RECORD_NAME: Record<string, string> = { budget: '가계부', learning: '학습', health: '건강', career: '커리어', parenting: '육아' };
const shortDate = (date = '') => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;
const localDate = (iso = '') => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`; };

/** 모듈의 주소. 커리어는 날짜별 기록 탭을 연다 */
export const modulePath = (key: string) => (key === 'career' ? '/my-ai/career?tab=records' : `/my-ai/${key}`);

/** 1.2억 원 / 340만 원 / 9,000원 */
export function shortWon(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(1)}억 원`;
  if (abs >= 1e4) return `${sign}${Math.round(abs / 1e4).toLocaleString('ko-KR')}만 원`;
  return `${sign}${abs.toLocaleString('ko-KR')}원`;
}

/** 급한 순서. 목록은 이 순서로 보인다 */
const KINDS: { kind: TodoKind; href: string; row: (i: TodoItem) => Pick<TodoRow, 'label' | 'title' | 'when'> & Partial<Pick<TodoRow, 'tone' | 'href'>> }[] = [
  { kind: 'recruit_deadline', href: '/my-ai/recruit?f=interest&sort=due',
    row: (i) => ({ label: i.daysLeft ? `마감 ${i.daysLeft}일 전` : '오늘 마감', tone: 'warning', title: i.title ?? '', when: shortDate(i.deadline) }) },
  { kind: 'budget_over', href: '/my-ai/budget',
    row: (i) => ({ label: '예산 초과', tone: 'warning', title: `이번 달 ${i.category} ${shortWon(i.over ?? 0)} 초과${(i.count ?? 1) > 1 ? ` (다른 카테고리 ${i.count! - 1}개도 초과)` : ''}`, when: '' }) },
  { kind: 'snapshot_due', href: '/my-ai/assets',
    row: (i) => ({ label: '자산 정산', title: i.closing ? `${Number(i.month?.slice(5))}월 자산 스냅샷을 넣을 때입니다` : `${Number(i.month?.slice(5))}월 자산 스냅샷이 없습니다`, when: `마지막 ${shortDate(i.last)}` }) },
  { kind: 'recruit_new', href: '/my-ai/recruit?f=good.new&sort=new',
    row: (i) => ({ label: '새 추천 공고', title: `관심 조건에 맞는 공고 ${i.count}건`, when: `${localDate(i.at)} 수집` }) },
  { kind: 'apt_new', href: '/my-ai/realestate',
    row: (i) => ({ label: '새 실거래', title: `${i.title}${i.more ? ` 외 ${i.more}곳` : ''}에서 ${i.count}건`, when: '최근 7일' }) },
  { kind: 'record_gap', href: '/my-ai',
    row: (i) => ({ label: '빠진 기록', title: `${RECORD_NAME[i.module ?? ''] ?? '기록'} 기록이 ${i.days}일째 없습니다`, when: `마지막 ${shortDate(i.last)}`, href: modulePath(i.module ?? '') }) },
];

/** 묶음 → 급한 순서의 목록. 다 보여 주지 못한 종류는 끝에 '외 n건'을 붙인다 */
export function todoRows(groups: TodoGroup[]): TodoRow[] {
  return KINDS.flatMap(({ kind, href, row }) => {
    const found = groups.filter((g) => g.kind === kind);
    const items = found.flatMap((g) => g.items).sort((a, b) => (b.days ?? 0) - (a.days ?? 0));
    const rows = items.map((item, i): TodoRow => ({ key: `${kind}-${item.id ?? item.module ?? i}`, tone: 'normal', href, ...row(item) }));
    const more = found.reduce((n, g) => n + g.total, 0) - rows.length;
    if (more > 0) rows.push({ key: `${kind}-more`, tone: 'normal', label: '', title: `외 ${more}건`, when: '', href });
    return rows;
  });
}

const hours = (minutes: number) => {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return h ? `${h}시간${m ? ` ${m}분` : ''}` : `${m}분`;
};
const lastNote = ({ date, title }: LastRecord) => `마지막 ${shortDate(date)}${title ? ` · ${title}` : ''}`;

export interface WidgetView { label: string; value: string; note: string; tone?: 'gain' | 'loss' }
const WIDGETS: { [K in keyof MyWidgets]: { empty: string; view: (w: NonNullable<MyWidgets[K]>) => WidgetView } } = {
  portfolio: { empty: '보유 종목을 넣으면 수익률이 나옵니다', view: (w) => ({
    label: '평가 수익률', value: w.rate === null ? '–' : `${w.rate < 0 ? '−' : '+'}${Math.abs(w.rate).toFixed(1)}%`,
    note: `평가액 ${shortWon(w.value)} · 종목 ${w.count}개`, tone: !w.rate ? undefined : w.rate > 0 ? 'gain' : 'loss' }) },
  realestate: { empty: '관심 단지를 넣으면 실거래가 나옵니다', view: (w) => (w.sale
    ? { label: '최근 매매', value: shortWon(w.sale.price), note: `${w.sale.name} · ${shortDate(w.sale.date)} · 관심 단지 ${w.count}곳` }
    : { label: '관심 단지', value: `${w.count}곳`, note: '최근 1년 동안 매매가 없습니다' }) },
  career: { empty: '첫 기록을 남겨 보세요', view: (w) => ({ label: '올해 기록', value: `${w.year}건`, note: lastNote(w.last) }) },
  learning: { empty: '첫 기록을 남겨 보세요', view: (w) => {
    const diff = w.minutes - w.before;
    return { label: '최근 7일', value: hours(w.minutes), note: `${w.days}일 학습 · 그 전 7일${diff ? `보다 ${diff > 0 ? '+' : '−'}${hours(Math.abs(diff))}` : '과 같음'}` };
  } },
  parenting: { empty: '첫 기록을 남겨 보세요', view: (w) => ({ label: '최근 30일 기록', value: `${w.recent}건`, note: lastNote(w.last) }) },
  health: { empty: '첫 기록을 남겨 보세요', view: (w) => ({ label: '최근 7일 운동', value: `${w.exerciseDays}일`,
    note: [w.sleep !== null && `평균 수면 ${w.sleep.toFixed(1)}시간`, w.weight !== null && `체중 ${w.weight}kg`].filter(Boolean).join(' · ') || '수면·체중 기록 없음' }) },
  news: { empty: '아직 만든 브리핑이 없습니다', view: (w) => ({ label: '최근 브리핑', value: localDate(w.at), note: w.title }) },
  content: { empty: '브랜드를 만들면 소재를 모읍니다', view: (w) => ({ label: '대기 소재', value: `${w.waiting}건`, note: `실험 중 ${w.testing}건 · 새 소재 ${w.fresh}건` }) },
  recruit: { empty: '', view: (w) => ({ label: '관심 공고', value: `${w.interested}건`, note: w.fresh ? `새 추천 공고 ${w.fresh}건` : '새 추천 공고 없음' }) },
};

/** 자산·가계부는 핵심 숫자와 차트로 보이므로 위젯이 없다 */
export const hasWidget = (key: string): key is keyof MyWidgets => Object.hasOwn(WIDGETS, key);

/** 위젯에 적을 글. 못 불러온 모듈(undefined)과 기록이 없는 모듈(null)을 구분한다 */
export function widgetView(key: keyof MyWidgets, home: MyHome | null): WidgetView {
  const data = home?.widgets[key];
  if (!home || data === undefined) return { label: '', value: '–', note: home ? '불러오지 못했습니다' : '불러오는 중' };
  if (data === null) return { label: '', value: '–', note: WIDGETS[key].empty };
  return (WIDGETS[key].view as (w: typeof data) => WidgetView)(data);
}
