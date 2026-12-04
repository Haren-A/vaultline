import { cn } from '@/lib/cn';
import { KIND_META, fileKind } from '@/lib/file-kind';

export function FileIcon({
  mimeType,
  size = 'md',
  className,
}: {
  mimeType: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const meta = KIND_META[fileKind(mimeType)];
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-lg',
        size === 'sm' && 'size-7 [&_svg]:size-3.5',
        size === 'md' && 'size-9 [&_svg]:size-4',
        size === 'lg' && 'size-12 rounded-xl [&_svg]:size-6',
        meta.tint,
        className,
      )}
      aria-hidden
    >
      <Icon />
    </span>
  );
}
