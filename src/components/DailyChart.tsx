import { useState } from 'react';

/** Single-series bar chart of applies per day for the last 14 days, with hover tooltip. */
export default function DailyChart({ data }: { data: { d: string; c: number }[] }) {
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - 13 + i);
    const key = d.toISOString().slice(0, 10);
    return { key, label: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), c: data.find(x => x.d === key)?.c ?? 0 };
  });
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = 180, pad = { l: 28, b: 22, t: 10 }, bw = (W - pad.l) / days.length;
  const max = Math.max(5, ...days.map(d => d.c));
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.b - pad.t);
  const ticks = [0, Math.round(max / 2), max];

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Applications per day, last 14 days">
        {ticks.map(t => (
          <g key={t}>
            <line x1={pad.l} x2={W} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="axis">{t}</text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = pad.l + i * bw + 2, w = bw - 4, top = y(d.c);
          return (
            <g key={d.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.b - pad.t} fill="transparent" />
              {d.c > 0 && <path className={hover === i ? 'bar hot' : 'bar'}
                d={`M${x},${H - pad.b} V${top + 4} Q${x},${top} ${x + 4},${top} H${x + w - 4} Q${x + w},${top} ${x + w},${top + 4} V${H - pad.b} Z`} />}
              {i % 2 === 1 && <text x={x + w / 2} y={H - 6} textAnchor="middle" className="axis">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: `${((pad.l + hover * bw + bw / 2) / W) * 100}%` }}>
          <strong>{days[hover].c}</strong> applied · {days[hover].label}
        </div>
      )}
    </div>
  );
}
