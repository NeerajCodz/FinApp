'use client';

import React from 'react';
import {
  BarChart3,
  CircleAlert,
  Home,
  Landmark,
  ReceiptText,
  Settings,
  Target,
  Users,
} from 'lucide-react';
import {
  Accordion,
  Alert,
  AlertDialog,
  Attachment,
  Breadcrumb,
  Bubble,
  Button,
  Collapsible,
  Command,
  ConfirmDialogProvider,
  ContextMenu,
  Dialog,
  useConfirm,
  Direction,
  Drawer,
  DropdownMenu,
  Empty,
  HoverCard,
  Input,
  CardListSkeleton,
  DashboardSkeleton,
  ListSkeleton,
  ShellSkeleton,
  Menubar,
  Message,
  MessageScroller,
  NavigationMenu,
  OnboardingAvatarPicker,
  PageHeader,
  Pagination,
  Popover,
  Progress,
  ProfilePreview,
  Resizable,
  ScrollArea,
  SectionHeader,
  Sheet,
  MainLandmark,
  SkipLink,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarItem,
  Skeleton,
  Spinner,
  Tabs,
  TabPanel,
  Text,
  ThinkingOrb,
  Toast,
  Tooltip,
  Typography,
  useTheme,
  View,
  type AlertVariant,
  type AttachmentState,
  type HeadingVariant,
  type MessageStatus,
  type MessageType,
  type ThinkingOrbState,
} from '@finapp/ui/web';
import { Illustration } from '@finapp/ui/illustrations';
import { ThemedFrame } from '@/components/docs/themed-frame';
import { transactions } from './data';
import { bool, num, pick, str, type Demo } from './types';

const AVATAR_CHOICES = Array.from({ length: 12 }, (_, i) => ({ avatarId: `AV${i * 8}` }));

function OverlayDemo({ kind, title }: { kind: 'dialog' | 'sheet' | 'drawer'; title: string }) {
  const [open, setOpen] = React.useState(false);
  const Overlay = kind === 'dialog' ? Dialog : kind === 'sheet' ? Sheet : Drawer;
  return (
    <>
      <Button variant="outline" onPress={() => setOpen(true)}>
        Open {kind}
      </Button>
      <Overlay visible={open} onClose={() => setOpen(false)} title={title}>
        <div className="sc-stack">
          <Text>Amounts, payer and split stay in sync across devices.</Text>
          <Input aria-label="Title" defaultValue="Dinner at Thalassa" />
          <Button onPress={() => setOpen(false)}>Save</Button>
        </div>
      </Overlay>
    </>
  );
}

export const overlayDemos: Record<string, Demo> = {
  // ---------- Feedback ----------
  alert: {
    code: `import { Alert, Button } from '@finapp/ui/web';

<Alert
  variant="warning"
  title="Budget almost used"
  description="You have spent 85% of Dining this month."
  action={<Button size="sm" variant="outline">Review</Button>}
  onDismiss={dismiss}
/>`,
    stretch: true,
    Preview: () => (
      <div className="sc-stack">
        <Alert title="Synced" description="All changes are saved to the cloud." />
        <Alert variant="success" title="Settled up" description="Priya paid you ₹1,200." />
        <Alert
          variant="warning"
          title="Budget almost used"
          description="You have spent 85% of Dining this month."
          action={
            <Button size="sm" variant="outline">
              Review
            </Button>
          }
        />
        <Alert
          variant="destructive"
          title="Sync failed"
          description="3 changes are waiting. Check your connection."
          icon={<CircleAlert size={18} />}
          onDismiss={() => {}}
        />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Alert
          variant={pick<AlertVariant>(state, 'variant', 'default')}
          title={str(state, 'title')}
          description={str(state, 'description')}
          onDismiss={() => {}}
        />
      </div>
    ),
  },
  progress: {
    code: `import { Progress } from '@finapp/ui/web';

<Progress value={62} aria-label="Goal progress" />
<Progress value={92} aria-label="Dining limit" color="var(--finapp-warning)" height={8} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Progress value={38} aria-label="Laptop goal" />
        <Progress value={62} aria-label="Japan trip" color="var(--finapp-income)" />
        <Progress value={92} aria-label="Dining limit" color="var(--finapp-warning)" height={8} />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Progress
          aria-label="Progress"
          value={num(state, 'value', 62)}
          height={num(state, 'height', 6)}
          color={str(state, 'color') || undefined}
        />
      </div>
    ),
  },
  skeleton: {
    code: `import { ListSkeleton, Skeleton } from '@finapp/ui/web';

<Skeleton width="60%" height={24} />
<ListSkeleton rows={3} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Skeleton width="60%" height={24} />
        <Skeleton height={14} />
        <ListSkeleton rows={3} />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Skeleton height={num(state, 'height', 18)} />
        <ListSkeleton rows={num(state, 'rows', 4)} avatar={bool(state, 'avatar', true)} />
      </div>
    ),
  },
  'page-skeletons': {
    code: `import { CardListSkeleton, DashboardSkeleton, ShellSkeleton } from '@finapp/ui/web';

<DashboardSkeleton />
<ShellSkeleton />
<CardListSkeleton cards={2} rows={3} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <DashboardSkeleton showHeader={false} />
        <ShellSkeleton />
        <CardListSkeleton cards={2} rows={2} />
      </div>
    ),
    Playground: ({ state }) => (
      <CardListSkeleton
        cards={num(state, 'cards', 3)}
        rows={num(state, 'rows', 3)}
        label={str(state, 'label') || 'Loading'}
      />
    ),
  },
  spinner: {
    code: `import { Spinner } from '@finapp/ui/web';

<Spinner label="Syncing" />`,
    Preview: () => (
      <div className="sc-row">
        <Spinner size={16} label="Small" />
        <Spinner label="Syncing" />
        <Spinner size={40} label="Large" />
      </div>
    ),
    Playground: ({ state }) => (
      <Spinner size={num(state, 'size', 24)} label={str(state, 'label') || undefined} />
    ),
  },
  empty: {
    code: `import { Button, Empty } from '@finapp/ui/web';
import { Illustration } from '@finapp/ui/illustrations';
import { ThemedFrame } from '@/components/docs/themed-frame';

<Empty
  icon={<Illustration scene="transaction" size={140} />}
  title="No transactions yet"
  description="Add one to see it here."
  action={<Button>Add expense</Button>}
/>`,
    Preview: () => (
      <Empty
        icon={<Illustration scene="transaction" size={140} />}
        title="No transactions yet"
        description="Add one to see it here."
        action={<Button>Add expense</Button>}
      />
    ),
    Playground: ({ state }) => (
      <Empty
        icon={<Illustration scene="search" size={120} />}
        title={str(state, 'title', 'Nothing here')}
        description={str(state, 'description') || undefined}
      />
    ),
  },
  toast: {
    code: `import { Toast } from '@finapp/ui/web';

<Toast message="Expense saved" />`,
    Preview: () => <Toast message="Expense saved" />,
    Playground: ({ state }) => <Toast message={str(state, 'message', 'Expense saved')} />,
  },
  'thinking-orb': {
    code: `import { ThinkingOrb } from '@finapp/ui/web';

<ThinkingOrb state="reasoning" size={40} label="FinAI is thinking" caption="Reading your statement" />`,
    Preview: () => (
      <div className="sc-row" style={{ gap: 28 }}>
        {(['idle', 'working', 'reasoning', 'searching', 'waiting'] as const).map((state) => (
          <div key={state} className="sc-stack" style={{ justifyItems: 'center' }}>
            <ThinkingOrb state={state} size={40} label={`FinAI ${state}`} />
            <span className="sc-subtle">{state}</span>
          </div>
        ))}
      </div>
    ),
    Playground: ({ state }) => (
      <ThinkingOrb
        state={pick<ThinkingOrbState>(state, 'state', 'reasoning')}
        size={num(state, 'size', 40)}
        caption={str(state, 'caption') || undefined}
        paused={bool(state, 'paused')}
        label="FinAI"
      />
    ),
  },
  attachment: {
    code: `import { Attachment } from '@finapp/ui/web';

<Attachment name="receipt-may.pdf" mimeType="application/pdf" sizeLabel="240 KB" onOpen={open} onRemove={remove} />
<Attachment name="bill.jpg" mimeType="image/jpeg" state="uploading" progress={45} />
<Attachment name="statement.csv" state="failed" />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Attachment
          name="receipt-may.pdf"
          mimeType="application/pdf"
          sizeLabel="240 KB"
          onOpen={() => {}}
          onRemove={() => {}}
        />
        <Attachment name="bill.jpg" mimeType="image/jpeg" state="uploading" progress={45} />
        <Attachment name="statement.csv" mimeType="text/csv" state="failed" onRemove={() => {}} />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Attachment
          name={str(state, 'name', 'receipt.pdf')}
          sizeLabel={str(state, 'sizeLabel') || undefined}
          state={pick<AttachmentState>(state, 'state', 'ready')}
          progress={num(state, 'progress', 0)}
          onRemove={() => {}}
        />
      </div>
    ),
  },
  // ---------- Overlays ----------
  popover: {
    code: `import { Button, Popover } from '@finapp/ui/web';

<div style={{ position: 'relative' }}>
  <Button onPress={() => setOpen(!open)}>Details</Button>
  <Popover visible={open}>Paid by Priya · split 3 ways</Popover>
</div>`,
    Preview: () => {
      const [open, setOpen] = React.useState(true);
      return (
        <div style={{ position: 'relative', minHeight: 140 }}>
          <Button variant="outline" onPress={() => setOpen((value) => !value)}>
            {open ? 'Hide details' : 'Show details'}
          </Button>
          <Popover visible={open}>
            <Text>Paid by Priya · split 3 ways</Text>
          </Popover>
        </div>
      );
    },
    Playground: ({ state }) => (
      <div style={{ position: 'relative', minHeight: 140 }}>
        <Button variant="outline">Anchor</Button>
        <Popover visible={bool(state, 'visible', true)}>
          <Text>Paid by Priya · split 3 ways</Text>
        </Popover>
      </div>
    ),
  },
  dialog: {
    code: `import { Button, Dialog, Drawer, Sheet } from '@finapp/ui/web';

<Button onPress={() => setOpen(true)}>Edit</Button>
<Dialog visible={open} onClose={() => setOpen(false)} title="Edit transaction">
  …
</Dialog>
// Same API: <Sheet> slides up from the bottom, <Drawer> from the side.`,
    Preview: () => (
      <div className="sc-row">
        <OverlayDemo kind="dialog" title="Edit transaction" />
        <OverlayDemo kind="sheet" title="Quick add" />
        <OverlayDemo kind="drawer" title="Filters" />
      </div>
    ),
    Playground: ({ state }) => <OverlayDemo kind="dialog" title={str(state, 'title', 'Actions')} />,
  },
  'alert-dialog': {
    code: `import { AlertDialog, Button } from '@finapp/ui/web';

<AlertDialog
  visible={open}
  onClose={() => setOpen(false)}
  title="Delete account?"
  description="Its 214 transactions move to trash for 30 days."
  confirmLabel="Delete"
  destructive
  onConfirm={deleteAccount}
/>`,
    Preview: () => {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <Button variant="destructive" onPress={() => setOpen(true)}>
            Delete account
          </Button>
          <AlertDialog
            visible={open}
            onClose={() => setOpen(false)}
            title="Delete account?"
            description="Its 214 transactions move to trash for 30 days."
            confirmLabel="Delete"
            destructive
            onConfirm={() => new Promise<void>((resolve) => setTimeout(resolve, 800))}
          />
        </>
      );
    },
    Playground: ({ state }) => {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <Button variant="outline" onPress={() => setOpen(true)}>
            Open
          </Button>
          <AlertDialog
            visible={open}
            onClose={() => setOpen(false)}
            title={str(state, 'title') || undefined}
            description={str(state, 'description') || undefined}
            confirmLabel={str(state, 'confirmLabel') || undefined}
            cancelLabel={str(state, 'cancelLabel') || undefined}
            destructive={bool(state, 'destructive')}
            onConfirm={() => setOpen(false)}
          />
        </>
      );
    },
  },
  'confirm-dialog-provider': {
    code: `import { Button, ConfirmDialogProvider, useConfirm } from '@finapp/ui/web';

function DeleteTransactionButton() {
  const confirm = useConfirm();
  return (
    <Button
      variant="destructive"
      onPress={async () => {
        const ok = await confirm({
          title: 'Move transaction to Trash?',
          description:
            'This transaction will move to Trash and stay recoverable for 30 days before permanent removal.',
          confirmLabel: 'Move to Trash',
          destructive: true,
        });
        if (ok) {
          // soft-delete transaction
        }
      }}
    >
      Delete transaction
    </Button>
  );
}

<ConfirmDialogProvider>
  <DeleteTransactionButton />
</ConfirmDialogProvider>`,
    Preview: () => {
      function DemoInner() {
        const confirm = useConfirm();
        const [result, setResult] = React.useState<string>('No confirmation yet');
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Button
              variant="destructive"
              onPress={async () => {
                const confirmed = await confirm({
                  title: 'Move transaction to Trash?',
                  description:
                    'This transaction will move to Trash and stay recoverable for 30 days before permanent removal.',
                  confirmLabel: 'Move to Trash',
                  destructive: true,
                });
                setResult(confirmed ? 'Moved to Trash' : 'Cancelled');
              }}
            >
              Delete transaction
            </Button>
            <span style={{ fontSize: 13, color: 'var(--finapp-foreground-muted)' }}>{result}</span>
          </div>
        );
      }
      return (
        <ConfirmDialogProvider>
          <DemoInner />
        </ConfirmDialogProvider>
      );
    },
  },
  'dropdown-menu': {
    code: `import { Button, DropdownMenu } from '@finapp/ui/web';

<DropdownMenu>
  <Button variant="ghost">Edit</Button>
  <Button variant="ghost">Duplicate</Button>
  <Button variant="ghost">Delete</Button>
</DropdownMenu>`,
    Preview: () => (
      <DropdownMenu>
        <Button variant="ghost">Edit</Button>
        <Button variant="ghost">Duplicate</Button>
        <Button variant="ghost">Move to trash</Button>
      </DropdownMenu>
    ),
  },
  'context-menu': {
    code: `import { ContextMenu } from '@finapp/ui/web';

<ContextMenu
  menuLabel="Transaction actions"
  items={[
    { label: 'Edit', onSelect: edit },
    { label: 'Duplicate', onSelect: duplicate },
    { label: 'Delete', destructive: true, onSelect: remove },
  ]}
>
  <TransactionRow … />
</ContextMenu>`,
    Preview: () => {
      const [last, setLast] = React.useState('nothing yet');
      return (
        <div className="sc-stack" style={{ justifyItems: 'center', minHeight: 180 }}>
          <ContextMenu
            menuLabel="Transaction actions"
            items={[
              { label: 'Edit', onSelect: () => setLast('Edit') },
              { label: 'Duplicate', onSelect: () => setLast('Duplicate') },
              { label: 'Split with…', disabled: true, onSelect: () => {} },
              { label: 'Delete', destructive: true, onSelect: () => setLast('Delete') },
            ]}
          >
            <div className="sc-panel" style={{ minWidth: 260, textAlign: 'center' }}>
              Right-click (or press the Menu key) here
            </div>
          </ContextMenu>
          <span className="sc-subtle">Last action: {last}</span>
        </div>
      );
    },
    Playground: ({ state }) => (
      <div style={{ minHeight: 200 }}>
        <ContextMenu
          key={`${bool(state, 'open')}-${bool(state, 'defaultOpen')}`}
          defaultOpen={bool(state, 'open') || bool(state, 'defaultOpen')}
          menuLabel={str(state, 'menuLabel') || undefined}
          items={[
            { label: 'Edit', onSelect: () => {} },
            { label: 'Delete', destructive: true, onSelect: () => {} },
          ]}
        >
          <div className="sc-panel">Right-click here</div>
        </ContextMenu>
      </div>
    ),
  },
  'hover-card': {
    code: `import { HoverCard } from '@finapp/ui/web';

<HoverCard content={<ProfileSummary person={priya} />} label="Priya Nair">
  @priya
</HoverCard>`,
    Preview: () => (
      <div style={{ minHeight: 160 }}>
        <Text>
          Paid by{' '}
          <HoverCard
            label="Priya Nair"
            content={<ProfilePreview displayName="Priya Nair" username="priya" avatarId="AV21" />}
          >
            @priya
          </HoverCard>
        </Text>
      </div>
    ),
    Playground: ({ state }) => (
      <div style={{ minHeight: 160 }}>
        <HoverCard
          label={str(state, 'label') || undefined}
          defaultOpen={bool(state, 'defaultOpen')}
          content={<Text>3 shared groups · owes you ₹1,200</Text>}
        >
          @sam
        </HoverCard>
      </div>
    ),
  },
  tooltip: {
    code: `import { Tooltip } from '@finapp/ui/web';

<Tooltip label="Synced 2 minutes ago"><SyncIcon /></Tooltip>`,
    Preview: () => (
      <div style={{ paddingTop: 40 }}>
        <Tooltip label="Synced 2 minutes ago">
          <Button variant="outline">Hover or focus me</Button>
        </Tooltip>
      </div>
    ),
    Playground: ({ state }) => (
      <div style={{ paddingTop: 40 }}>
        <Tooltip label={str(state, 'label', 'Tooltip')}>
          <Button variant="outline">Hover or focus me</Button>
        </Tooltip>
      </div>
    ),
  },
  command: {
    code: `import { Command } from '@finapp/ui/web';

<Command placeholder="Search transactions" onSubmit={(text) => search(text)} />`,
    Preview: () => {
      const [submitted, setSubmitted] = React.useState('');
      return (
        <div className="sc-demo-col">
          <Command placeholder="Search transactions" onSubmit={setSubmitted} />
          <span className="sc-subtle">Submitted: {submitted || '—'}</span>
        </div>
      );
    },
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Command placeholder={str(state, 'placeholder') || undefined} />
      </div>
    ),
  },
  // ---------- Navigation ----------
  tabs: {
    code: `import { Tabs } from '@finapp/ui/web';

<Tabs
  label="Period"
  value={period}
  onChange={setPeriod}
  tabs={[{ label: 'Week', value: 'week' }, { label: 'Month', value: 'month' }, { label: 'Year', value: 'year' }]}
/>`,
    Preview: () => {
      const [value, setValue] = React.useState('month');
      return (
        <Tabs
          label="Period"
          value={value}
          onChange={setValue}
          tabs={[
            { label: 'Week', value: 'week' },
            { label: 'Month', value: 'month' },
            { label: 'Year', value: 'year' },
          ]}
        />
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState(str(state, 'value', 'week') || 'week');
      return (
        <Tabs
          label={str(state, 'label') || undefined}
          value={value}
          onChange={setValue}
          tabs={[
            { label: 'Week', value: 'week' },
            { label: 'Month', value: 'month' },
          ]}
        />
      );
    },
  },
  'tab-panel': {
    code: `import { TabPanel, Tabs } from '@finapp/ui/web';

<Tabs
  label="Period"
  idPrefix="period"
  panelId="period-panel"
  value={period}
  onChange={setPeriod}
  tabs={[{ label: 'Week', value: 'week', id: 'period-tab-week' }, { label: 'Month', value: 'month', id: 'period-tab-month' }]}
/>
<TabPanel id="period-panel" labelledBy={\`period-tab-\${period}\`}>
  Showing {period} summary.
</TabPanel>`,
    Preview: () => {
      const [value, setValue] = React.useState('week');
      return (
        <div className="sc-demo-col">
          <Tabs
            label="Period"
            idPrefix="demo-period"
            panelId="demo-period-panel"
            value={value}
            onChange={setValue}
            tabs={[
              { label: 'Week', value: 'week', id: 'demo-period-tab-week' },
              { label: 'Month', value: 'month', id: 'demo-period-tab-month' },
            ]}
          />
          <TabPanel id="demo-period-panel" labelledBy={`demo-period-tab-${value}`}>
            <Text>Showing {value} summary.</Text>
          </TabPanel>
        </div>
      );
    },
    Playground: ({ state }) => (
      <TabPanel
        id={str(state, 'id', 'demo-panel') || 'demo-panel'}
        labelledBy={str(state, 'labelledBy', 'demo-tab') || 'demo-tab'}
      >
        <Text>{str(state, 'children', 'Active tab panel content.')}</Text>
      </TabPanel>
    ),
  },
  breadcrumb: {
    code: `import { Breadcrumb } from '@finapp/ui/web';

<Breadcrumb
  items={[
    { label: 'Groups', href: '/groups' },
    { label: 'Goa trip', href: '/group/goa' },
    { label: 'Dinner at Thalassa', current: true },
  ]}
/>`,
    Preview: () => (
      <Breadcrumb
        items={[
          { label: 'Groups', href: '#groups' },
          { label: 'Goa trip', href: '#goa' },
          { label: 'Dinner at Thalassa', current: true },
        ]}
      />
    ),
    Playground: ({ state }) => (
      <Breadcrumb
        label={str(state, 'label') || undefined}
        items={[
          { label: 'Home', href: '#home' },
          { label: 'Accounts', current: true },
        ]}
      />
    ),
  },
  'skip-link': {
    code: `import { SkipLink } from '@finapp/ui/web';

<SkipLink href="#main" />`,
    Preview: () => (
      <div style={{ display: 'grid', gap: 8 }}>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--finapp-foreground-muted)' }}>
          Press Tab into this preview to reveal the fixed top-left skip link.
        </p>
        <SkipLink href="#main" />
      </div>
    ),
    Playground: ({ state }) => (
      <SkipLink href={str(state, 'href') || '#main'}>
        {str(state, 'children') || 'Skip to content'}
      </SkipLink>
    ),
  },
  'main-landmark': {
    code: `import { MainLandmark, SkipLink } from '@finapp/ui/web';

<SkipLink href="#main" />
<MainLandmark>Primary page content</MainLandmark>`,
    Preview: () => (
      <MainLandmark id="main-landmark-preview">
        <p style={{ margin: 0, fontSize: 13, color: 'var(--finapp-foreground-muted)' }}>
          Focusable primary page landmark (tabIndex=-1).
        </p>
      </MainLandmark>
    ),
    Playground: ({ state }) => (
      <MainLandmark id={str(state, 'id') || 'main-landmark-playground'}>
        {str(state, 'children') || 'Primary page content'}
      </MainLandmark>
    ),
  },
  menubar: {
    code: `import { Menubar } from '@finapp/ui/web';

<Menubar
  ariaLabel="Ledger views"
  defaultValue="list"
  items={[{ value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar' }, { value: 'chart', label: 'Chart' }]}
/>`,
    Preview: () => (
      <Menubar
        ariaLabel="Ledger views"
        defaultValue="list"
        items={[
          { value: 'list', label: 'List' },
          { value: 'calendar', label: 'Calendar' },
          { value: 'chart', label: 'Chart' },
          { value: 'map', label: 'Map', disabled: true },
        ]}
      />
    ),
    Playground: ({ state }) => (
      <Menubar
        ariaLabel={str(state, 'ariaLabel') || undefined}
        orientation={pick(state, 'orientation', 'horizontal')}
        defaultValue="list"
        items={[
          { value: 'list', label: 'List' },
          { value: 'calendar', label: 'Calendar' },
          { value: 'chart', label: 'Chart' },
        ]}
      />
    ),
  },
  'navigation-menu': {
    code: `import { NavigationMenu } from '@finapp/ui/web';

<NavigationMenu
  ariaLabel="Main"
  defaultActiveValue="home"
  items={[
    { value: 'home', label: 'Home', href: '/' },
    { value: 'money', label: 'Money', children: [
      { value: 'accounts', label: 'Accounts', href: '/accounts' },
      { value: 'goals', label: 'Goals', href: '/goals' },
    ] },
    { value: 'groups', label: 'Groups', href: '/groups' },
  ]}
/>`,
    Preview: () => (
      <div style={{ minHeight: 180 }}>
        <NavigationMenu
          ariaLabel="Main"
          defaultActiveValue="home"
          onNavigate={() => {}}
          items={[
            { value: 'home', label: 'Home', href: '#home' },
            {
              value: 'money',
              label: 'Money',
              children: [
                { value: 'accounts', label: 'Accounts', href: '#accounts' },
                { value: 'goals', label: 'Goals', href: '#goals' },
              ],
            },
            { value: 'groups', label: 'Groups', href: '#groups' },
          ]}
        />
      </div>
    ),
  },
  pagination: {
    code: `import { Pagination } from '@finapp/ui/web';

<Pagination currentPage={page} totalPages={12} onPageChange={setPage} />`,
    Preview: () => {
      const [page, setPage] = React.useState(3);
      return <Pagination currentPage={page} totalPages={12} onPageChange={setPage} />;
    },
    Playground: ({ state }) => {
      const total = num(state, 'totalPages', 12);
      const [page, setPage] = React.useState(num(state, 'currentPage', 1));
      React.useEffect(() => setPage(num(state, 'currentPage', 1)), [state]);
      return (
        <Pagination
          currentPage={Math.min(page, total)}
          totalPages={total}
          onPageChange={setPage}
          ariaLabel={str(state, 'ariaLabel') || undefined}
        />
      );
    },
  },
  sidebar: {
    code: `import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarItem } from '@finapp/ui/web';

<Sidebar label="Workspace">
  <SidebarHeader>finapp</SidebarHeader>
  <SidebarContent>
    <SidebarItem href="/" icon={<Home size={18} />} active>Home</SidebarItem>
    <SidebarItem href="/accounts" icon={<Landmark size={18} />}>Accounts</SidebarItem>
  </SidebarContent>
  <SidebarFooter>
    <SidebarItem href="/settings" icon={<Settings size={18} />}>Settings</SidebarItem>
  </SidebarFooter>
</Sidebar>`,
    Preview: () => <SidebarExample />,
    Playground: ({ state }) => (
      <SidebarExample
        label={str(state, 'label') || undefined}
        defaultCollapsed={bool(state, 'defaultCollapsed')}
      />
    ),
  },
  'page-header': {
    code: `import { Button, PageHeader } from '@finapp/ui/web';

<PageHeader
  title="Categories"
  subtitle="Organize your spending and income."
  actions={<Button size="sm">Add category</Button>}
/>`,
    stretch: true,
    Preview: () => (
      <div className="sc-demo-col">
        <PageHeader
          title="Categories"
          subtitle="Organize your spending and income."
          actions={<Button size="sm">Add category</Button>}
        />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <PageHeader
          title={str(state, 'title', 'Categories')}
          titleVariant={pick<HeadingVariant>(state, 'titleVariant', 'title')}
          subtitle="Organize your spending and income."
        />
      </div>
    ),
  },
  'section-header': {
    code: `import { Button, SectionHeader } from '@finapp/ui/web';

<SectionHeader title="Recent activity" action={<Button variant="ghost" size="sm">See all</Button>} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <SectionHeader
          title="Recent activity"
          action={
            <Button variant="ghost" size="sm">
              See all
            </Button>
          }
        />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <SectionHeader title={str(state, 'title', 'Recent activity')} />
      </div>
    ),
  },
  // ---------- Layout ----------
  resizable: {
    code: `import { Resizable } from '@finapp/ui/web';

<Resizable initialSize={40} minSize={20} maxSize={80} accessibilityLabel="Resize list">
  <TransactionList />
  <TransactionDetail />
</Resizable>`,
    stretch: true,
    Preview: () => (
      <div style={{ height: 220 }}>
        <Resizable initialSize={40} minSize={20} maxSize={80} accessibilityLabel="Resize list">
          <div className="sc-panel" style={{ height: '100%' }}>
            List
          </div>
          <div className="sc-panel" style={{ height: '100%' }}>
            Detail
          </div>
        </Resizable>
      </div>
    ),
    Playground: ({ state }) => (
      <div style={{ height: 200, width: '100%' }}>
        <Resizable
          key={`${num(state, 'initialSize')}-${pick(state, 'orientation', 'horizontal')}`}
          orientation={pick(state, 'orientation', 'horizontal')}
          initialSize={num(state, 'initialSize', 50)}
          minSize={num(state, 'minSize', 10)}
          maxSize={num(state, 'maxSize', 90)}
          step={num(state, 'step', 5)}
          accessibilityLabel="Resize panes"
        >
          <div className="sc-panel" style={{ height: '100%' }}>
            A
          </div>
          <div className="sc-panel" style={{ height: '100%' }}>
            B
          </div>
        </Resizable>
      </div>
    ),
  },
  'scroll-area': {
    code: `import { ScrollArea } from '@finapp/ui/web';

<ScrollArea style={{ maxHeight: 180 }} tabIndex={0} aria-label="Transactions">
  {transactions.map((t) => <TransactionRow key={t.id} {...t} />)}
</ScrollArea>`,
    Preview: () => (
      <div className="sc-demo-col">
        <ScrollArea style={{ maxHeight: 160 }} tabIndex={0} aria-label="Transactions">
          {[...transactions, ...transactions].map((t, i) => (
            <p key={`${t.id}-${i}`} style={{ margin: '8px 0' }}>
              {t.title}
            </p>
          ))}
        </ScrollArea>
      </div>
    ),
  },
  collapsible: {
    code: `import { Accordion, Collapsible } from '@finapp/ui/web';

<Collapsible title="How are balances calculated?" defaultOpen>…</Collapsible>
<Accordion title="What counts as a transfer?">…</Accordion>`,
    Preview: () => (
      <div className="sc-demo-col">
        <Collapsible title="How are balances calculated?" defaultOpen>
          <Text>Opening balance plus posted income, minus expenses and outgoing transfers.</Text>
        </Collapsible>
        <Accordion title="What counts as a transfer?">
          <Text>Money moved between two of your own accounts.</Text>
        </Accordion>
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Collapsible
          key={String(bool(state, 'defaultOpen'))}
          title={str(state, 'title', 'Details')}
          defaultOpen={bool(state, 'defaultOpen')}
        >
          <Text>Hidden content.</Text>
        </Collapsible>
      </div>
    ),
  },
  direction: {
    code: `import { Direction } from '@finapp/ui/web';

<Direction dir="rtl">
  <TransactionRow … />
</Direction>`,
    Preview: () => (
      <div className="sc-grid" style={{ width: '100%' }}>
        {(['ltr', 'rtl'] as const).map((dir) => (
          <Direction key={dir} dir={dir}>
            <div className="sc-panel">
              <SectionHeader title={dir === 'rtl' ? 'النشاط الأخير' : 'Recent activity'} />
              <Text>{dir.toUpperCase()}</Text>
            </div>
          </Direction>
        ))}
      </div>
    ),
    Playground: ({ state }) => (
      <Direction dir={pick(state, 'dir', 'ltr')}>
        <div className="sc-panel" style={{ minWidth: 260 }}>
          <SectionHeader
            title="Accounts"
            action={
              <Button size="sm" variant="ghost">
                See all
              </Button>
            }
          />
        </div>
      </Direction>
    ),
  },
  view: {
    code: `import { View } from '@finapp/ui/web';

<View as="section" accessibilityRole="region" accessibilityLabel="Balances">…</View>`,
    Preview: () => (
      <View
        as="section"
        accessibilityRole="region"
        accessibilityLabel="Balances"
        className="sc-panel"
      >
        <Text>A section with native-style accessibility props.</Text>
      </View>
    ),
  },
  'theme-provider': {
    code: `import { ThemeProvider, useTheme } from '@finapp/ui/web';
import '@finapp/ui/web/styles.css';

export function Providers({ children }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

function AppearanceToggle() {
  const { appearance, setAppearance, setAccent, tokens } = useTheme();
  return <button onClick={() => setAppearance('light')}>Light</button>;
}`,
    Preview: () => <ThemePeek />,
    Playground: ({ state }) => {
      const mode = pick<'light' | 'dark' | ''>(state, 'forcedMode', '');
      return mode ? (
        <ThemedFrame mode={mode}>
          <div className="sc-panel" style={{ background: 'var(--finapp-background)' }}>
            <ThemePeek />
          </div>
        </ThemedFrame>
      ) : (
        <ThemePeek />
      );
    },
  },
  // ---------- Messaging ----------
  message: {
    code: `import { Message } from '@finapp/ui/web';

<Message author="Priya" text="Paid you back for dinner" timestamp={sentAt} status="read" />
<Message type="system" text="Sam joined Goa trip" />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Message author="Priya" text="Paid you back for dinner" status="read" timestamp="10:24" />
        <Message type="system" text="Sam joined Goa trip" />
        <Message type="success" text="Goa trip is settled up" />
        <Message type="warning" text="2 expenses need a payer" />
        <Message type="error" text="Couldn't send: tap to retry" status="failed" />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Message
          text={str(state, 'text')}
          author={str(state, 'author') || undefined}
          status={pick<MessageStatus>(state, 'status', 'sent')}
          type={pick<MessageType>(state, 'type', 'chat')}
          timestamp="10:24"
        />
      </div>
    ),
  },
  bubble: {
    code: `import { Bubble } from '@finapp/ui/web';

<Bubble author="Sam" timestamp="10:21">Splitting the cab?</Bubble>
<Bubble alignment="sent" timestamp="10:22">Yes, add it to Goa trip</Bubble>`,
    Preview: () => (
      <div className="sc-demo-col">
        <Bubble author="Sam" timestamp="10:21">
          Splitting the cab?
        </Bubble>
        <Bubble alignment="sent" timestamp="10:22">
          Yes, add it to Goa trip
        </Bubble>
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Bubble
          alignment={pick(state, 'alignment', 'received')}
          author={str(state, 'author') || undefined}
          timestamp="10:21"
        >
          {str(state, 'children', 'Hi')}
        </Bubble>
      </div>
    ),
  },
  'message-scroller': {
    code: `import { Bubble, MessageScroller } from '@finapp/ui/web';

<MessageScroller label="Goa trip chat" style={{ height: 240 }}>
  {messages.map((m) => <Bubble key={m.id} alignment={m.mine ? 'sent' : 'received'}>{m.text}</Bubble>)}
</MessageScroller>`,
    Preview: () => <ScrollerExample />,
    Playground: ({ state }) => (
      <ScrollerExample stickToBottom={bool(state, 'stickToBottom', true)} />
    ),
  },
  // ---------- Identity ----------
  'profile-preview': {
    code: `import { ProfilePreview } from '@finapp/ui/web';

<ProfilePreview displayName={name} username={username} avatarId={avatarId} />`,
    Preview: () => <ProfilePreview displayName="Asha Kumar" username="asha" avatarId="AV7" />,
    Playground: ({ state }) => (
      <ProfilePreview
        displayName={str(state, 'displayName')}
        username={str(state, 'username')}
        avatarId={str(state, 'avatarId') || undefined}
      />
    ),
  },
  'onboarding-avatar-picker': {
    code: `import { OnboardingAvatarPicker } from '@finapp/ui/web';

<OnboardingAvatarPicker
  label="Choose an avatar"
  choices={avatars}
  selectedId={avatarId}
  onSelect={setAvatarId}
/>`,
    Preview: () => {
      const [selected, setSelected] = React.useState('AV8');
      return (
        <div className="sc-stack" style={{ justifyItems: 'center' }}>
          <OnboardingAvatarPicker
            label="Choose an avatar"
            choices={AVATAR_CHOICES}
            selectedId={selected}
            onSelect={setSelected}
          />
          <span className="sc-subtle">Selected: {selected}</span>
        </div>
      );
    },
    Playground: ({ state }) => {
      const [selected, setSelected] = React.useState(str(state, 'selectedId', 'AV8') || 'AV8');
      return (
        <OnboardingAvatarPicker
          label={str(state, 'label', 'Choose an avatar')}
          choices={AVATAR_CHOICES.slice(0, 6)}
          selectedId={selected}
          onSelect={setSelected}
        />
      );
    },
  },
};

function SidebarExample({
  label,
  defaultCollapsed,
}: {
  label?: string;
  defaultCollapsed?: boolean;
}) {
  const [active, setActive] = React.useState('home');
  const items = [
    ['home', 'Home', Home],
    ['accounts', 'Accounts', Landmark],
    ['groups', 'Groups', Users],
    ['goals', 'Goals', Target],
    ['analytics', 'Analytics', BarChart3],
    ['bills', 'Bills', ReceiptText],
  ] as const;
  return (
    <div style={{ height: 380, display: 'flex' }}>
      <Sidebar label={label} defaultCollapsed={defaultCollapsed} key={String(defaultCollapsed)}>
        <SidebarHeader>
          <Typography variant="heading">finapp</Typography>
        </SidebarHeader>
        <SidebarContent>
          {items.map(([value, text, Icon]) => (
            <SidebarItem
              key={value}
              icon={<Icon size={18} />}
              active={active === value}
              onClick={() => setActive(value)}
            >
              {text}
            </SidebarItem>
          ))}
        </SidebarContent>
        <SidebarFooter>
          <SidebarItem icon={<Settings size={18} />}>Settings</SidebarItem>
        </SidebarFooter>
      </Sidebar>
    </div>
  );
}

function ScrollerExample({ stickToBottom = true }: { stickToBottom?: boolean }) {
  const [messages, setMessages] = React.useState([
    { id: 1, mine: false, text: 'Who paid for the ferry?' },
    { id: 2, mine: true, text: 'Me, ₹1,600 for four' },
    { id: 3, mine: false, text: 'Adding it now' },
  ]);
  return (
    <div className="sc-demo-col">
      <MessageScroller label="Goa trip chat" style={{ height: 200 }} stickToBottom={stickToBottom}>
        {messages.map((message) => (
          <Bubble key={message.id} alignment={message.mine ? 'sent' : 'received'}>
            {message.text}
          </Bubble>
        ))}
      </MessageScroller>
      <Button
        variant="outline"
        onPress={() =>
          setMessages((current) => [
            ...current,
            {
              id: current.length + 1,
              mine: current.length % 2 === 0,
              text: `Message ${current.length + 1}`,
            },
          ])
        }
      >
        Add a message
      </Button>
    </div>
  );
}

function ThemePeek() {
  const { appearance, accent, isDark, tokens } = useTheme();
  return (
    <div className="sc-demo-col">
      <Text>
        appearance: <code className="sc-inline-code">{appearance}</code> · accent:{' '}
        <code className="sc-inline-code">{accent}</code> · {isDark ? 'dark' : 'light'}
      </Text>
      <div className="sc-row">
        {(['primary', 'income', 'expense', 'split', 'settlement', 'warning'] as const).map(
          (name) => (
            <span
              key={name}
              title={`${name}: ${tokens[name]}`}
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: `var(--finapp-${name})`,
              }}
            />
          ),
        )}
      </div>
    </div>
  );
}
