'use client';

import React from 'react';
import { Plus, Repeat, Search, Trash2 } from 'lucide-react';
import {
  Button,
  ButtonGroup,
  Calendar,
  Checkbox,
  Combobox,
  CustomSelect,
  Field,
  FilterOptionPopover,
  FormMessage,
  IconButton,
  Input,
  InputGroup,
  InputOTP,
  Label,
  NativeSelect,
  PasswordField,
  SearchField,
  QuestionnaireNew,
  RadioGroup,
  Select,
  Slider,
  Switch,
  Textarea,
  Toggle,
  ToggleGroup,
  type ButtonSize,
  type ButtonVariant,
  type QuestionnaireAnswers,
} from '@finapp/ui/web';
import { accounts, categories } from './data';
import { bool, num, pick, str, type Demo } from './types';

const accountOptions = accounts.map((account) => ({ value: account.id, label: account.name }));
const categoryOptions = categories.map((category) => ({
  value: category.id,
  label: `${category.icon} ${category.name}`,
}));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const formDemos: Record<string, Demo> = {
  button: {
    code: `import { Button } from '@finapp/ui/web';

<Button>Add expense</Button>
<Button variant="secondary">Export</Button>
<Button variant="outline">Filter</Button>
<Button variant="ghost">Cancel</Button>
<Button variant="destructive">Delete</Button>
// An async handler shows the busy state until the promise settles.
<Button onPress={() => saveTransaction()}>Save</Button>`,
    Preview: () => (
      <div className="sc-stack" style={{ justifyItems: 'center' }}>
        <div className="sc-row">
          {(['primary', 'secondary', 'outline', 'ghost', 'destructive'] as const).map((variant) => (
            <Button key={variant} variant={variant}>
              {variant[0]!.toUpperCase() + variant.slice(1)}
            </Button>
          ))}
        </div>
        <div className="sc-row">
          <Button size="sm">Small</Button>
          <Button>Default</Button>
          <Button size="lg">Large</Button>
          <Button onPress={() => wait(1500)}>Save (async)</Button>
          <Button disabled>Disabled</Button>
        </div>
      </div>
    ),
    Playground: ({ state }) => (
      <Button
        variant={pick<ButtonVariant>(state, 'variant', 'primary')}
        size={pick<ButtonSize>(state, 'size', 'default')}
        disabled={bool(state, 'disabled')}
        onPress={() => wait(1200)}
      >
        {str(state, 'children', 'Add expense')}
      </Button>
    ),
  },
  'icon-button': {
    code: `import { IconButton } from '@finapp/ui/web';
import { Plus, Search, Trash2 } from 'lucide-react';

<IconButton label="Add"><Plus size={18} /></IconButton>
<IconButton label="Search" variant="ghost"><Search size={18} /></IconButton>
<IconButton label="Delete" variant="destructive"><Trash2 size={18} /></IconButton>`,
    Preview: () => (
      <div className="sc-row">
        <IconButton label="Add">
          <Plus size={18} />
        </IconButton>
        <IconButton label="Search" variant="ghost">
          <Search size={18} />
        </IconButton>
        <IconButton label="Repeat" variant="secondary">
          <Repeat size={18} />
        </IconButton>
        <IconButton label="Delete" variant="destructive">
          <Trash2 size={18} />
        </IconButton>
      </div>
    ),
    Playground: ({ state }) => (
      <IconButton
        label={str(state, 'label', 'Add')}
        variant={pick<ButtonVariant>(state, 'variant', 'outline')}
      >
        <Plus size={18} />
      </IconButton>
    ),
  },
  'button-group': {
    code: `import { Button, ButtonGroup } from '@finapp/ui/web';

<ButtonGroup label="Period">
  <Button variant="outline">Week</Button>
  <Button>Month</Button>
  <Button variant="outline">Year</Button>
</ButtonGroup>`,
    Preview: () => {
      const [period, setPeriod] = React.useState('month');
      return (
        <ButtonGroup label="Period">
          {['week', 'month', 'year'].map((value) => (
            <Button
              key={value}
              variant={period === value ? 'primary' : 'outline'}
              onPress={() => setPeriod(value)}
            >
              {value[0]!.toUpperCase() + value.slice(1)}
            </Button>
          ))}
        </ButtonGroup>
      );
    },
    Playground: ({ state }) => (
      <ButtonGroup
        label={str(state, 'label', 'Period')}
        orientation={pick(state, 'orientation', 'horizontal')}
      >
        <Button variant="outline">Week</Button>
        <Button>Month</Button>
        <Button variant="outline">Year</Button>
      </ButtonGroup>
    ),
  },
  toggle: {
    code: `import { Toggle } from '@finapp/ui/web';

const [hidden, setHidden] = React.useState(false);
<Toggle pressed={hidden} onPressedChange={setHidden}>Hide balances</Toggle>`,
    Preview: () => {
      const [pressed, setPressed] = React.useState(false);
      return (
        <Toggle pressed={pressed} onPressedChange={setPressed}>
          Hide balances
        </Toggle>
      );
    },
    Playground: ({ state }) => {
      const [pressed, setPressed] = React.useState(bool(state, 'pressed'));
      React.useEffect(() => setPressed(bool(state, 'pressed')), [state]);
      return (
        <Toggle pressed={pressed} onPressedChange={setPressed} disabled={bool(state, 'disabled')}>
          {str(state, 'children', 'Hide balances')}
        </Toggle>
      );
    },
  },
  'toggle-group': {
    code: `import { ToggleGroup } from '@finapp/ui/web';

<ToggleGroup
  type="single"
  label="Transaction type"
  defaultValue="expense"
  options={[
    { value: 'expense', label: 'Expense' },
    { value: 'income', label: 'Income' },
    { value: 'transfer', label: 'Transfer' },
  ]}
/>`,
    Preview: () => (
      <div className="sc-stack">
        <ToggleGroup
          type="single"
          label="Transaction type"
          defaultValue="expense"
          options={[
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
            { value: 'transfer', label: 'Transfer' },
          ]}
        />
        <ToggleGroup
          type="multiple"
          label="Accounts"
          defaultValue={['hdfc']}
          options={accountOptions}
        />
      </div>
    ),
    Playground: ({ state }) =>
      pick(state, 'type', 'single') === 'single' ? (
        <ToggleGroup
          key="single"
          type="single"
          label={str(state, 'label', 'Type')}
          defaultValue="expense"
          options={[
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
            { value: 'transfer', label: 'Transfer' },
          ]}
        />
      ) : (
        <ToggleGroup
          key="multiple"
          type="multiple"
          label={str(state, 'label', 'Accounts')}
          defaultValue={['hdfc']}
          options={accountOptions}
        />
      ),
  },
  input: {
    code: `import { Input, Label } from '@finapp/ui/web';

<Label htmlFor="merchant">Merchant</Label>
<Input id="merchant" placeholder="Coffee with Sam" onChangeText={setMerchant} />
<Input aria-label="Amount" error placeholder="Amount is required" />`,
    Preview: () => {
      const [value, setValue] = React.useState('');
      return (
        <div className="sc-demo-col">
          <Label htmlFor="demo-merchant">Merchant</Label>
          <Input
            id="demo-merchant"
            placeholder="Coffee with Sam"
            value={value}
            onChangeText={setValue}
          />
          <Input aria-label="Amount" error placeholder="Amount is required" />
        </div>
      );
    },
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Input
          aria-label="Playground input"
          placeholder={str(state, 'placeholder')}
          type={str(state, 'type', 'text')}
          error={bool(state, 'error')}
        />
      </div>
    ),
  },
  label: {
    code: `import { Input, Label } from '@finapp/ui/web';

<Label htmlFor="note">Note</Label>
<Input id="note" />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Label htmlFor="demo-note">Note</Label>
        <Input id="demo-note" placeholder="Optional" />
      </div>
    ),
    Playground: ({ state }) => <Label>{str(state, 'children', 'Merchant')}</Label>,
  },
  field: {
    code: `import { Field, Input, Label } from '@finapp/ui/web';

<Field helperText="We will email a six-digit code." error="Enter a valid email address.">
  <Label>Email address</Label>
  <Input type="email" placeholder="you@example.com" />
</Field>`,
    Preview: () => (
      <div className="sc-demo-col">
        <Field helperText="We will email a six-digit code." error="Enter a valid email address.">
          <Label>Email address</Label>
          <Input type="email" placeholder="you@example.com" />
        </Field>
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Field
          helperText="Use at least eight characters."
          invalid={bool(state, 'invalid')}
          error={bool(state, 'invalid') ? 'Enter a valid value.' : ''}
        >
          <Label>Email address</Label>
          <Input type="email" placeholder="you@example.com" />
        </Field>
      </div>
    ),
  },
  'form-message': {
    code: `import { FormMessage } from '@finapp/ui/web';

<FormMessage variant="error">Enter a valid email address.</FormMessage>
<FormMessage variant="status">Code sent to you@example.com.</FormMessage>`,
    Preview: () => (
      <div className="sc-demo-col">
        <FormMessage variant="error">Enter a valid email address.</FormMessage>
        <FormMessage variant="status">Code sent to you@example.com.</FormMessage>
      </div>
    ),
    Playground: ({ state }) => (
      <FormMessage variant={pick<'error' | 'status'>(state, 'variant', 'error')}>
        {pick<'error' | 'status'>(state, 'variant', 'error') === 'error'
          ? 'Enter a valid email address.'
          : 'Code sent to you@example.com.'}
      </FormMessage>
    ),
  },
  'password-field': {
    code: `import { Label, PasswordField } from '@finapp/ui/web';

<Label htmlFor="password">Password</Label>
<PasswordField id="password" autoComplete="current-password" onChangeText={setPassword} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Label htmlFor="demo-password">Password</Label>
        <PasswordField id="demo-password" defaultValue="hunter2-but-longer" />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <PasswordField aria-label="Password" error={bool(state, 'error')} />
      </div>
    ),
  },
  'search-field': {
    code: `import { SearchField } from '@finapp/ui/web';

<SearchField
  accessibilityLabel="Search transactions"
  placeholder="Search transactions"
  value={query}
  onChangeText={setQuery}
/>`,
    Preview: () => (
      <div className="sc-demo-col">
        <SearchField
          accessibilityLabel="Search transactions"
          placeholder="Search transactions"
          defaultValue="Coffee"
        />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <SearchField
          accessibilityLabel="Search transactions"
          placeholder="Search transactions"
          defaultValue="Coffee"
          clearable={bool(state, 'clearable', true)}
          error={bool(state, 'error')}
        />
      </div>
    ),
  },
  textarea: {
    code: `import { Textarea } from '@finapp/ui/web';

<Textarea aria-label="Note" rows={3} placeholder="What was this for?" onChangeText={setNote} />`,
    Preview: () => (
      <div className="sc-demo-col">
        <Textarea aria-label="Note" rows={3} placeholder="What was this for?" />
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <Textarea
          aria-label="Note"
          rows={num(state, 'rows', 3)}
          error={bool(state, 'error')}
          placeholder="What was this for?"
        />
      </div>
    ),
  },
  'input-otp': {
    code: `import { InputOTP } from '@finapp/ui/web';

const [code, setCode] = React.useState('');
<InputOTP value={code} onChangeText={setCode} length={6} label="Verification code" />`,
    Preview: () => {
      const [code, setCode] = React.useState('42');
      return <InputOTP value={code} onChangeText={setCode} label="Verification code" />;
    },
    Playground: ({ state }) => {
      const [code, setCode] = React.useState('');
      return (
        <InputOTP
          value={code}
          onChangeText={setCode}
          length={num(state, 'length', 6)}
          label={str(state, 'label', 'Verification code')}
        />
      );
    },
  },
  'input-group': {
    code: `import { InputGroup } from '@finapp/ui/web';

<InputGroup accessibilityLabel="Amount" leading="₹" trailing="INR">
  <input inputMode="decimal" placeholder="0.00" aria-label="Amount" />
</InputGroup>`,
    Preview: () => (
      <div className="sc-demo-col">
        <InputGroup accessibilityLabel="Amount" leading="₹" trailing="INR">
          <input inputMode="decimal" placeholder="0.00" aria-label="Amount" />
        </InputGroup>
        <InputGroup accessibilityLabel="Search" leading={<Search size={16} />}>
          <input placeholder="Search transactions" aria-label="Search transactions" />
        </InputGroup>
      </div>
    ),
    Playground: ({ state }) => (
      <div className="sc-demo-col">
        <InputGroup
          accessibilityLabel={str(state, 'accessibilityLabel', 'Amount')}
          leading="₹"
          trailing="INR"
          disabled={bool(state, 'disabled')}
        >
          <input inputMode="decimal" placeholder="0.00" aria-label="Amount" />
        </InputGroup>
      </div>
    ),
  },
  checkbox: {
    code: `import { Checkbox } from '@finapp/ui/web';

<Checkbox label="Include in total" checked={included} onChange={setIncluded} />`,
    Preview: () => {
      const [checked, setChecked] = React.useState(true);
      return (
        <div className="sc-stack">
          <Checkbox label="Include in total" checked={checked} onChange={setChecked} />
          <Checkbox label="Archived (disabled)" checked={false} onChange={() => {}} disabled />
        </div>
      );
    },
    Playground: ({ state }) => {
      const [checked, setChecked] = React.useState(bool(state, 'checked'));
      React.useEffect(() => setChecked(bool(state, 'checked')), [state]);
      return (
        <Checkbox
          label={str(state, 'label', 'Include in total')}
          checked={checked}
          onChange={setChecked}
          disabled={bool(state, 'disabled')}
        />
      );
    },
  },
  'radio-group': {
    code: `import { RadioGroup } from '@finapp/ui/web';

<RadioGroup
  label="Repeat"
  value={frequency}
  onChange={setFrequency}
  options={[
    { label: 'Weekly', value: 'weekly' },
    { label: 'Monthly', value: 'monthly' },
    { label: 'Yearly', value: 'yearly' },
  ]}
/>`,
    Preview: () => {
      const [value, setValue] = React.useState('monthly');
      return (
        <RadioGroup
          label="Repeat"
          value={value}
          onChange={setValue}
          options={[
            { label: 'Weekly', value: 'weekly' },
            { label: 'Monthly', value: 'monthly' },
            { label: 'Yearly', value: 'yearly' },
          ]}
        />
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState(str(state, 'value', 'monthly'));
      return (
        <RadioGroup
          label={str(state, 'label', 'Repeat')}
          value={value}
          onChange={setValue}
          disabled={bool(state, 'disabled')}
          options={[
            { label: 'Weekly', value: 'weekly' },
            { label: 'Monthly', value: 'monthly' },
          ]}
        />
      );
    },
  },
  switch: {
    code: `import { Switch } from '@finapp/ui/web';

<Switch label="Round-up savings" value={enabled} onValueChange={setEnabled} />`,
    Preview: () => {
      const [value, setValue] = React.useState(true);
      return (
        <div className="sc-demo-col">
          <Switch label="Round-up savings" value={value} onValueChange={setValue} />
          <Switch
            label="Weekly digest (disabled)"
            value={false}
            onValueChange={() => {}}
            disabled
          />
        </div>
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState(bool(state, 'value'));
      React.useEffect(() => setValue(bool(state, 'value')), [state]);
      return (
        <div className="sc-demo-col">
          <Switch
            label={str(state, 'label', 'Round-up savings')}
            value={value}
            onValueChange={setValue}
            disabled={bool(state, 'disabled')}
          />
        </div>
      );
    },
  },
  select: {
    code: `import { Select } from '@finapp/ui/web';

<Select
  label="Account"
  placeholder="Choose an account"
  value={accountId}
  onChange={setAccountId}
  options={[
    { value: 'hdfc', label: 'HDFC Savings' },
    { value: 'icici', label: 'ICICI Credit' },
  ]}
/>`,
    Preview: () => {
      const [value, setValue] = React.useState('hdfc');
      return (
        <div className="sc-demo-col">
          <Select label="Account" value={value} onChange={setValue} options={accountOptions} />
        </div>
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState(str(state, 'value'));
      return (
        <div className="sc-demo-col">
          <Select
            label={str(state, 'label', 'Account')}
            placeholder={str(state, 'placeholder')}
            value={value}
            onChange={setValue}
            disabled={bool(state, 'disabled')}
            options={accountOptions}
          />
        </div>
      );
    },
  },
  'custom-select': {
    code: `import { CustomSelect } from '@finapp/ui/web';

<CustomSelect aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
  <option value="INR">Indian rupee</option>
  <option value="USD">US dollar</option>
  <option value="EUR">Euro</option>
</CustomSelect>`,
    Preview: () => {
      const [value, setValue] = React.useState('INR');
      return (
        <div className="sc-demo-col">
          <CustomSelect
            aria-label="Currency"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          >
            <option value="INR">Indian rupee</option>
            <option value="USD">US dollar</option>
            <option value="EUR">Euro</option>
          </CustomSelect>
        </div>
      );
    },
  },
  'native-select': {
    code: `import { NativeSelect } from '@finapp/ui/web';

<NativeSelect label="Category" value={category} onChange={setCategory} options={categories} />`,
    Preview: () => {
      const [value, setValue] = React.useState('food');
      return (
        <div className="sc-demo-col">
          <NativeSelect
            label="Category"
            value={value}
            onChange={setValue}
            options={categoryOptions}
          />
        </div>
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState(str(state, 'value', 'food') || 'food');
      return (
        <div className="sc-demo-col">
          <NativeSelect
            label={str(state, 'label', 'Category')}
            value={value}
            onChange={setValue}
            options={categoryOptions}
          />
        </div>
      );
    },
  },
  combobox: {
    code: `import { Combobox } from '@finapp/ui/web';

<Combobox
  label="Category"
  placeholder="Search categories"
  value={category}
  onChange={setCategory}
  options={categories}
  noResultsText="No matching category"
/>`,
    Preview: () => {
      const [value, setValue] = React.useState('');
      return (
        <div className="sc-demo-col">
          <Combobox
            label="Category"
            placeholder="Search categories"
            value={value}
            onChange={setValue}
            options={categoryOptions}
            noResultsText="No matching category"
          />
        </div>
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState('');
      return (
        <div className="sc-demo-col">
          <Combobox
            label={str(state, 'label', 'Category')}
            placeholder={str(state, 'placeholder')}
            noResultsText={str(state, 'noResultsText') || undefined}
            disabled={bool(state, 'disabled')}
            value={value}
            onChange={setValue}
            options={categoryOptions}
          />
        </div>
      );
    },
  },
  slider: {
    code: `import { Slider } from '@finapp/ui/web';

<Slider label="Monthly limit" value={limit} onValueChange={setLimit} min={0} max={100} step={5} />`,
    Preview: () => {
      const [value, setValue] = React.useState(40);
      return (
        <div className="sc-demo-col">
          <Slider label="Monthly limit" value={value} onValueChange={setValue} step={5} />
          <span className="sc-subtle">{value}% of income</span>
        </div>
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState(num(state, 'value', 40));
      React.useEffect(() => setValue(num(state, 'value', 40)), [state]);
      return (
        <div className="sc-demo-col">
          <Slider
            label={str(state, 'label', 'Value')}
            value={value}
            onValueChange={setValue}
            min={num(state, 'min', 0)}
            max={num(state, 'max', 100)}
            step={num(state, 'step', 1)}
          />
          <span className="sc-subtle">Value: {value}</span>
        </div>
      );
    },
  },
  calendar: {
    code: `import { Calendar } from '@finapp/ui/web';

<Calendar label="Date" value={date} onChange={setDate} max="2026-12-31" />`,
    Preview: () => {
      const [value, setValue] = React.useState('2026-05-15');
      return (
        <div className="sc-demo-col">
          <Calendar label="Date" value={value} onChange={setValue} max="2026-12-31" />
        </div>
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState('2026-05-15');
      return (
        <div className="sc-demo-col">
          <Calendar
            label={str(state, 'label', 'Calendar')}
            value={value}
            onChange={setValue}
            min={str(state, 'min') || undefined}
            max={str(state, 'max') || undefined}
          />
        </div>
      );
    },
  },
  'questionnaire-new': {
    code: `import { QuestionnaireNew } from '@finapp/ui/web';

<QuestionnaireNew
  fields={[
    { name: 'goal', label: 'What are you saving for?', type: 'text', required: true },
    { name: 'horizon', label: 'When?', type: 'choice', options: [
      { label: 'This year', value: 'year' }, { label: 'Later', value: 'later' } ] },
    { name: 'reminders', label: 'Monthly reminders', type: 'boolean' },
  ]}
  answers={answers}
  onAnswersChange={setAnswers}
  onSubmit={save}
  submitLabel="Create goal"
/>`,
    Preview: () => {
      const [answers, setAnswers] = React.useState<QuestionnaireAnswers>({});
      const [saved, setSaved] = React.useState(false);
      return (
        <div className="sc-demo-col">
          <QuestionnaireNew
            fields={[
              { name: 'goal', label: 'What are you saving for?', type: 'text', required: true },
              {
                name: 'horizon',
                label: 'When?',
                type: 'choice',
                options: [
                  { label: 'This year', value: 'year' },
                  { label: 'Later', value: 'later' },
                ],
              },
              { name: 'reminders', label: 'Monthly reminders', type: 'boolean' },
            ]}
            answers={answers}
            onAnswersChange={(next) => {
              setSaved(false);
              setAnswers(next);
            }}
            onSubmit={() => setSaved(true)}
            submitLabel="Create goal"
          />
          {saved ? <span className="sc-subtle">Submitted.</span> : null}
        </div>
      );
    },
    Playground: ({ state }) => {
      const [answers, setAnswers] = React.useState<QuestionnaireAnswers>({});
      return (
        <div className="sc-demo-col">
          <QuestionnaireNew
            fields={[{ name: 'name', label: 'Name', type: 'text', required: true }]}
            answers={answers}
            onAnswersChange={setAnswers}
            onSubmit={() => {}}
            submitLabel={str(state, 'submitLabel') || undefined}
          />
        </div>
      );
    },
  },
  'filter-option-popover': {
    code: `import { FilterOptionPopover } from '@finapp/ui/web';

<FilterOptionPopover
  label="Type"
  value={type}
  onChange={setType}
  options={[
    { label: 'All', value: 'all' },
    { label: 'Expense', value: 'expense' },
    { label: 'Income', value: 'income' },
  ]}
/>`,
    Preview: () => {
      const [value, setValue] = React.useState('all');
      return (
        <div style={{ minHeight: 200 }}>
          <FilterOptionPopover
            label="Type"
            value={value}
            onChange={setValue}
            options={[
              { label: 'All', value: 'all' },
              { label: 'Expense', value: 'expense' },
              { label: 'Income', value: 'income' },
              { label: 'Transfer', value: 'transfer' },
            ]}
          />
        </div>
      );
    },
    Playground: ({ state }) => {
      const [value, setValue] = React.useState('expense');
      return (
        <div style={{ minHeight: 200 }}>
          <FilterOptionPopover
            label={str(state, 'label', 'Type')}
            title={str(state, 'title') || undefined}
            displayValue={str(state, 'displayValue') || undefined}
            value={value}
            onChange={setValue}
            options={[
              { label: 'Expense', value: 'expense' },
              { label: 'Income', value: 'income' },
            ]}
          />
        </div>
      );
    },
  },
};
