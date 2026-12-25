'use client';

import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  ChevronRight,
  Home,
  Landmark,
  PiggyBank,
  ReceiptText,
  Target,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AccessibleTable,
  AspectRatio,
  Avatar,
  AvatarStack,
  Badge,
  Card,
  Carousel,
  Chart,
  CopyButton,
  DataTable,
  Heading,
  HeroCard,
  IconTile,
  InteractiveTableRow,
  InteractiveTableRowAction,
  Item,
  Kbd,
  LiveRegion,
  Marker,
  ReorderableList,
  Separator,
  Sparkline,
  StatTile,
  StatusPill,
  Table,
  TableHead,
  TableHeaderCell,
  Text,
  Typography,
  type ButtonSize,
  type ButtonVariant,
  type HeadingLevel,
  type HeadingVariant,
  type LiveRegionElement,
  type LiveRegionPoliteness,
  type MarkerVariant,
  type TypographyVariant,
  type VisualTone,
} from '@finapp/ui/web';
import { accounts, formatInr, people, spendByMonth, transactions } from './data';
import { bool, num, pick, str, type Demo } from './types';

type Row = {
  id: string;
  title: string;
  category: string;
  amount: number;
  type: string;
};
const rows: Row[] = transactions.map((t) => ({
  id: t.id,
  title: t.title,
  category: t.category,
  amount: t.amount,
  type: t.type,
}));

const signed = (row: Row) =>
  row.type === 'income' ? `+${formatInr(row.amount)}` : formatInr(row.amount);

export const displayDemos: Record<string, Demo> = {
  card: {
    code: `import { Card, Typography } from '@finapp/ui/web';

<Card><Typography variant="heading">Default</Typography></Card>
<Card variant="subtle">…</Card>
<Card variant="outline">…</Card>`,
    Preview: () => (
      <div className="sc-grid" style={{ width: '100%' }}>
        {(['default', 'subtle', 'outline'] as const).map((variant) => (
          <Card key={variant} variant={variant} style={{ padding: 18 }}>
            <Typography variant="label">{variant}</Typography>
            <Typography variant="heading">{formatInr(42180)}</Typography>
            <Typography variant="small">Spent this month</Typography>
          </Card>
        ))}
      </div>
    ),
    Playground: ({ state }) => (
      <Card variant={pick(state, 'variant', 'default')} style={{ padding: 20, minWidth: 240 }}>
        <Typography variant="heading">{str(state, 'children', 'Monthly summary')}</Typography>
        <Typography variant="small">Card content</Typography>
      </Card>
    ),
  },
  badge: {
    code: `import { Badge } from '@finapp/ui/web';

<Badge>Recurring</Badge>
<Badge variant="success">Settled</Badge>
<Badge variant="danger">Overdue</Badge>
<Badge variant="neutral">Draft</Badge>`,
    Preview: () => (
      <div className="sc-row">
        <Badge>Recurring</Badge>
        <Badge variant="success">Settled</Badge>
        <Badge variant="danger">Overdue</Badge>
        <Badge variant="neutral">Draft</Badge>
      </div>
    ),
    Playground: ({ state }) => (
      <Badge variant={pick(state, 'variant', 'default')}>
        {str(state, 'children', 'Recurring')}
      </Badge>
    ),
  },
  avatar: {
    code: `import { Avatar } from '@finapp/ui/web';

<Avatar initials="PN" avatarId="AV21" label="Priya Nair" size={56} />
<Avatar initials="SF" label="Sam Fernandes" />`,
    Preview: () => (
      <div className="sc-row">
        {people.map((person) => (
          <Avatar
            key={person.id}
            initials={person.name.slice(0, 2).toUpperCase()}
            label={person.name}
            avatarId={person.avatarId}
            size={52}
          />
        ))}
        <Avatar initials="KR" label="Initials fallback" size={52} />
      </div>
    ),
    Playground: ({ state }) => (
      <Avatar
        initials={str(state, 'initials', 'AK')}
        avatarId={str(state, 'avatarId') || undefined}
        size={num(state, 'size', 42)}
        label={str(state, 'label') || undefined}
      />
    ),
  },
  'data-table': {
    code: `import { DataTable } from '@finapp/ui/web';

<DataTable
  caption="Recent transactions"
  rows={transactions}
  rowKey="id"
  columns={[
    { key: 'title', header: 'Title', sortable: true },
    { key: 'category', header: 'Category', sortable: true },
    { key: 'amount', header: 'Amount', sortable: true, render: (row) => formatInr(row.amount) },
  ]}
/>`,
    stretch: true,
    Preview: () => (
      <DataTable<Row>
        caption="Recent transactions"
        rows={rows}
        rowKey="id"
        columns={[
          { key: 'title', header: 'Title', sortable: true },
          { key: 'category', header: 'Category', sortable: true },
          { key: 'amount', header: 'Amount', sortable: true, render: signed },
        ]}
      />
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-wide">
        <DataTable<Row>
          caption="Recent transactions"
          captionHidden={bool(state, 'captionHidden', false)}
          rows={rows.slice(0, 3)}
          rowKey="id"
          emptyMessage={str(state, 'emptyMessage') || undefined}
          columns={[
            { key: 'title', header: 'Title', sortable: true },
            { key: 'amount', header: 'Amount', sortable: true, render: signed },
          ]}
        />
      </div>
    ),
  },
  table: {
    code: `import { Table } from '@finapp/ui/web';

<Table
  caption="Account balances"
  rows={accounts}
  rowKey="id"
  columns={[
    { key: 'name', header: 'Account' },
    { key: 'kind', header: 'Type' },
    { key: 'balance', header: 'Balance', render: (row) => formatInr(row.balance) },
  ]}
  emptyState="No accounts"
/>`,
    stretch: true,
    Preview: () => (
      <Table
        caption="Account balances"
        rows={accounts.map((account) => ({ ...account }))}
        rowKey="id"
        columns={[
          { key: 'name', header: 'Account' },
          { key: 'kind', header: 'Type' },
          { key: 'balance', header: 'Balance', render: (row) => formatInr(row.balance) },
        ]}
        emptyState="No accounts"
      />
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-wide">
        <Table
          caption="Account balances"
          captionHidden={bool(state, 'captionHidden', false)}
          rows={accounts.map((account) => ({ ...account }))}
          rowKey="id"
          columns={[
            { key: 'name', header: 'Account' },
            { key: 'kind', header: 'Type' },
            { key: 'balance', header: 'Balance', render: (row) => formatInr(row.balance) },
          ]}
          emptyState="No accounts"
        />
      </div>
    ),
  },
  'accessible-table': {
    code: `import { AccessibleTable, TableHead, TableHeaderCell } from '@finapp/ui/web';

<AccessibleTable caption="Account balances">
  <TableHead>
    <tr>
      <TableHeaderCell>Account</TableHeaderCell>
      <TableHeaderCell>Balance</TableHeaderCell>
      <TableHeaderCell visuallyHidden>Actions</TableHeaderCell>
    </tr>
  </TableHead>
  <tbody>…</tbody>
</AccessibleTable>`,
    stretch: true,
    Preview: () => (
      <AccessibleTable
        caption="Account balances"
        style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}
      >
        <TableHead>
          <tr>
            <TableHeaderCell style={{ padding: '8px 10px' }}>Account</TableHeaderCell>
            <TableHeaderCell style={{ padding: '8px 10px' }}>Type</TableHeaderCell>
            <TableHeaderCell style={{ padding: '8px 10px' }}>Balance</TableHeaderCell>
          </tr>
        </TableHead>
        <tbody>
          {accounts.map((account) => (
            <tr key={account.id}>
              <td style={{ padding: '8px 10px' }}>{account.name}</td>
              <td style={{ padding: '8px 10px' }}>{account.kind}</td>
              <td style={{ padding: '8px 10px' }}>{formatInr(account.balance)}</td>
            </tr>
          ))}
        </tbody>
      </AccessibleTable>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-wide">
        <AccessibleTable
          caption="Account balances"
          captionHidden={bool(state, 'captionHidden', false)}
          style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}
        >
          <TableHead>
            <tr>
              <TableHeaderCell style={{ padding: '8px 10px' }}>Account</TableHeaderCell>
              <TableHeaderCell style={{ padding: '8px 10px' }}>Balance</TableHeaderCell>
            </tr>
          </TableHead>
          <tbody>
            {accounts.slice(0, 2).map((account) => (
              <tr key={account.id}>
                <td style={{ padding: '8px 10px' }}>{account.name}</td>
                <td style={{ padding: '8px 10px' }}>{formatInr(account.balance)}</td>
              </tr>
            ))}
          </tbody>
        </AccessibleTable>
      </div>
    ),
  },
  'interactive-table-row': {
    code: `import { InteractiveTableRow, InteractiveTableRowAction } from '@finapp/ui/web';

<table>
  <tbody>
    <InteractiveTableRow onActivate={() => open(row.id)}>
      <td>
        <InteractiveTableRowAction onClick={() => open(row.id)} aria-label={\`Open \${row.title}\`}>
          {row.title}
        </InteractiveTableRowAction>
      </td>
    </InteractiveTableRow>
  </tbody>
</table>`,
    stretch: true,
    Preview: () => {
      const [active, setActive] = React.useState<string>('1');
      return (
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr>
              <th scope="col" style={{ padding: '8px 10px' }}>
                Transaction
              </th>
              <th scope="col" style={{ padding: '8px 10px' }}>
                Category
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 3).map((row) => (
              <InteractiveTableRow
                key={row.id}
                selected={active === row.id}
                onActivate={() => setActive(row.id)}
              >
                <td style={{ padding: '8px 10px' }}>
                  <InteractiveTableRowAction
                    aria-pressed={active === row.id}
                    aria-label={`Select ${row.title}`}
                    onClick={() => setActive(row.id)}
                  >
                    {row.title}
                  </InteractiveTableRowAction>
                </td>
                <td style={{ padding: '8px 10px' }}>{row.category}</td>
              </InteractiveTableRow>
            ))}
          </tbody>
        </table>
      );
    },
  },
  'reorderable-list': {
    code: `import { ReorderableList } from '@finapp/ui/web';

<ReorderableList
  items={roles}
  getId={(role) => role.id}
  getLabel={(role) => role.name}
  canReorder={(role) => role.manageable}
  ariaLabel="Roles, highest first"
  onReorder={setRoles}
  renderItem={(role) => <button type="button">{role.name}</button>}
/>`,
    Preview: () => {
      const [items, setItems] = React.useState([
        { id: 'owner', name: 'Owner', manageable: false },
        { id: 'mod', name: 'Moderator', manageable: true },
        { id: 'support', name: 'Support', manageable: true },
      ]);
      return (
        <ReorderableList
          items={items}
          getId={(item) => item.id}
          getLabel={(item) => item.name}
          canReorder={(item) => item.manageable}
          ariaLabel="Roles, highest first"
          onReorder={setItems}
          renderItem={(item) => (
            <button type="button" className="finapp-row-action" style={{ flex: 1 }}>
              {item.name}
            </button>
          )}
        />
      );
    },
    Playground: ({ state }) => {
      const [items, setItems] = React.useState([
        { id: 'mod', name: 'Moderator', manageable: true },
        { id: 'support', name: 'Support', manageable: true },
        { id: 'triage', name: 'Triage', manageable: true },
      ]);
      return (
        <ReorderableList
          items={items}
          getId={(item) => item.id}
          getLabel={(item) => item.name}
          canReorder={(item) => item.manageable}
          ariaLabel={str(state, 'ariaLabel', 'Roles, highest first')}
          onReorder={setItems}
          renderItem={(item) => (
            <button type="button" className="finapp-row-action" style={{ flex: 1 }}>
              {item.name}
            </button>
          )}
        />
      );
    },
  },
  chart: {
    code: `import { Chart } from '@finapp/ui/web';

<Chart
  title="Spending by month"
  data={[{ label: 'Mar', value: 44100 }, { label: 'Apr', value: 39800 }, { label: 'May', value: 42180 }]}
  valueFormatter={formatInr}
/>`,
    Preview: () => (
      <div className="sc-demo-col">
        <Chart
          title="Spending by month"
          data={['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May'].map((label, i) => ({
            label,
            value: spendByMonth[i]!,
          }))}
          valueFormatter={formatInr}
        />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Chart
          title={str(state, 'title') || undefined}
          data={[
            { label: 'Rent', value: 32000 },
            { label: 'Food', value: 9800 },
          ]}
          valueFormatter={formatInr}
        />
      </div>
    ),
  },
  kbd: {
    code: `import { Kbd } from '@finapp/ui/web';

<Kbd>⌘</Kbd> <Kbd>K</Kbd>`,
    Preview: () => (
      <Text>
        Press <Kbd>⌘</Kbd> <Kbd>K</Kbd> to search, <Kbd>N</Kbd> for a new expense.
      </Text>
    ),
    Playground: ({ state }) => <Kbd>{str(state, 'children', '⌘K')}</Kbd>,
  },
  marker: {
    code: `import { Marker } from '@finapp/ui/web';

<Marker>Groceries</Marker>
<Marker variant="success">Paid</Marker>
<Marker variant="location">Goa</Marker>`,
    Preview: () => (
      <div className="sc-row">
        {(['default', 'success', 'warning', 'destructive', 'accent', 'location'] as const).map(
          (variant) => (
            <Marker key={variant} variant={variant}>
              {variant}
            </Marker>
          ),
        )}
      </div>
    ),
    Playground: ({ state }) => (
      <Marker variant={pick<MarkerVariant>(state, 'variant', 'default')}>
        {str(state, 'children', 'Groceries')}
      </Marker>
    ),
  },
  item: {
    code: `import { Item } from '@finapp/ui/web';

<Item
  leading={<Landmark size={20} />}
  title="HDFC Savings"
  description="Updated today"
  trailing="₹5,12,000"
  onPress={() => router.push('/accounts/hdfc')}
/>`,
    Preview: () => (
      <div className="sc-demo-col">
        {accounts.map((account) => (
          <Item
            key={account.id}
            leading={
              <IconTile size={36} tone={account.balance < 0 ? 'expense' : 'accent'}>
                {account.kind === 'Card' ? <Wallet size={18} /> : <Landmark size={18} />}
              </IconTile>
            }
            title={account.name}
            description={account.kind}
            trailing={formatInr(account.balance)}
            onPress={() => {}}
          />
        ))}
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Item
          leading={<Landmark size={20} />}
          title={str(state, 'title', 'HDFC Savings')}
          description={str(state, 'description') || undefined}
          trailing={<ChevronRight size={18} />}
          disabled={bool(state, 'disabled')}
          onPress={() => {}}
        />
      </div>
    ),
  },
  typography: {
    code: `import { Typography } from '@finapp/ui/web';

<Typography variant="hero">₹8.4L</Typography>
<Typography variant="title">Money, in sync</Typography>
<Typography variant="body">Body copy in Manrope.</Typography>`,
    stretch: true,
    Preview: () => (
      <div className="sc-stack">
        {(
          [
            'hero',
            'display',
            'title',
            'heading',
            'metric',
            'bodyLarge',
            'body',
            'small',
            'caption',
            'label',
          ] as const
        ).map((variant) => (
          <div key={variant} className="sc-row" style={{ alignItems: 'baseline', gap: 16 }}>
            <code className="sc-inline-code" style={{ minWidth: 90 }}>
              {variant}
            </code>
            <Typography variant={variant}>Money, in sync</Typography>
          </div>
        ))}
      </div>
    ),
    Playground: ({ state }) => (
      <Typography variant={pick<TypographyVariant>(state, 'variant', 'body')}>
        {str(state, 'children', 'Money, in sync')}
      </Typography>
    ),
  },
  heading: {
    code: `import { Heading } from '@finapp/ui/web';

<Heading level={1} variant="title">Categories</Heading>
<Heading level={2} variant="heading">Your categories</Heading>`,
    stretch: true,
    Preview: () => (
      <div className="sc-stack">
        <Heading level={2} variant="title">
          Categories
        </Heading>
        <Heading level={3} variant="heading">
          Your categories
        </Heading>
      </div>
    ),
    Playground: ({ state }) => (
      <Heading
        level={Number(state.level ?? 2) as HeadingLevel}
        variant={pick<HeadingVariant>(state, 'variant', 'heading')}
      >
        {str(state, 'children', 'Your categories')}
      </Heading>
    ),
  },
  separator: {
    code: `import { Separator } from '@finapp/ui/web';

<Separator />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Text>Income</Text>
        <Separator />
        <Text>Expenses</Text>
      </div>
    ),
  },
  'aspect-ratio': {
    code: `import { AspectRatio } from '@finapp/ui/web';

<AspectRatio ratio={16 / 10}>
  <img src={receipt} alt="Receipt" />
</AspectRatio>`,
    Preview: () => (
      <div style={{ width: 'min(100%, 360px)' }}>
        <AspectRatio ratio={16 / 10}>
          <div
            style={{
              height: '100%',
              display: 'grid',
              placeItems: 'center',
              borderRadius: 16,
              background: 'var(--finapp-primary-soft)',
              color: 'var(--finapp-primary)',
            }}
          >
            16 : 10
          </div>
        </AspectRatio>
      </div>
    ),
    Playground: ({ state }) => (
      <div style={{ width: 'min(100%, 320px)' }}>
        <AspectRatio ratio={num(state, 'ratio', 1)}>
          <div
            style={{
              height: '100%',
              display: 'grid',
              placeItems: 'center',
              borderRadius: 16,
              background: 'var(--finapp-surface-raised)',
            }}
          >
            {num(state, 'ratio', 1).toFixed(1)}
          </div>
        </AspectRatio>
      </div>
    ),
  },
  carousel: {
    code: `import { Carousel } from '@finapp/ui/web';

<Carousel label="Accounts" loop>
  {accounts.map((account) => <AccountCard key={account.id} {...account} />)}
</Carousel>`,
    Preview: () => (
      <div style={{ width: 'min(100%, 380px)' }}>
        <Carousel label="Accounts" loop>
          {accounts.map((account) => (
            <HeroCard key={account.id} tone={account.balance < 0 ? 'expense' : 'accent'}>
              <Typography variant="label">{account.kind}</Typography>
              <Typography variant="title">{formatInr(account.balance)}</Typography>
              <Typography variant="small">{account.name}</Typography>
            </HeroCard>
          ))}
        </Carousel>
      </div>
    ),
    Playground: ({ state }) => (
      <div style={{ width: 'min(100%, 360px)' }}>
        <Carousel loop={bool(state, 'loop')} label={str(state, 'label') || undefined}>
          {['One', 'Two', 'Three'].map((label) => (
            <Card key={label} style={{ padding: 28, textAlign: 'center' }}>
              <Typography variant="title">{label}</Typography>
            </Card>
          ))}
        </Carousel>
      </div>
    ),
  },
  'stat-tile': {
    code: `import { StatTile } from '@finapp/ui/web';

<StatTile
  label="Spent this month"
  value="₹42,180"
  tone="expense"
  icon={<ArrowDownRight size={20} />}
  trend={{ label: '6% more than April', direction: 'up', good: false }}
  series={[38200, 41900, 36400, 44100, 39800, 42180]}
/>`,
    Preview: () => (
      <div className="sc-grid" style={{ width: '100%' }}>
        <StatTile
          label="Spent this month"
          value={formatInr(42180)}
          tone="expense"
          icon={<ArrowDownRight size={20} />}
          trend={{ label: '6% more than April', direction: 'up', good: false }}
          series={spendByMonth}
        />
        <StatTile
          label="Income"
          value={formatInr(132000)}
          tone="income"
          icon={<ArrowUpRight size={20} />}
          trend={{ label: '10% raise', direction: 'up', good: true }}
        />
        <StatTile
          label="Saved"
          value={formatInr(38500)}
          tone="accent"
          icon={<PiggyBank size={20} />}
          trend={{ label: 'Flat', direction: 'flat' }}
        />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <StatTile
          label={str(state, 'label', 'Spent')}
          value={str(state, 'value', '₹42,180')}
          tone={pick<VisualTone>(state, 'tone', 'accent')}
          icon={<Wallet size={20} />}
          series={spendByMonth}
          trend={{ label: '6% vs last month', direction: 'up' }}
        />
      </div>
    ),
  },
  'hero-card': {
    code: `import { HeroCard, Typography } from '@finapp/ui/web';

<HeroCard tone="accent">
  <Typography variant="label">Net worth</Typography>
  <Typography variant="display">₹8.4L</Typography>
</HeroCard>`,
    Preview: () => (
      <div className="sc-grid" style={{ width: '100%' }}>
        {(['accent', 'income', 'split'] as const).map((tone) => (
          <HeroCard key={tone} tone={tone}>
            <Typography variant="label">{tone}</Typography>
            <Typography variant="title">{formatInr(840000)}</Typography>
          </HeroCard>
        ))}
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <HeroCard tone={pick<VisualTone>(state, 'tone', 'accent')}>
          <Typography variant="title">{str(state, 'children', 'Net worth ₹8.4L')}</Typography>
        </HeroCard>
      </div>
    ),
  },
  'icon-tile': {
    code: `import { IconTile } from '@finapp/ui/web';

<IconTile tone="income"><ArrowUpRight size={20} /></IconTile>
<IconTile tone="split" solid><Users size={20} /></IconTile>`,
    Preview: () => (
      <div className="sc-row">
        {(
          [
            ['accent', Home],
            ['income', ArrowUpRight],
            ['expense', ArrowDownRight],
            ['split', Users],
            ['settlement', ReceiptText],
            ['warning', Bell],
            ['destructive', Target],
            ['neutral', Wallet],
          ] as const
        ).map(([tone, Icon]) => (
          <IconTile key={tone} tone={tone}>
            <Icon size={20} />
          </IconTile>
        ))}
      </div>
    ),
    Playground: ({ state }) => (
      <IconTile
        tone={pick<VisualTone>(state, 'tone', 'accent')}
        size={num(state, 'size', 44)}
        solid={bool(state, 'solid')}
        color={str(state, 'color') || undefined}
      >
        <Wallet size={Math.round(num(state, 'size', 44) * 0.45)} />
      </IconTile>
    ),
  },
  'status-pill': {
    code: `import { StatusPill } from '@finapp/ui/web';

<StatusPill label="Settled" tone="income" />
<StatusPill label="You owe" tone="expense" />`,
    Preview: () => (
      <div className="sc-row">
        <StatusPill label="Settled" tone="income" />
        <StatusPill label="You owe" tone="expense" />
        <StatusPill label="Split" tone="split" />
        <StatusPill label="Due soon" tone="warning" />
        <StatusPill label="Draft" />
      </div>
    ),
    Playground: ({ state }) => (
      <StatusPill
        label={str(state, 'label', 'Settled')}
        tone={pick<VisualTone>(state, 'tone', 'neutral')}
      />
    ),
  },
  sparkline: {
    code: `import { Sparkline } from '@finapp/ui/web';

<Sparkline values={[38200, 41900, 36400, 44100, 39800, 42180]} tone="expense" />`,
    Preview: () => (
      <div className="sc-row">
        <Sparkline values={spendByMonth} tone="expense" />
        <Sparkline values={[3, 5, 4, 7, 6, 9]} tone="income" />
        <Sparkline values={[9, 7, 8, 5, 6, 4]} tone="accent" />
      </div>
    ),
    Playground: ({ state }) => (
      <Sparkline
        values={spendByMonth}
        width={num(state, 'width', 88)}
        height={num(state, 'height', 30)}
        tone={pick<VisualTone>(state, 'tone', 'accent')}
      />
    ),
  },
  'avatar-stack': {
    code: `import { AvatarStack } from '@finapp/ui/web';

<AvatarStack people={members} max={3} />`,
    Preview: () => <AvatarStack people={people} max={4} size={36} />,
    Playground: ({ state }) => (
      <AvatarStack people={people} max={num(state, 'max', 4)} size={num(state, 'size', 30)} />
    ),
  },
  'copy-button': {
    code: `import { CopyButton } from '@finapp/ui/web';

<CopyButton value="https://fin.neeraj.fyi/share/demo" label="Copy link" />`,
    Preview: () => (
      <div className="sc-row">
        <CopyButton value="https://fin.neeraj.fyi/share/demo" label="Copy link" />
        <CopyButton value="finapp_pk_demo_1234" label="Copy key" variant="secondary" />
      </div>
    ),
    Playground: ({ state }) => (
      <CopyButton
        value={str(state, 'value', 'https://fin.neeraj.fyi/share/demo')}
        label={str(state, 'label', 'Copy')}
        copiedLabel={str(state, 'copiedLabel', 'Copied')}
        variant={pick<ButtonVariant>(state, 'variant', 'outline')}
        size={pick<ButtonSize>(state, 'size', 'sm')}
        disabled={bool(state, 'disabled', false)}
      />
    ),
  },
  'live-region': {
    code: `import { LiveRegion } from '@finapp/ui/web';

<LiveRegion politeness="polite">3 results found.</LiveRegion>
<LiveRegion politeness="assertive">Could not save changes.</LiveRegion>`,
    Preview: () => (
      <div className="sc-stack">
        <LiveRegion politeness="polite">3 matching transactions found.</LiveRegion>
        <LiveRegion politeness="assertive">Sync failed. Try again.</LiveRegion>
      </div>
    ),
    Playground: ({ state }) => (
      <LiveRegion
        politeness={pick<LiveRegionPoliteness>(state, 'politeness', 'polite')}
        atomic={bool(state, 'atomic', true)}
        visuallyHidden={bool(state, 'visuallyHidden', false)}
        debounceMs={num(state, 'debounceMs', 0)}
        as={pick<LiveRegionElement>(state, 'as', 'div')}
      >
        {str(state, 'message', '3 matching transactions found.')}
      </LiveRegion>
    ),
  },
};
