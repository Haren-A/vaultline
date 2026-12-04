import { cn } from '@/lib/cn';

const dayFmt = new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * 7-day trend for a stat tile: one series, so no legend. Past days in the de-emphasis hue, today in
 * the accent. Each column has a hover/focus target taller than the mark, with the value in a title.
 */
export function SparkBars({
  values,
  label,
  className,
}: {
  values: number[];
  label: string;
  className?: string;
}) {
  const max = Math.max(1, ...values);
  const w = 8;
  const gap = 4;
  const h = 32;
  const width = values.length * (w + gap) - gap;
  const today = Date.now();
  const summary = values
    .map((v, i) => `${dayFmt.format(new Date(today - (values.length - 1 - i) * 86_400_000))}: ${v}`)
    .join(', ');
  return (
    <svg
      viewBox={`0 0 ${width} ${h}`}
      width={width}
      height={h}
      className={cn('overflow-visible', className)}
      role="img"
      aria-label={`${label}, last 7 days: ${summary}`}
    >
      <line
        x1={0}
        x2={width}
        y1={h - 0.5}
        y2={h - 0.5}
        stroke="var(--chart-grid)"
        strokeWidth={1}
      />
      {values.map((v, i) => {
        const bh = v === 0 ? 0 : Math.max(3, (v / max) * (h - 2));
        const x = i * (w + gap);
        const last = i === values.length - 1;
        const r = Math.min(2, bh / 2);
        const y = h - 1 - bh;
        const date = dayFmt.format(new Date(today - (values.length - 1 - i) * 86_400_000));
        return (
          <g key={i}>
            <title>{`${date}: ${v}`}</title>
            <rect x={x - gap / 2} y={0} width={w + gap} height={h} fill="transparent" />
            {bh > 0 && (
              <path
                d={`M${x},${h - 1} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${h - 1} Z`}
                className={last ? 'fill-primary' : 'fill-border-strong'}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
