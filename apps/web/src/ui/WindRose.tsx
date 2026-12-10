import { COMPASS, type Wind } from "@plotlight/climate";

/** Eight petals, each as long as the share of days the wind came from there. */
export function WindRose({ wind }: { wind: Wind }) {
  const max = Math.max(...COMPASS.map((c) => wind.rose[c]));
  const c = 40;
  return (
    <svg viewBox="0 0 80 80" className="wind-rose" role="img" aria-label={`Wind mostly from the ${wind.prevailing}`}>
      <circle cx={c} cy={c} r={30} fill="none" stroke="#d8d3c4" />
      {COMPASS.map((d, i) => {
        const a = (i * 45 * Math.PI) / 180;
        const len = 6 + (wind.rose[d] / (max || 1)) * 24;
        const x = c + Math.sin(a) * len;
        const y = c - Math.cos(a) * len;
        return <line key={d} x1={c} y1={c} x2={x} y2={y} stroke={d === wind.strongest ? "#c0392b" : "#1f3b2d"} strokeWidth={5} strokeLinecap="round" opacity={0.85} />;
      })}
      <text x={c} y={8} textAnchor="middle" fontSize="8" fill="#5b6b62">N</text>
    </svg>
  );
}
