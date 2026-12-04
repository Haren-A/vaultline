import { CheckCircle2, CircleDashed, KeyRound, LockKeyhole, ShieldAlert } from 'lucide-react';
import type { FileDetail } from '@/api/types';
import { RelativeTime } from '@/components/relative-time';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/cn';

/** What protects this file. Never shows key material: only the algorithm, key version and sizes. */
export function EncryptionCard({ file }: { file: FileDetail }) {
  const e = file.encryption;
  const status = e.integrityStatus;
  return (
    <section
      aria-label="Encryption"
      className="overflow-hidden rounded-card border border-border bg-surface"
      data-testid="encryption-card"
    >
      <header className="flex items-center gap-2.5 border-b border-border bg-primary-soft/50 px-4 py-3">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <LockKeyhole className="size-4" aria-hidden />
        </span>
        <div>
          <p className="font-semibold text-foreground">Encrypted at rest</p>
          <p className="text-xs text-muted-foreground">
            Per-file key, wrapped by the server’s master key
          </p>
        </div>
      </header>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3.5 text-sm">
        <div>
          <dt className="text-muted-foreground">Algorithm</dt>
          <dd className="font-mono font-medium text-foreground">{e.algorithm}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Key version</dt>
          <dd className="flex items-center gap-1.5 font-medium text-foreground">
            <KeyRound className="size-3.5 text-muted-foreground" aria-hidden />v{e.keyVersion}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Original size</dt>
          <dd className="font-medium tabular-nums text-foreground">{formatBytes(file.size)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Encrypted size</dt>
          <dd
            className="font-medium tabular-nums text-foreground"
            title={`${e.encryptedSize - file.size} bytes of authentication tags`}
          >
            {formatBytes(e.encryptedSize)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="sr-only">Integrity</dt>
          <dd
            className={cn(
              'flex items-center gap-2 rounded-lg px-3 py-2',
              status === 'OK' && 'bg-success-soft text-success-text',
              status === 'FAILED' && 'bg-danger-soft text-danger-text',
              status === 'UNCHECKED' && 'bg-subtle text-muted-foreground',
            )}
            data-testid="integrity-status"
          >
            {status === 'OK' ? (
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            ) : status === 'FAILED' ? (
              <ShieldAlert className="size-4 shrink-0" aria-hidden />
            ) : (
              <CircleDashed className="size-4 shrink-0" aria-hidden />
            )}
            <span className="font-medium">
              {status === 'OK'
                ? 'Integrity verified'
                : status === 'FAILED'
                  ? 'Integrity check failed'
                  : 'Not yet verified'}
            </span>
            {e.lastIntegrityCheckAt && (
              <span className="ml-auto text-xs font-normal tabular-nums">
                <RelativeTime date={e.lastIntegrityCheckAt} />
              </span>
            )}
          </dd>
        </div>
      </dl>
      <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        Every 64 KiB chunk carries its own authentication tag. A single changed byte stops the
        download.
      </p>
    </section>
  );
}
