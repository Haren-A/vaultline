import { useMemo, useRef, useState } from 'react';
import { Table2, BarChart3 } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface DeniedPoint {
  day: string;
  denied: number;
  failedLogins: number;
}

const SERIES = [
  { key: 'denied', label: 'Blocked access', color: 'var(--chart-series-1)' },
  { key: 'failedLogins', label: 'Failed sign-ins', color: 'var(--chart-series-2)' },
] as const;

const shortDay = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('en', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const fmtDay = (d: string, long = false) =>
  (long ? longDay : shortDay).format(new Date(`${d}T00:00:00Z`));

function niceMax(v: number) {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  return (n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/**
 * Denied events per day: two series of the same unit, stacked columns on one axis.
 * Legend always shown; per-column hover/focus tooltip; table view as the accessible alternative.
 */
export function DeniedChart({ data }: { data: DeniedPoint[] }) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const H = 200;
  const padL = 32;
  const padB = 24;
  const padT = 8;
  const W = 640;
  const totals = data.map((d) => d.denied + d.failedLogins);
  const max = niceMax(Math.max(0, ...totals));
  const plotW = W - padL;
  const band = plotW / Math.max(1, data.length);
  const barW = Math.min(24, band * 0.6);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = useMemo(() => [0, max / 2, max], [max]);
  const peak = totals.indexOf(Math.max(...totals));

  const segment = (x: number, y0: number, y1: number, roundTop: boolean) => {
    const hgt = y0 - y1;
    if (hgt <= 0) return '';
    const r = roundTop ? Math.min(4, hgt, barW / 2) : 0;
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y0} Z`;
  };

  const active = hover !== null ? data[hover] : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul
          className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground"
          aria-label="Legend"
        >
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </li>
          ))}
        </ul>
        <div
          className="flex rounded-input border border-border p-0.5"
          role="group"
          aria-label="Chart view"
        >
          {(
            [
              ['chart', BarChart3, 'Chart'],
              ['table', Table2, 'Table'],
            ] as const
          ).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={mode === v}
              onClick={() => setMode(v)}
              className={cn(
                'flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                mode === v
                  ? 'bg-subtle text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'table' ? (
        <div className="max-h-[260px] overflow-y-auto rounded-lg border border-border">
          <table className="w-full text-sm" aria-label="Denied events per day">
            <thead className="sticky top-0 bg-subtle text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Day
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Blocked access
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Failed sign-ins
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {[...data].reverse().map((d) => (
                <tr key={d.day}>
                  <td className="px-3 py-1.5 text-foreground">{fmtDay(d.day, true)}</td>
                  <td className="px-3 py-1.5 text-right text-foreground">{d.denied}</td>
                  <td className="px-3 py-1.5 text-right text-foreground">{d.failedLogins}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={wrap} className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label="Denied events per day for the last 14 days. Use the table view for exact values."
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={padL}
                  x2={W}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--chart-grid)"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {t}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const x = padL + i * band + (band - barW) / 2;
              const base = y(0);
              const y1 = y(d.denied);
              const y2 = y(d.denied + d.failedLogins);
              const gap = d.denied > 0 && d.failedLogins > 0 ? 2 : 0;
              return (
                <g
                  key={d.day}
                  tabIndex={0}
                  role="img"
                  aria-label={`${fmtDay(d.day, true)}: ${d.denied} blocked access, ${d.failedLogins} failed sign-ins`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                >
                  <rect
                    x={padL + i * band}
                    y={padT}
                    width={band}
                    height={H - padT - padB}
                    fill={hover === i ? 'var(--chart-grid)' : 'transparent'}
                    opacity={0.5}
                  />
                  <path
                    d={segment(x, base, y1, d.failedLogins === 0)}
                    fill="var(--chart-series-1)"
                  />
                  <path d={segment(x, y1 - gap, y2, true)} fill="var(--chart-series-2)" />
                  {(i === data.length - 1 || (i === peak && totals[i]! > 0)) && totals[i]! > 0 && (
                    <text
                      x={x + barW / 2}
                      y={y2 - 6}
                      textAnchor="middle"
                      className="fill-foreground text-[11px] font-medium tabular-nums"
                    >
                      {totals[i]}
                    </text>
                  )}
                  {(i % 2 === data.length % 2 || i === data.length - 1) && (
                    <text
                      x={x + barW / 2}
                      y={H - 6}
                      textAnchor="middle"
                      className="fill-muted-foreground text-[10px]"
                    >
                      {i === data.length - 1 ? 'Today' : fmtDay(d.day)}
                    </text>
                  )}
                </g>
              );
            })}
            <line
              x1={padL}
              x2={W}
              y1={y(0) + 0.5}
              y2={y(0) + 0.5}
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
          </svg>
          {active && hover !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 w-48 -translate-x-1/2 rounded-lg border border-border bg-surface-raised px-3 py-2 text-xs shadow-md"
              style={{ left: `${((padL + hover * band + band / 2) / W) * 100}%` }}
              role="status"
            >
              <p className="mb-1 font-medium text-foreground">{fmtDay(active.day, true)}</p>
              {SERIES.map((s) => (
                <p
                  key={s.key}
                  className="flex items-center justify-between gap-3 text-muted-foreground"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-sm"
                      style={{ background: s.color }}
                      aria-hidden
                    />
                    {s.label}
                  </span>
                  <span className="font-medium tabular-nums text-foreground">{active[s.key]}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
