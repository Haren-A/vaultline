import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { Menu, Search } from 'lucide-react';
import { toast } from 'sonner';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { Kbd } from '@/components/ui/kbd';
import { useAuth } from '@/features/auth/auth-context';
import { UploadProvider } from '@/features/files/upload-provider';
import { NotificationsBell } from '@/features/notifications/notifications-panel';
import { notificationTarget } from '@/features/notifications/notification-target';
import { useNotificationStream } from '@/features/notifications/use-notification-stream';
import { OfflinePage } from '@/routes/system-pages';
import { cn } from '@/lib/cn';
import { CommandPalette } from './command-palette';
import { SidebarContent } from './sidebar';
import { StorageMeter } from './storage-meter';
import { UserMenu } from './user-menu';

const COLLAPSE_KEY = 'vaultline-sidebar-collapsed';

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function AppShell() {
  const { status, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnline();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [search, setSearch] = useState('');

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* preference only */
      }
      return !c;
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  const onOpenFile = useCallback(
    (fileId: string, type: Parameters<typeof notificationTarget>[0]['type']) => {
      const target = notificationTarget({ file: fileId, type });
      if (target) void navigate(target);
    },
    [navigate],
  );
  const onSignedOut = useCallback(() => {
    toast.error('You’ve been signed out', {
      description: 'An administrator changed your account access.',
    });
    void signOut();
  }, [signOut]);
  useNotificationStream({ enabled: status === 'authenticated', onOpenFile, onSignedOut });

  return (
    <UploadProvider>
      <div className="flex min-h-screen bg-background">
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
        >
          Skip to content
        </a>
        <aside
          className={cn(
            'sticky top-0 hidden h-screen shrink-0 border-r border-border bg-surface transition-[width] duration-base ease-out lg:block',
            collapsed ? 'w-[68px]' : 'w-[248px]',
          )}
        >
          <SidebarContent collapsed={collapsed} onToggle={toggleCollapsed} />
        </aside>
        <Drawer open={mobileOpen} onOpenChange={setMobileOpen}>
          <DrawerContent side="left" className="bg-surface">
            <DrawerTitle className="sr-only">Navigation</DrawerTitle>
            <DrawerDescription className="sr-only">Main navigation</DrawerDescription>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </DrawerContent>
        </Drawer>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/70 md:px-6">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu aria-hidden />
            </Button>
            <form
              role="search"
              className="relative flex max-w-md flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                const q = search.trim();
                void navigate(q ? `/files?q=${encodeURIComponent(q)}` : '/files');
              }}
            >
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search your files"
                aria-label="Search your files"
                className="h-9 w-full rounded-input border border-input bg-surface pl-9 pr-16 text-base text-foreground shadow-xs outline-none transition-colors duration-fast placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md px-1 py-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex"
                aria-label="Open command palette"
              >
                <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
                <Kbd>K</Kbd>
              </button>
            </form>
            <div className="ml-auto flex items-center gap-1 md:gap-2">
              <StorageMeter compact className="mr-2 hidden xl:flex" />
              <NotificationsBell />
              <ThemeToggle />
              <div className="ml-1">
                <UserMenu />
              </div>
            </div>
          </header>
          <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 outline-none md:px-8 md:py-8">
            <div className="mx-auto w-full max-w-[1200px]">
              {online ? <Outlet /> : <OfflinePage embedded />}
            </div>
          </main>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </UploadProvider>
  );
}
