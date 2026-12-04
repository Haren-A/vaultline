import { Toaster as SonnerToaster } from 'sonner';
import { useTheme } from '@/components/theme-provider';

/** App-wide toast region. Sonner announces toasts through an aria-live region. */
export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <SonnerToaster
      theme={resolvedTheme}
      position="bottom-right"
      closeButton
      richColors
      toastOptions={{
        classNames: {
          toast:
            'group rounded-card border border-border bg-surface-raised text-foreground shadow-lg font-sans text-base',
          description: 'text-muted-foreground text-sm',
        },
      }}
    />
  );
}
