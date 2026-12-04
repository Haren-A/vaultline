import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useRenameFile } from '@/api/hooks';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

function splitExt(name: string) {
  const i = name.lastIndexOf('.');
  return i > 0 ? { base: name.slice(0, i), ext: name.slice(i) } : { base: name, ext: '' };
}

export function RenameDialog({
  open,
  onOpenChange,
  file,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: { id: string; originalName: string };
}) {
  const { ext } = splitExt(file.originalName);
  const [name, setName] = useState(file.originalName);
  const [error, setError] = useState<string | null>(null);
  const rename = useRenameFile();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName(file.originalName);
      setError(null);
      requestAnimationFrame(() =>
        inputRef.current?.setSelectionRange(0, splitExt(file.originalName).base.length),
      );
    }
  }, [open, file.originalName]);

  const submit = async () => {
    const next = name.trim();
    if (!next) return setError('Enter a name.');
    if (ext && !next.toLowerCase().endsWith(ext.toLowerCase()))
      return setError(`Keep the ${ext} extension.`);
    try {
      await rename.mutateAsync({ id: file.id, name: next });
      toast.success('File renamed', { description: next });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Rename file</DialogTitle>
          <DialogDescription>
            The file type can’t change, so the extension stays the same.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="Name" error={error ?? undefined}>
            {(control) => (
              <Input
                {...control}
                ref={inputRef}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={255}
              />
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={rename.isPending}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
