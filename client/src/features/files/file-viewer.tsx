import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Download, Eye, ShieldCheck, X } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ApiError, fetchPreview } from '@/api/client';
import type { FileDetail } from '@/api/types';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/error-state';
import { Spinner } from '@/components/ui/spinner';
import { fileKind } from '@/lib/file-kind';
import { FileIcon } from './file-icon';
import { useDownload } from './use-download';

type ViewerFile = Pick<FileDetail, 'id' | 'originalName' | 'mimeType' | 'access'>;

type Loaded =
  | { kind: 'pdf'; doc: PDFDocumentProxy }
  | { kind: 'image'; url: string }
  | { kind: 'text'; text: string };

async function loadPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // No eval (the CSP forbids it), and no scripts or forms from the document.
  return pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false }).promise;
}

/** One page, rendered to a canvas only when it scrolls near the viewport. */
function PdfPage({
  doc,
  pageNumber,
  width,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  width: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState(1.294); // A4 until the page reports its size
  const [visible, setVisible] = useState(pageNumber <= 2);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || visible) return undefined;
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setVisible(true),
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || width <= 0) return undefined;
    let cancelled = false;
    let task: { cancel: () => void } | undefined;
    void doc.getPage(pageNumber).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      const canvas = canvasRef.current;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const render = page.render({ canvasContext: ctx, viewport });
      task = render;
      render.promise.catch(() => undefined);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, visible, width]);

  return (
    <div role="img" aria-label={`Page ${pageNumber}`}>
      <canvas
        ref={canvasRef}
        aria-hidden
        className="block w-full rounded-lg bg-white shadow-md"
        style={{ aspectRatio: `1 / ${ratio}` }}
      />
    </div>
  );
}

/**
 * Full-screen in-app viewer. View-only recipients can read the file here; there is no save or
 * print control, the document is drawn on canvases (no selectable text layer) and the context
 * menu is disabled. Anyone who can see a file can still photograph the screen.
 */
export function FileViewer({
  file,
  open,
  onOpenChange,
}: {
  file: ViewerFile | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [state, setState] = useState<
    { status: 'loading' } | { status: 'error'; error: Error } | ({ status: 'ready' } & Loaded)
  >({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const { download, pending } = useDownload();

  useEffect(() => {
    if (!open || !file) return undefined;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    let doc: PDFDocumentProxy | undefined;
    setState({ status: 'loading' });
    void (async () => {
      try {
        const blob = await fetchPreview(file.id, controller.signal);
        const kind = fileKind(file.mimeType);
        if (kind === 'pdf') {
          doc = await loadPdf(await blob.arrayBuffer());
          if (!controller.signal.aborted) setState({ status: 'ready', kind: 'pdf', doc });
        } else if (kind === 'image') {
          objectUrl = URL.createObjectURL(blob);
          setState({ status: 'ready', kind: 'image', url: objectUrl });
        } else {
          setState({ status: 'ready', kind: 'text', text: await blob.text() });
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setState({ status: 'error', error: err instanceof Error ? err : new Error(String(err)) });
      }
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      void doc?.destroy();
    };
  }, [open, file, attempt]);

  useEffect(() => {
    const el = pagesRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, [state.status]);

  const canDownload = file?.access === 'OWNER' || file?.access === 'DOWNLOAD';
  const notAllowed =
    state.status === 'error' && state.error instanceof ApiError && state.error.status === 404;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm data-[state=open]:animate-fade-in print:hidden" />
        <DialogPrimitive.Content
          data-testid="file-viewer"
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 flex flex-col focus:outline-none print:hidden md:inset-4 md:overflow-hidden md:rounded-2xl md:border md:border-border md:shadow-lg"
        >
          <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-3">
            {file && <FileIcon mimeType={file.mimeType} />}
            <div className="flex min-w-0 flex-1 flex-col">
              <DialogPrimitive.Title className="truncate font-semibold text-foreground">
                {file?.originalName ?? 'File'}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {canDownload ? (
                  <>
                    <ShieldCheck className="size-3.5 text-success-text" aria-hidden />
                    Decrypted for you after its integrity check
                  </>
                ) : (
                  <>
                    <Eye className="size-3.5 text-info-text" aria-hidden />
                    View only: you can read it here, but not download it
                  </>
                )}
              </DialogPrimitive.Description>
            </div>
            {file && canDownload && (
              <Button
                size="sm"
                variant="secondary"
                loading={pending === file.id}
                onClick={() => void download(file.id, file.originalName)}
              >
                <Download aria-hidden />
                <span className="hidden sm:inline">Download</span>
              </Button>
            )}
            <DialogPrimitive.Close asChild>
              <Button size="icon-sm" variant="ghost" aria-label="Close viewer">
                <X aria-hidden />
              </Button>
            </DialogPrimitive.Close>
          </header>

          {/* Scrollable regions must take focus so keyboard users can scroll (WCAG 2.1.1). */}
          <div
            className="relative flex-1 overflow-y-auto bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            role="region"
            aria-label={`Contents of ${file?.originalName ?? 'the file'}`}
          >
            {state.status === 'loading' && (
              <div
                className="flex h-full items-center justify-center gap-2 text-muted-foreground"
                role="status"
              >
                <Spinner />
                Decrypting and checking the file…
              </div>
            )}
            {state.status === 'error' && (
              <div className="mx-auto max-w-md p-6">
                <ErrorState
                  title={
                    notAllowed ? 'You no longer have access to this file' : 'Couldn’t open the file'
                  }
                  error={state.error}
                  onRetry={notAllowed ? undefined : () => setAttempt((n) => n + 1)}
                />
              </div>
            )}
            {state.status === 'ready' && state.kind === 'pdf' && (
              <div
                ref={pagesRef}
                className="mx-auto flex max-w-3xl flex-col gap-4 p-4 sm:p-6"
                data-testid="pdf-pages"
              >
                {Array.from({ length: state.doc.numPages }, (_, i) => (
                  <PdfPage key={i} doc={state.doc} pageNumber={i + 1} width={width} />
                ))}
              </div>
            )}
            {state.status === 'ready' && state.kind === 'image' && (
              <div className="flex min-h-full items-center justify-center p-4">
                <img
                  src={state.url}
                  alt={file?.originalName ?? ''}
                  draggable={false}
                  className="max-h-[80vh] max-w-full rounded-lg shadow-md"
                />
              </div>
            )}
            {state.status === 'ready' && state.kind === 'text' && (
              <pre className="mx-auto max-w-3xl whitespace-pre-wrap break-words p-6 font-mono text-sm text-foreground">
                {state.text}
              </pre>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
