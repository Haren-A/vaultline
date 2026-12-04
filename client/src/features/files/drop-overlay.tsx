import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CloudUpload, Lock } from 'lucide-react';

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

/** Dropping a file anywhere in the app shows a full-window target. */
export function DropOverlay({ onDrop }: { onDrop: (files: File[]) => void }) {
  const [active, setActive] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current += 1;
      setActive(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setActive(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setActive(false);
      onDrop(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [onDrop]);

  return (
    <AnimatePresence>
      {active ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-background/80 p-6 backdrop-blur-sm"
          data-testid="drop-overlay"
        >
          <motion.div
            initial={{ scale: 0.97 }}
            animate={{ scale: 1 }}
            className="flex h-full max-h-[480px] w-full max-w-3xl flex-col items-center justify-center gap-4 rounded-[20px] border-2 border-dashed border-primary bg-primary-soft/60 text-center"
          >
            <span className="inline-flex size-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
              <CloudUpload className="size-8" aria-hidden />
            </span>
            <div className="flex flex-col gap-1">
              <p className="text-lg font-semibold text-foreground">Drop to upload</p>
              <p className="flex items-center justify-center gap-1.5 text-muted-foreground">
                <Lock className="size-3.5" aria-hidden />
                Files are encrypted with AES-256-GCM before they’re stored
              </p>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
