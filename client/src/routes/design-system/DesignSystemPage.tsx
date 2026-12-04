import { useState } from 'react';
import {
  Check,
  Download,
  FileText,
  FolderOpen,
  Lock,
  Mail,
  MoreHorizontal,
  Pencil,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@/lib/brand';
import { formatBytes, formatExactTime, formatRelativeTime } from '@/lib/format';
import { ThemeToggle } from '@/components/theme-toggle';
import { Avatar, AvatarStack } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { PasswordInput } from '@/components/ui/password-input';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip } from '@/components/ui/tooltip';
import { Label } from '@/components/ui/label';
import { Row, Section } from './Section';

const COLOR_GROUPS: { title: string; tokens: string[] }[] = [
  {
    title: 'Surfaces & text',
    tokens: [
      'background',
      'surface',
      'subtle',
      'border',
      'border-strong',
      'foreground',
      'muted-foreground',
    ],
  },
  {
    title: 'Brand',
    tokens: ['primary', 'primary-hover', 'primary-soft', 'primary-emphasis', 'ring'],
  },
  {
    title: 'Status',
    tokens: [
      'success',
      'success-soft',
      'warning',
      'warning-soft',
      'danger',
      'danger-soft',
      'info',
      'info-soft',
    ],
  },
];

const TYPE_SCALE = [
  { cls: 'text-2xl font-semibold', label: '32 / Display' },
  { cls: 'text-xl font-semibold', label: '24 / Page title' },
  { cls: 'text-lg font-semibold', label: '20 / Section' },
  { cls: 'text-md font-medium', label: '16 / Emphasis' },
  { cls: 'text-base', label: '14 / Body' },
  { cls: 'text-sm text-muted-foreground', label: '13 / Secondary' },
  { cls: 'text-xs text-muted-foreground', label: '12 / Caption' },
];

const UPLOAD_STAGES = [
  { name: 'Research-Draft.docx', stage: 'Uploading', value: 42, tone: 'primary' as const },
  { name: 'Budget-Q4.xlsx', stage: 'Encrypting', value: null, tone: 'primary' as const },
  { name: 'Exam-Results-2026.pdf', stage: 'Secured', value: 100, tone: 'success' as const },
  { name: 'setup.exe', stage: 'Rejected', value: 100, tone: 'danger' as const },
];

export function DesignSystemPage() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const sampleTime = new Date(Date.now() - 3 * 60 * 1000);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 md:px-8">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <Lock className="size-4" aria-hidden />
            </span>
            <span className="text-md font-semibold">{BRAND.name}</span>
            <Badge tone="primary" className="hidden sm:inline-flex">
              Design system
            </Badge>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24 md:px-8">
        <div className="py-10">
          <h1 className="text-2xl font-semibold tracking-tight">Components & tokens</h1>
          <p className="mt-2 max-w-2xl text-md text-muted-foreground">
            The building blocks every screen is made from. Switch the theme in the top right: dark
            mode uses the same tokens, so every component is designed for both.
          </p>
        </div>

        <Section
          id="color"
          title="Colour"
          description="CSS variables in styles/tokens.css. Text pairs meet WCAG 2.2 AA in both themes."
        >
          <div className="grid gap-6 md:grid-cols-3">
            {COLOR_GROUPS.map((group) => (
              <Card key={group.title}>
                <CardHeader>
                  <CardTitle className="text-base">{group.title}</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-3">
                  {group.tokens.map((t) => (
                    <div key={t} className="flex items-center gap-2">
                      <span
                        className="size-8 shrink-0 rounded-md border border-border shadow-xs"
                        style={{ background: `rgb(var(--color-${t}))` }}
                      />
                      <span className="truncate font-mono text-xs text-muted-foreground">{t}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        </Section>

        <Section
          id="type"
          title="Typography"
          description="Inter for interface text, JetBrains Mono for hashes and identifiers. Tabular numbers in tables."
        >
          <Card>
            <CardContent className="flex flex-col divide-y divide-border">
              {TYPE_SCALE.map((t) => (
                <div
                  key={t.label}
                  className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 md:flex-row md:items-baseline md:gap-6"
                >
                  <span className="w-32 shrink-0 font-mono text-xs text-muted-foreground">
                    {t.label}
                  </span>
                  <span className={t.cls}>Share files without sharing secrets</span>
                </div>
              ))}
              <div className="flex flex-col gap-1 py-3 last:pb-0 md:flex-row md:items-baseline md:gap-6">
                <span className="w-32 shrink-0 font-mono text-xs text-muted-foreground">Mono</span>
                <span className="min-w-0 break-all font-mono text-sm">
                  sha256 9f86d081884c7d659a2feaa0c55ad015
                </span>
              </div>
            </CardContent>
          </Card>
        </Section>

        <Section
          id="buttons"
          title="Buttons"
          description="Primary for the one main action, secondary for alternatives, ghost for toolbars, destructive for irreversible actions."
        >
          <Card>
            <CardContent className="divide-y divide-border">
              <Row label="Variants">
                <Button>
                  <Upload aria-hidden /> Upload
                </Button>
                <Button variant="secondary">
                  <Share2 aria-hidden /> Share
                </Button>
                <Button variant="ghost">Cancel</Button>
                <Button variant="destructive">
                  <Trash2 aria-hidden /> Delete
                </Button>
                <Button variant="link">View activity</Button>
              </Row>
              <Row label="Sizes">
                <Button size="sm">Small</Button>
                <Button size="md">Medium</Button>
                <Button size="lg">Large</Button>
                <Button size="icon" variant="secondary" aria-label="More actions">
                  <MoreHorizontal aria-hidden />
                </Button>
              </Row>
              <Row label="States">
                <Button
                  loading={loadingDemo}
                  onClick={() => {
                    setLoadingDemo(true);
                    window.setTimeout(() => setLoadingDemo(false), 1500);
                  }}
                >
                  Sign in
                </Button>
                <Button disabled>Disabled</Button>
                <Tooltip content="You have view-only access">
                  <Button variant="secondary" aria-disabled="true">
                    <Download aria-hidden /> Download
                  </Button>
                </Tooltip>
              </Row>
            </CardContent>
          </Card>
        </Section>

        <Section
          id="forms"
          title="Form controls"
          description="Labels, hints and errors are wired to their control with ARIA so screen readers announce them."
        >
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardContent className="flex flex-col gap-5">
                <Field label="Email" hint="We never share your email." required>
                  {(p) => (
                    <Input
                      {...p}
                      type="email"
                      placeholder="you@company.com"
                      leadingIcon={<Mail />}
                      autoComplete="email"
                    />
                  )}
                </Field>
                <Field label="Password" error="Use at least 12 characters." required>
                  {(p) => <PasswordInput {...p} defaultValue="short" autoComplete="new-password" />}
                </Field>
                <Field label="Search files">
                  {(p) => <Input {...p} placeholder="Search by name" leadingIcon={<Search />} />}
                </Field>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-5">
                <Field label="Permission">
                  {(p) => (
                    <Select defaultValue="VIEW">
                      <SelectTrigger id={p.id} aria-describedby={p['aria-describedby']}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="VIEW">Can view</SelectItem>
                        <SelectItem value="DOWNLOAD">Can download</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </Field>
                <div className="flex items-center justify-between gap-4">
                  <div className="flex flex-col">
                    <Label htmlFor="ds-expiry">Set an expiry date</Label>
                    <span className="text-sm text-muted-foreground">
                      Access ends automatically.
                    </span>
                  </div>
                  <Switch id="ds-expiry" defaultChecked />
                </div>
                <Tabs defaultValue="all">
                  <TabsList aria-label="Filter activity">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="allowed">
                      <ShieldCheck aria-hidden /> Allowed
                    </TabsTrigger>
                    <TabsTrigger value="denied">
                      <ShieldAlert aria-hidden /> Denied
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="all" className="text-sm text-muted-foreground">
                    Every security event.
                  </TabsContent>
                  <TabsContent value="allowed" className="text-sm text-muted-foreground">
                    Successful actions only.
                  </TabsContent>
                  <TabsContent value="denied" className="text-sm text-muted-foreground">
                    Blocked attempts, highlighted in rose.
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section
          id="data"
          title="Data display"
          description="Badges for status, avatars for people, human-readable numbers with exact values in tooltips."
        >
          <Card>
            <CardContent className="divide-y divide-border">
              <Row label="Badges">
                <Badge tone="primary" mono>
                  <Lock aria-hidden /> AES-256-GCM
                </Badge>
                <Badge tone="success">
                  <Check aria-hidden /> Integrity verified
                </Badge>
                <Badge tone="info">Can download</Badge>
                <Badge>Can view</Badge>
                <Badge tone="warning" dot>
                  Expires in 2 days
                </Badge>
                <Badge tone="danger" dot>
                  Access denied
                </Badge>
              </Row>
              <Row label="Avatars">
                <Avatar email="alice@example.com" size="lg" />
                <Avatar email="bob.martin@example.com" size="md" />
                <Avatar email="charlie@example.com" size="sm" />
                <AvatarStack
                  emails={[
                    'bob@example.com',
                    'charlie@example.com',
                    'dana@example.com',
                    'eve@example.com',
                    'frank@example.com',
                  ]}
                />
              </Row>
              <Row label="Formatting">
                <span className="tabular text-base">{formatBytes(2_516_582)}</span>
                <span className="tabular text-base">{formatBytes(52_428_800)}</span>
                <Tooltip content={formatExactTime(sampleTime)}>
                  <button
                    type="button"
                    className="rounded text-base underline decoration-dotted underline-offset-4"
                  >
                    <time dateTime={sampleTime.toISOString()}>
                      {formatRelativeTime(sampleTime)}
                    </time>
                  </button>
                </Tooltip>
                <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                  Open command palette <Kbd>⌘</Kbd>
                  <Kbd>K</Kbd>
                </span>
              </Row>
            </CardContent>
          </Card>
        </Section>

        <Section
          id="feedback"
          title="Progress & loading"
          description="Real progress only: the upload queue shows each file's actual stage. Skeletons stand in while data loads."
        >
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Upload queue</CardTitle>
                <CardDescription>Uploading → Encrypting → Secured</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {UPLOAD_STAGES.map((u) => (
                  <div key={u.name} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2">
                        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate font-medium">{u.name}</span>
                      </span>
                      <span
                        className={
                          u.tone === 'danger'
                            ? 'text-danger-text'
                            : u.tone === 'success'
                              ? 'text-success-text'
                              : 'text-muted-foreground'
                        }
                      >
                        {u.stage}
                      </span>
                    </div>
                    <Progress value={u.value} tone={u.tone} label={`${u.name}: ${u.stage}`} />
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card aria-busy="true">
              <CardHeader>
                <CardTitle className="text-base">Loading state</CardTitle>
                <CardDescription>
                  <span className="sr-only">Loading files…</span>
                  Shimmer respects reduced motion.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="size-9 rounded-lg" />
                    <div className="flex flex-1 flex-col gap-2">
                      <Skeleton className="h-3 w-3/5" />
                      <Skeleton className="h-3 w-2/5" />
                    </div>
                    <Skeleton className="h-6 w-16 rounded-full" />
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section
          id="overlays"
          title="Overlays"
          description="Dialogs and drawers trap focus and close on Escape. Destructive actions always confirm and name what is affected."
        >
          <Card>
            <CardContent className="flex flex-wrap gap-3">
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="secondary">
                    <Share2 aria-hidden /> Open dialog
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Share “Exam-Results-2026.pdf”</DialogTitle>
                    <DialogDescription>Only people you add can open this file.</DialogDescription>
                  </DialogHeader>
                  <Field label="Email">
                    {(p) => <Input {...p} type="email" placeholder="name@company.com" />}
                  </Field>
                  <DialogFooter>
                    <Button variant="secondary">Cancel</Button>
                    <Button>Share</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
                Revoke access
              </Button>
              <ConfirmDialog
                open={confirmOpen}
                onOpenChange={setConfirmOpen}
                title="Revoke access?"
                description={
                  <>
                    <strong className="font-medium text-foreground">bob@example.com</strong> will
                    lose access to{' '}
                    <strong className="font-medium text-foreground">Exam-Results-2026.pdf</strong>{' '}
                    immediately.
                  </>
                }
                confirmLabel="Revoke access"
                loading={revoking}
                onConfirm={() => {
                  setRevoking(true);
                  window.setTimeout(() => {
                    setRevoking(false);
                    setConfirmOpen(false);
                    toast.success('Access revoked', {
                      description: 'Bob can no longer open this file.',
                    });
                  }, 900);
                }}
              />

              <Drawer>
                <DrawerTrigger asChild>
                  <Button variant="secondary">Open drawer</Button>
                </DrawerTrigger>
                <DrawerContent>
                  <DrawerHeader>
                    <DrawerTitle className="text-lg font-semibold">
                      Exam-Results-2026.pdf
                    </DrawerTitle>
                    <DrawerDescription className="text-sm text-muted-foreground">
                      PDF · {formatBytes(2_516_582)}
                    </DrawerDescription>
                  </DrawerHeader>
                  <DrawerBody className="flex flex-col gap-4">
                    <Card className="bg-primary-soft/40">
                      <CardContent className="flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <ShieldCheck className="size-4 text-success-text" aria-hidden />{' '}
                          Encryption
                        </div>
                        <dl className="grid grid-cols-2 gap-y-1 text-sm">
                          <dt className="text-muted-foreground">Algorithm</dt>
                          <dd className="font-mono">AES-256-GCM</dd>
                          <dt className="text-muted-foreground">Key version</dt>
                          <dd className="font-mono">v1</dd>
                        </dl>
                      </CardContent>
                    </Card>
                  </DrawerBody>
                </DrawerContent>
              </Drawer>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="icon" aria-label="File actions">
                    <MoreHorizontal aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem>
                    <Download aria-hidden /> Download
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Share2 aria-hidden /> Share
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Pencil aria-hidden /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive>
                    <Trash2 aria-hidden /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                variant="ghost"
                onClick={() =>
                  toast.success('File secured', {
                    description: 'Exam-Results-2026.pdf is encrypted and stored.',
                  })
                }
              >
                Success toast
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  toast.error('This file type isn’t allowed', {
                    description: 'Upload a PDF, image or Office file.',
                  })
                }
              >
                Error toast
              </Button>
            </CardContent>
          </Card>
        </Section>

        <Section
          id="empty"
          title="Empty state"
          description="Every list has an illustrated empty state with a next step."
        >
          <EmptyState
            icon={<FolderOpen />}
            title="No files yet"
            description="Drop a file anywhere on this page, or choose one. It’s encrypted before it’s stored."
            action={
              <Button>
                <Upload aria-hidden /> Upload a file
              </Button>
            }
          />
        </Section>
      </main>
    </div>
  );
}
