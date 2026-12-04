import { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** A clear lockout message with a live countdown. Calls onDone when the wait is over. */
export function LockoutNotice({ until, onDone }: { until: number; onDone: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (remaining === 0) onDone();
  }, [remaining, onDone]);

  return (
    <div
      role="alert"
      className="flex gap-3 rounded-input border border-danger/25 bg-danger-soft p-3.5 text-sm text-danger-text"
    >
      <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex flex-col gap-0.5">
        <p className="font-medium">Too many sign-in attempts</p>
        <p>
          For your security, sign-in is paused. Try again in{' '}
          <span className="font-mono font-semibold tabular-nums" aria-live="off">
            {formatCountdown(remaining)}
          </span>
          .
        </p>
      </div>
    </div>
  );
}
