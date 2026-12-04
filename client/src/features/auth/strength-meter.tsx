import { cn } from '@/lib/cn';
import { passwordStrength } from './password-strength';

const tones = ['bg-border-strong', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'] as const;
const text = [
  'text-muted-foreground',
  'text-danger-text',
  'text-warning-text',
  'text-success-text',
  'text-success-text',
] as const;

export function StrengthMeter({ password, email }: { password: string; email?: string }) {
  if (!password) return null;
  const s = passwordStrength(password, email);
  return (
    <div className="flex flex-col gap-1.5" aria-live="polite">
      <div className="grid grid-cols-4 gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn(
              'h-1 rounded-full transition-colors duration-base',
              i <= s.score ? tones[s.score] : 'bg-subtle',
            )}
          />
        ))}
      </div>
      <p className="flex items-center justify-between text-xs">
        <span className={cn('font-medium', text[s.score])}>Strength: {s.label}</span>
        <span className="text-muted-foreground">{s.hint}</span>
      </p>
    </div>
  );
}
