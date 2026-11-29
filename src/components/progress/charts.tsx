import type { SkillPoint } from "@/lib/learning/progress";

const ACTIVITIES = [
  { key: "speaking", label: "Speaking", color: "var(--skill-speaking)" },
  { key: "listening", label: "Listening", color: "var(--skill-listening)" },
  { key: "shadowing", label: "Shadowing", color: "var(--skill-shadowing)" },
  { key: "expressions", label: "Expressions", color: "var(--skill-expressions)" },
  { key: "recall", label: "Recall", color: "var(--skill-recall)" },
] as const;

const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Single-series skill trend on a fixed 0-100 scale with recessive CEFR reference lines.
 * Hover: native tooltip per point (enlarged hit target). No legend needed for one series; the card title names it.
 */
export function SkillLine({ points, label }: { points: SkillPoint[]; label: string }) {
  const W = 280;
  const H = 110;
  const pad = { l: 26, r: 8, t: 8, b: 16 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  // Domain 30–100 keeps B2/C1/C2 reference lines readable; values below 30 sit on the floor.
  const y = (v: number) => pad.t + ih - ((Math.max(30, v) - 30) / 70) * ih;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label} trend: ${points.map((p) => `${shortDate(p.date)} ${p.score}`).join(", ")}`}>
      {[
        [50, "B2"],
        [70, "C1"],
        [90, "C2"],
      ].map(([v, t]) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v as number)} y2={y(v as number)} stroke="var(--border)" strokeWidth={1} strokeDasharray="3 3" />
          <text x={pad.l - 4} y={y(v as number) + 3} textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
            {t}
          </text>
        </g>
      ))}
      <path d={path} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => (
        <g key={p.date}>
          <circle cx={x(i)} cy={y(p.score)} r={4} fill="var(--primary)" stroke="var(--card)" strokeWidth={2} />
          <circle cx={x(i)} cy={y(p.score)} r={12} fill="transparent">
            <title>{`${shortDate(p.date)}: ${p.score}`}</title>
          </circle>
        </g>
      ))}
      <text x={pad.l} y={H - 3} fontSize={9} fill="var(--muted-foreground)">{shortDate(points[0].date)}</text>
      <text x={W - pad.r} y={H - 3} fontSize={9} textAnchor="end" fill="var(--muted-foreground)">{shortDate(points.at(-1)!.date)}</text>
    </svg>
  );
}

type Day = { date: string; total: number; minutes: Record<string, number> };

/** Stacked daily study-time bars (5 activities, fixed color order), legend above, per-day tooltip, table view below. */
export function StudyBars({ series }: { series: Day[] }) {
  const max = Math.max(60, ...series.map((d) => d.total));
  const W = series.length * 10; // one 10-unit slot per day; the SVG stretches to the container width
  const H = 100;
  const bw = 6;
  const y = (v: number) => (v / max) * H;
  const ticks = [max, Math.round(max / 2), 0];
  const labelEvery = series.length > 10 ? 5 : 1;

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
        {ACTIVITIES.map((a) => (
          <li key={a.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: a.color }} />
            {a.label}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <div className="flex h-44 flex-col justify-between text-right text-[11px] tabular-nums text-muted-foreground" aria-hidden>
          {ticks.map((t) => <span key={t} className="-my-1.5">{t}m</span>)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-44 w-full" role="img" aria-label="Study minutes per day by activity (table below)">
            {[0, 0.5, 1].map((f) => (
              <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="var(--border)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {series.map((d, i) => {
              const x = i * 10 + (10 - bw) / 2;
              let acc = 0;
              return (
                <g key={d.date}>
                  {ACTIVITIES.map((a) => {
                    const v = d.minutes[a.key] ?? 0;
                    if (!v) return null;
                    const h = y(v);
                    const top = H - y(acc) - h;
                    acc += v;
                    // 2px surface gap between stacked segments (non-scaling so it stays 2px at any width).
                    return <rect key={a.key} x={x} y={top} width={bw} height={Math.max(0.6, h)} fill={a.color} stroke="var(--card)" strokeWidth={2} vectorEffect="non-scaling-stroke" />;
                  })}
                  <rect x={i * 10} y={0} width={10} height={H} fill="transparent">
                    <title>{`${shortDate(d.date)}: ${d.total} min${d.total ? ` (${ACTIVITIES.filter((a) => d.minutes[a.key]).map((a) => `${a.label} ${d.minutes[a.key]}`).join(", ")})` : ""}`}</title>
                  </rect>
                </g>
              );
            })}
          </svg>
          <div className="flex text-[11px] text-muted-foreground" aria-hidden>
            {series.map((d, i) => (
              <span key={d.date} className="flex-1 text-center">
                {i % labelEvery === 0 || i === series.length - 1
                  ? new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", series.length > 10 ? { month: "numeric", day: "numeric", timeZone: "UTC" } : { weekday: "short", timeZone: "UTC" })
                  : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Day</th>
                {ACTIVITIES.map((a) => <th key={a.key} className="py-1 pr-3 font-medium">{a.label}</th>)}
                <th className="py-1 font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {series.map((d) => (
                <tr key={d.date} className="border-t">
                  <td className="py-1 pr-3">{shortDate(d.date)}</td>
                  {ACTIVITIES.map((a) => <td key={a.key} className="py-1 pr-3">{d.minutes[a.key] ?? 0}</td>)}
                  <td className="py-1">{d.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
