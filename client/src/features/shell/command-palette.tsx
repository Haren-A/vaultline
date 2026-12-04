import { useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { CloudUpload, CornerDownLeft, LogOut, Moon, Search, Sun } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useFiles } from '@/api/hooks';
import { useTheme } from '@/components/theme-provider';
import { DialogOverlay } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { useAuth } from '@/features/auth/auth-context';
import { FileIcon } from '@/features/files/file-icon';
import { useUploads } from '@/features/files/upload-context';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/cn';
import { ADMIN_NAV, NAV, SETTINGS_NAV } from './nav';

interface Command {
  id: string;
  group: 'Files' | 'Go to' | 'Actions';
  label: string;
  hint?: string;
  icon?: LucideIcon;
  mimeType?: string;
  run: () => void;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { openPicker } = useUploads();
  const listId = useId();
  const q = useDebounced(query.trim(), 150);
  const files = useFiles({ q, limit: 5 });

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => void navigate(to);
    const needle = query.trim().toLowerCase();
    const matches = (s: string) => !needle || s.toLowerCase().includes(needle);
    const fileCmds: Command[] = q
      ? (files.data?.items ?? []).map((f) => ({
          id: `file-${f.id}`,
          group: 'Files' as const,
          label: f.originalName,
          hint: formatBytes(f.size),
          mimeType: f.mimeType,
          run: go(`/files?open=${f.id}`),
        }))
      : [];
    const pages = [...NAV, ...(user?.role === 'admin' ? ADMIN_NAV : []), SETTINGS_NAV];
    const nav: Command[] = pages
      .filter((p) => matches(p.label))
      .map((p) => ({
        id: `nav-${p.to}`,
        group: 'Go to' as const,
        label: p.label,
        icon: p.icon,
        run: go(p.to),
      }));
    const actions: Command[] = [
      {
        id: 'upload',
        group: 'Actions' as const,
        label: 'Upload files',
        icon: CloudUpload,
        run: openPicker,
      },
      {
        id: 'theme',
        group: 'Actions' as const,
        label: resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        icon: resolvedTheme === 'dark' ? Sun : Moon,
        run: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'signout',
        group: 'Actions' as const,
        label: 'Sign out',
        icon: LogOut,
        run: () => void signOut(),
      },
    ].filter((a) => matches(a.label));
    const searchAll: Command[] = needle
      ? [
          {
            id: 'search',
            group: 'Files' as const,
            label: `Search files for “${query.trim()}”`,
            icon: Search,
            run: go(`/files?q=${encodeURIComponent(query.trim())}`),
          },
        ]
      : [];
    return [...fileCmds, ...searchAll, ...nav, ...actions];
  }, [query, q, files.data, user, navigate, openPicker, resolvedTheme, setTheme, signOut]);

  useEffect(() => setActive(0), [query]);
  const clamped = Math.min(active, Math.max(0, commands.length - 1));

  const run = (cmd: Command | undefined) => {
    if (!cmd) return;
    onOpenChange(false);
    cmd.run();
  };

  const groups = ['Files', 'Go to', 'Actions'] as const;
  let index = -1;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-card border border-border bg-surface-raised shadow-lg focus:outline-none data-[state=open]:animate-pop-in"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
          <div className="flex items-center gap-2.5 border-b border-border px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((a) => (commands.length ? (a + 1) % commands.length : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((a) =>
                    commands.length ? (a - 1 + commands.length) % commands.length : 0,
                  );
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  run(commands[clamped]);
                }
              }}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={
                commands[clamped] ? `${listId}-${commands[clamped].id}` : undefined
              }
              aria-label="Search files, pages and actions"
              placeholder="Search files, pages and actions…"
              className="h-12 flex-1 bg-transparent text-md text-foreground outline-none placeholder:text-muted-foreground"
            />
            <Kbd>Esc</Kbd>
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label="Results"
            className="max-h-[50vh] overflow-y-auto p-1.5"
          >
            {commands.length === 0 && (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                No results for “{query}”.
              </p>
            )}
            {groups.map((group) => {
              const list = commands.filter((c) => c.group === group);
              if (!list.length) return null;
              return (
                <div key={group} role="group" aria-label={group}>
                  <p
                    className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground"
                    aria-hidden
                  >
                    {group}
                  </p>
                  {list.map((cmd) => {
                    index += 1;
                    const i = index;
                    const selected = i === clamped;
                    const Icon = cmd.icon;
                    return (
                      <div
                        key={cmd.id}
                        id={`${listId}-${cmd.id}`}
                        role="option"
                        aria-selected={selected}
                        tabIndex={-1}
                        onMouseMove={() => setActive(i)}
                        onClick={() => run(cmd)}
                        onKeyDown={() => undefined}
                        className={cn(
                          'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-base',
                          selected ? 'bg-primary-soft text-primary-emphasis' : 'text-foreground',
                        )}
                      >
                        {cmd.mimeType ? (
                          <FileIcon mimeType={cmd.mimeType} size="sm" />
                        ) : Icon ? (
                          <span className="inline-flex size-7 items-center justify-center text-muted-foreground">
                            <Icon className="size-4" aria-hidden />
                          </span>
                        ) : null}
                        <span className="min-w-0 flex-1 truncate">{cmd.label}</span>
                        {cmd.hint && (
                          <span className="text-xs text-muted-foreground">{cmd.hint}</span>
                        )}
                        {selected && (
                          <CornerDownLeft className="size-3.5 text-muted-foreground" aria-hidden />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <footer className="flex items-center gap-4 border-t border-border px-4 py-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> to move
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Enter</Kbd> to open
            </span>
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
