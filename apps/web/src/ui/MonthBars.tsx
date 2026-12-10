import { heatColor } from "../map/heatmap";
import { MONTHS, fmtH } from "./units";

/** Twelve small bars, one per month, coloured like the sun map. */
export function MonthBars({ monthly, max, highlight }: { monthly: number[]; max: number; highlight?: number }) {
  const w = 252;
  const h = 64;
  const bw = w / 12;
  return (
    <svg className="month-bars" viewBox={`0 0 ${w} ${h + 14}`} role="img" aria-label={`Sun hours by month: ${monthly.map((v, i) => `${MONTHS[i]} ${fmtH(v)}`).join(", ")}`}>
      {monthly.map((v, i) => {
        const bh = Math.max(1, (v / Math.max(1, max)) * h);
        const [r, g, b] = heatColor(v);
        return (
          <g key={i}>
            <title>{`${MONTHS[i]}: ${fmtH(v)} h`}</title>
            <rect x={i * bw + 2} y={h - bh} width={bw - 4} height={bh} rx={2} fill={`rgb(${r},${g},${b})`} stroke={highlight === i ? "#1f3b2d" : "none"} strokeWidth={1.5} />
            <text x={i * bw + bw / 2} y={h + 11} textAnchor="middle" fontSize="8.5" fill="#5b6b62">
              {MONTHS[i]![0]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
