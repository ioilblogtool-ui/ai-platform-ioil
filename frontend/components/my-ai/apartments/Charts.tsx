'use client';

import { useEffect, useRef, useState } from 'react';
import { AptMonth, AptTrade, formatWon, linePath, priceChart } from '@/lib/my-ai/apartments';

const HEIGHT = 280;
const PAD = { left: 64, right: 44, top: 16, bottom: 28 };
const ymLabel = (ym: string) => ym.slice(2).replace('-', '.');
/** 겹치지 않을 만큼만 적는 가로축 달 */
const labelStep = (months: number, width: number) => Math.max(1, Math.ceil(months / Math.max(2, Math.floor(width / 64))));

/** 글자 크기가 줄지 않게 실제 폭으로 그린다 */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** 점은 거래 하나, 선은 월별 중간값. 매매는 진한 실선, 전세는 연한 점선 */
export function PriceChart({ monthly, trades }: { monthly: AptMonth[]; trades: AptTrade[] }) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const plot = { left: PAD.left, top: PAD.top, width: Math.max(1, width - PAD.left - PAD.right), height: HEIGHT - PAD.top - PAD.bottom };
  const chart = width ? priceChart(monthly, trades, plot) : null;
  const step = labelStep(monthly.length, plot.width);
  const month = hover === null ? null : monthly[hover];
  const lines = chart ? [
    { kind: 'sale' as const, name: '매매', points: chart.sale, color: 'var(--text)', dash: undefined },
    { kind: 'jeonse' as const, name: '전세', points: chart.jeonse, color: 'var(--text-muted)', dash: '6 4' },
  ].filter((l) => l.points.length) : [];

  return (
    <div ref={ref} style={{ position: 'relative', minHeight: HEIGHT }}>
      {width > 0 && !chart && <div style={{ padding: '112px 0', textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>이 기간에 매매나 전세 거래가 없습니다.</div>}
      {chart && (
        <svg width={width} height={HEIGHT} role="img" aria-label="매매와 전세 실거래가 추이. 자세한 값은 아래 거래 목록에 있습니다." style={{ display: 'block', touchAction: 'pan-y' }}
          onPointerMove={(e) => {
            const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - plot.left) / chart.slot);
            setHover(i >= 0 && i < monthly.length ? i : null);
          }}
          onPointerLeave={() => setHover(null)}>
          {chart.ticks.map((t) => (
            <g key={t.value}>
              <line x1={plot.left} x2={plot.left + plot.width} y1={t.y} y2={t.y} stroke="var(--border)" />
              <text x={plot.left - 8} y={t.y + 4} textAnchor="end" fontSize="12" fill="var(--text-muted)">{t.value ? `${+(t.value / 1e8).toFixed(2)}억` : '0'}</text>
            </g>
          ))}
          {monthly.map((m, i) => (monthly.length - 1 - i) % step === 0 && (
            <text key={m.ym} x={chart.monthX(i)} y={HEIGHT - 8} textAnchor="middle" fontSize="12" fill="var(--text-muted)">{ymLabel(m.ym)}</text>
          ))}
          {hover !== null && <line x1={chart.monthX(hover)} x2={chart.monthX(hover)} y1={plot.top} y2={plot.top + plot.height} stroke="var(--border-strong)" />}
          {chart.dots.map((d) => <circle key={d.id} cx={d.x} cy={d.y} r={3} fill={d.kind === 'sale' ? 'var(--text)' : 'var(--surface)'} stroke={d.kind === 'sale' ? 'none' : 'var(--text-muted)'} opacity={0.4} />)}
          {lines.map((l) => (
            <g key={l.kind}>
              <path d={linePath(l.points)} fill="none" stroke={l.color} strokeWidth={2} strokeDasharray={l.dash} strokeLinejoin="round" strokeLinecap="round" />
              <text x={l.points.at(-1)!.x + 8} y={l.points.at(-1)!.y + 4} fontSize="12" fontWeight="600" fill="var(--text)" stroke="var(--surface)" strokeWidth="3" paintOrder="stroke">{l.name}</text>
            </g>
          ))}
        </svg>
      )}
      {chart && month && hover !== null && (
        <div style={{ position: 'absolute', top: 8, left: Math.max(0, hover < monthly.length / 2 ? chart.monthX(hover) + 12 : chart.monthX(hover) - 172), boxSizing: 'border-box', width: 160, padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)', boxShadow: 'var(--shadow)', fontSize: 12, lineHeight: '18px', pointerEvents: 'none' }}>
          <strong>{month.ym.slice(0, 4)}년 {Number(month.ym.slice(5))}월</strong>
          <div>매매 {month.sale === null ? '거래 없음' : formatWon(month.sale)}</div>
          <div>전세 {month.jeonse === null ? '새 계약 없음' : formatWon(month.jeonse)}</div>
        </div>
      )}
    </div>
  );
}

const BAR_H = 44;
/** 월별 계약 건수. 셋 다 같은 눈금으로 따로 그린다 */
export function VolumeCharts({ monthly }: { monthly: AptMonth[] }) {
  const { ref, width } = useWidth();
  const plotW = Math.max(1, width - PAD.left - PAD.right);
  const slot = plotW / Math.max(1, monthly.length);
  const max = Math.max(1, ...monthly.flatMap((m) => [m.sales, m.jeonses, m.wolses]));
  const step = labelStep(monthly.length, plotW);
  return (
    <div ref={ref} style={{ minHeight: BAR_H * 3 + 24 }}>
      {width > 0 && ([['sales', '매매'], ['jeonses', '전세'], ['wolses', '월세']] as const).map(([key, name]) => {
        const total = monthly.reduce((sum, m) => sum + m[key], 0);
        return (
          <svg key={key} width={width} height={BAR_H} role="img" aria-label={`${name} ${total}건`} style={{ display: 'block' }}>
            <text x={0} y={BAR_H - 18} fontSize="12" fontWeight="600" fill="var(--text)">{name}</text>
            <text x={0} y={BAR_H - 4} fontSize="12" fill="var(--text-muted)">{total}건</text>
            <line x1={PAD.left} x2={PAD.left + plotW} y1={BAR_H - 1} y2={BAR_H - 1} stroke="var(--border)" />
            {monthly.map((m, i) => (
              <g key={m.ym}>
                <title>{`${m.ym} ${name} ${m[key]}건`}</title>
                <rect x={PAD.left + slot * i} y={0} width={slot} height={BAR_H} fill="transparent" />
                {m[key] > 0 && <rect x={PAD.left + slot * i + 1} y={BAR_H - 1 - (m[key] / max) * (BAR_H - 8)} width={Math.max(1, Math.min(24, slot - 2))} height={(m[key] / max) * (BAR_H - 8)} rx={Math.min(2, slot / 4)} fill="var(--text-secondary)" />}
              </g>
            ))}
          </svg>
        );
      })}
      {width > 0 && (
        <svg width={width} height={24} aria-hidden="true" style={{ display: 'block' }}>
          {monthly.map((m, i) => (monthly.length - 1 - i) % step === 0 && <text key={m.ym} x={PAD.left + slot * (i + 0.5)} y={16} textAnchor="middle" fontSize="12" fill="var(--text-muted)">{ymLabel(m.ym)}</text>)}
        </svg>
      )}
    </div>
  );
}
