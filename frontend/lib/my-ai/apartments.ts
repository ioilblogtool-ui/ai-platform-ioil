// 관심 단지: API 모양, 금액·날짜 표시, 그래프 계산
export type TradeKind = 'sale' | 'jeonse' | 'wolse';
export interface AptWatchFields { role: 'own' | 'interest'; target_kind: 'sale' | 'jeonse'; target_price: number | null; note: string }
export interface AptComplex {
  id: string; name: string; umd: string; jibun: string; district: string; build_year: number | null; areas: number[];
  ready: boolean; running: boolean; last_success_at: string | null; error: string;
}
interface LastTrade { price: number; date: string; floor: number }
interface Change { percent: number; before: number; after: number }
export interface AptSummary {
  lastSale: LastTrade | null; lastJeonse: LastTrade | null; jeonseRatio: { percent: number; sales: number; jeonses: number } | null;
  saleChange: Change | null; jeonseChange: Change | null; newTrades: number;
}
export interface AptWatchItem extends AptWatchFields { id: string; area_group: number; complex: AptComplex; summary: AptSummary }
export interface AptMonth { ym: string; sale: number | null; jeonse: number | null; sales: number; jeonses: number; wolses: number }
export interface AptTrade {
  id: string; kind: TradeKind; deal_date: string; area: number; floor: number; price: number; monthly_rent: number;
  canceled: boolean; contract: string; renewal_right: boolean; dealing: string;
}
export interface AptDetail extends AptWatchItem { monthly: AptMonth[]; trades: AptTrade[] }
export interface AptDistrict { code: string; sido: string; name: string }
export interface AptCandidate { key: string; umd: string; jibun: string; name: string; build_year: number | null; areas: number[]; sales: number; rents: number; last_date: string }

export const KIND_LABEL: Record<TradeKind, string> = { sale: '매매', jeonse: '전세', wolse: '월세' };

/** 780000000 → '7억 8,000만' */
export function formatWon(won: number): string {
  const man = Math.round(Math.abs(won) / 10_000);
  const eok = Math.floor(man / 10_000);
  const rest = man % 10_000;
  const text = [eok ? `${eok.toLocaleString()}억` : '', rest ? `${rest.toLocaleString()}만` : ''].filter(Boolean).join(' ') || '0';
  return won < 0 && man ? `-${text}` : text;
}
export const formatPrice = (t: Pick<AptTrade, 'kind' | 'price' | 'monthly_rent'>) => (t.kind === 'wolse' ? `${formatWon(t.price)} / ${formatWon(t.monthly_rent)}` : formatWon(t.price));
/** '2026-12-05' → '26.12.05' */
export const shortDate = (date: string) => date.slice(2).replaceAll('-', '.');
export const formatPercent = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;

/** 목표가 입력('7.8'억) → 원. 비었으면 null, 숫자가 아니면 undefined */
export function parseEok(text: string): number | null | undefined {
  const value = text.replace(/[,\s억]/g, '');
  if (!value) return null;
  if (!/^\d+(\.\d{1,4})?$/.test(value) || Number(value) <= 0) return undefined;
  return Math.round(Number(value) * 100_000_000);
}
export const toEok = (won: number | null) => (won === null ? '' : String(won / 100_000_000));

/** 최근 거래가가 목표가보다 얼마나 높은지. 0 이하면 목표에 닿았다 */
export function targetGap(w: Pick<AptWatchItem, 'target_kind' | 'target_price' | 'summary'>): number | null {
  const last = w.target_kind === 'sale' ? w.summary.lastSale : w.summary.lastJeonse;
  return w.target_price && last ? last.price - w.target_price : null;
}

export function filterCandidates(list: AptCandidate[], text: string): AptCandidate[] {
  const squeeze = (s: string) => s.toLowerCase().replace(/\s/g, '');
  const words = text.trim().split(/\s+/).map(squeeze).filter(Boolean);
  return list.filter((c) => words.every((w) => squeeze(`${c.umd}${c.name}${c.jibun}`).includes(w)));
}

/** 눈금: 범위를 덮는 1·2·5 간격 */
export function priceTicks(min: number, max: number, count = 4): number[] {
  const span = Math.max(max - min, max * 0.04, 10_000);
  const rough = span / count;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * base).find((s) => s >= rough)!;
  const from = Math.max(0, Math.floor(min / step) * step);
  const ticks = [from];
  while (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  if (ticks.length === 1) ticks.push(from + step);
  return ticks;
}

export interface ChartPoint { x: number; y: number }
/** 가격 그래프의 좌표. 점은 거래 하나, 선은 월별 중간값. 거래가 없으면 null */
export function priceChart(monthly: AptMonth[], trades: AptTrade[], box: { left: number; top: number; width: number; height: number }) {
  if (!monthly.length) return null;
  const index = new Map(monthly.map((m, i) => [m.ym, i]));
  const slot = box.width / monthly.length;
  // 월별 중간값과 같은 거래만 점으로 찍는다 (해제·갱신 전세 제외)
  const shown = trades.filter((t) => !t.canceled && t.kind !== 'wolse' && !(t.kind === 'jeonse' && t.contract === '갱신') && index.has(t.deal_date.slice(0, 7)));
  if (!shown.length) return null;
  const prices = shown.map((t) => t.price);
  const ticks = priceTicks(Math.min(...prices), Math.max(...prices));
  const y = (price: number) => box.top + (1 - (price - ticks[0]) / (ticks.at(-1)! - ticks[0])) * box.height;
  const monthX = (i: number) => box.left + slot * (i + 0.5);
  const line = (kind: 'sale' | 'jeonse'): ChartPoint[] => monthly.flatMap((m, i) => (m[kind] === null ? [] : [{ x: monthX(i), y: y(m[kind]) }]));
  return {
    slot, monthX, y, ticks: ticks.map((value) => ({ value, y: y(value) })),
    dots: shown.map((t) => ({ id: t.id, kind: t.kind as 'sale' | 'jeonse', x: box.left + slot * (index.get(t.deal_date.slice(0, 7))! + (Number(t.deal_date.slice(8)) - 0.5) / 31), y: y(t.price) })),
    sale: line('sale'), jeonse: line('jeonse'),
  };
}
export const linePath = (points: ChartPoint[]) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
