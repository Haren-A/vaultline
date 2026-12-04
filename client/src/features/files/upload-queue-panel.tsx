import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  LockKeyhole,
  RotateCcw,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/cn';
import { FileIcon } from './file-icon';
import { useUploads } from './upload-context';
import type { UploadItem, UploadStage } from './upload-context';

const STAGES: { key: UploadStage; label: string }[] = [
  { key: 'uploading', label: 'Uploading' },
  { key: 'encrypting', label: 'Encrypting' },
  { key: 'secured', label: 'Secured' },
];

function StageTrail({ stage }: { stage: UploadStage }) {
  const current = STAGES.findIndex((s) => s.key === stage);
  return (
    <ol className="flex items-center gap-1 text-xs" aria-label="Upload stages">
      {STAGES.map((s, i) => {
        const done = current > i || stage === 'secured';
        const active = current === i && stage !== 'secured';
        return (
          <li key={s.key} className="flex items-center gap-1">
            {i > 0 && (
              <span aria-hidden className="text-border-strong">
                →
              </span>
            )}
            <span
              className={cn(
                done && 'text-success-text',
                active && 'font-medium text-primary-emphasis',
                !done && !active && 'text-muted-foreground',
              )}
              aria-current={active ? 'step' : undefined}
            >
              {s.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Row({ item }: { item: UploadItem }) {
  const { retry, dismiss } = useUploads();
  const mime = item.file.type || 'application/octet-stream';
  return (
    <li className="flex gap-3 px-4 py-3" data-testid="upload-row" data-stage={item.stage}>
      <FileIcon mimeType={mime} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-medium text-foreground" title={item.file.name}>
            {item.file.name}
          </p>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatBytes(item.file.size)}
          </span>
        </div>
        {item.stage === 'error' ? (
          <p className="flex items-start gap-1.5 text-xs text-danger-text">
            <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>{item.error}</span>
          </p>
        ) : item.stage === 'queued' ? (
          <p className="text-xs text-muted-foreground">Waiting…</p>
        ) : (
          <>
            <StageTrail stage={item.stage} />
            {item.stage === 'uploading' && (
              <Progress
                value={Math.round(item.progress * 100)}
                size="sm"
                label={`Uploading ${item.file.name}`}
              />
            )}
            {item.stage === 'encrypting' && (
              <Progress value={null} size="sm" label={`Encrypting ${item.file.name}`} />
            )}
          </>
        )}
      </div>
      <div className="flex shrink-0 items-start gap-1">
        {item.stage === 'secured' && (
          <CheckCircle2 className="size-4 text-success" aria-label="Secured" />
        )}
        {(item.stage === 'uploading' || item.stage === 'encrypting') && (
          <Loader2
            className="size-4 animate-spin text-primary motion-reduce:animate-none"
            aria-hidden
          />
        )}
        {item.stage === 'error' && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => retry(item.id)}
            aria-label={`Retry ${item.file.name}`}
          >
            <RotateCcw className="size-3.5" aria-hidden />
          </Button>
        )}
        {(item.stage === 'error' || item.stage === 'secured' || item.stage === 'queued') && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => dismiss(item.id)}
            aria-label={`Dismiss ${item.file.name}`}
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>
    </li>
  );
}

export function UploadQueuePanel() {
  const { items, clearFinished } = useUploads();
  const [collapsed, setCollapsed] = useState(false);
  const active = items.filter(
    (i) => i.stage === 'queued' || i.stage === 'uploading' || i.stage === 'encrypting',
  ).length;
  const failed = items.filter((i) => i.stage === 'error').length;
  const title = active
    ? `Uploading ${active} file${active === 1 ? '' : 's'}`
    : failed
      ? `${failed} upload${failed === 1 ? '' : 's'} need attention`
      : `${items.length} file${items.length === 1 ? '' : 's'} secured`;

  return (
    <AnimatePresence>
      {items.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          aria-label="Upload queue"
          className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-[380px] overflow-hidden rounded-card border border-border bg-surface-raised shadow-lg"
        >
          <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <LockKeyhole className="size-3.5 text-primary-emphasis" aria-hidden />
              {title}
            </p>
            <div className="flex items-center gap-1">
              {!active && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={clearFinished}
                >
                  Clear
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                onClick={() => setCollapsed((c) => !c)}
                aria-expanded={!collapsed}
                aria-label={collapsed ? 'Expand upload queue' : 'Collapse upload queue'}
              >
                <ChevronDown
                  className={cn(
                    'size-4 transition-transform duration-fast',
                    collapsed && 'rotate-180',
                  )}
                  aria-hidden
                />
              </Button>
            </div>
          </header>
          {!collapsed && (
            <ul className="max-h-[320px] divide-y divide-border overflow-y-auto">
              {items.map((item) => (
                <Row key={item.id} item={item} />
              ))}
            </ul>
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}
