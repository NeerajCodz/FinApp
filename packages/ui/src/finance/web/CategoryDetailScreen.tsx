'use client';

import React from 'react';
import { ArrowLeft, CalendarDays, Clock3, ReceiptText, TrendingUp } from 'lucide-react';
import { Button, Empty, Heading, Input, Label, Sheet, useTheme } from '@finapp/ui/web';
import { formatMinor } from '../money';
import { CategoryIcon } from './CategoryIcon';
import { CategoryEmojiPicker } from './CategoryEmojiPicker';
import { ColumnChart, Meter, RingProgress, compactMoney, fullMoney } from '../../charts/web';
import { toMajor } from '../../analytics/chart-utils';
import { TransactionRow } from './TransactionRow';
import { formatTransactionDate } from '../datetime';
import styles from './CategoryDetailScreen.module.css';
import { FinanceEmptyState } from './FinanceEmptyState';
import {
  useCategoryDetailViewModel,
  type CategoryDetailScreenProps,
} from '../useCategoryDetailViewModel';

export type {
  CategoryDetailProfile,
  CategoryDetailRecord,
  CategoryDetailScreenProps,
  CategoryDetailTransaction,
} from '../useCategoryDetailViewModel';

export function CategoryDetailScreen({
  category,
  profile,
  transactions,
  currency,
  loading = false,
  error,
  pending = false,
  formError,
  limitValue,
  alertValue = '',
  isDefaultExpense,
  isDefaultIncome,
  confirmingArchive,
  onBack,
  onAddTransaction,
  onOpenTransaction,
  onEditName,
  onIconChange,
  onLimitChange,
  onAlertChange,
  onSaveLimit,
  onClearLimit,
  onToggleDefault,
  onRequestArchive,
  onConfirmArchive,
  onCancelArchive,
}: CategoryDetailScreenProps) {
  const { tokens } = useTheme();
  const {
    period,
    setPeriod,
    chartType,
    setChartType,
    deleteWithTransactions,
    setDeleteWithTransactions,
    validTransactions,
    inPeriod,
    spent,
    received,
    monthlySpent,
    monthlyIncome,
    monthlyLimit,
    monthlySpendingTransactions: monthlyExpenseTransactions,
    averageExpense,
    biggestExpense,
    remaining,
    remainingNote,
    limitUsed,
    alertPercent,
    limitToneKey,
    buckets,
    topMerchants,
    periodLabel,
    dateUpdated,
  } = useCategoryDetailViewModel({ category, transactions, currency });
  const limitTone = tokens[limitToneKey];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <button
            type="button"
            className={styles.back}
            onClick={onBack}
            aria-label="Back to categories"
          >
            <ArrowLeft size={18} />
          </button>
          {category && <CategoryIcon label={category.name} icon={category.icon} />}
          <div className={styles.titleCopy}>
            <small>
              <button type="button" onClick={onBack}>
                Categories
              </button>
              <span>/</span>Category
            </small>
            <Heading level={1} variant="title">
              {category?.name ?? 'Category'}
            </Heading>
            <p>Track spending, limits, defaults, and recent activity.</p>
          </div>
        </div>
        {category && (
          <div className={styles.headerActions}>
            {!category.isSystem && category.archivedAt === undefined && (
              <Button variant="outline" onPress={onEditName}>
                Edit category
              </Button>
            )}
            {category.archivedAt === undefined && (
              <CategoryEmojiPicker value={category.icon} onChange={onIconChange} compact />
            )}
            <Button onPress={onAddTransaction}>
              <span aria-hidden="true">＋</span> Add transaction
            </Button>
          </div>
        )}
      </header>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {formError && (
        <p className={styles.error} role="alert">
          {formError}
        </p>
      )}
      {loading ? (
        <div className={styles.loading} role="status">
          Loading category activity…
        </div>
      ) : !category ? (
        <Empty
          title="Category unavailable."
          description="This category could not be found or is no longer available."
        />
      ) : (
        <>
          {category.archivedAt !== undefined && (
            <p className={styles.archived}>
              This category is archived and remains available for older transactions.
            </p>
          )}
          <section className={styles.metrics} aria-label="Category totals">
            <Metric
              label="Spent this month"
              value={formatMinor(monthlySpent, currency)}
              note="Current calendar month"
              tone="expense"
            />
            <Metric
              label="Received this month"
              value={formatMinor(monthlyIncome, currency)}
              note="Current calendar month"
              tone="income"
            />
            <Metric
              label="Monthly limit"
              value={
                monthlyLimit === undefined
                  ? 'Not set'
                  : formatMinor(monthlyLimit, category.limitCurrency ?? currency)
              }
              note={
                monthlyLimit === undefined
                  ? 'Add a limit below'
                  : `${limitUsed}% used · alert at ${alertPercent}%`
              }
              tone="warning"
            />
            <Metric
              label="Remaining"
              value={
                remaining === undefined
                  ? 'Not set'
                  : formatMinor(remaining, category.limitCurrency ?? currency)
              }
              note={remainingNote}
              tone={remaining !== undefined && remaining < 0n ? 'expense' : 'lime'}
            />
          </section>
          <section className={styles.contentGrid}>
            <article className={styles.panel}>
              <div className={styles.panelHead}>
                <div>
                  <Heading level={2} variant="heading">
                    Category analytics
                  </Heading>
                  <p>
                    {category.name} · {periodLabel.toLowerCase()}
                  </p>
                </div>
                <div className={styles.controls}>
                  <div className={styles.switch} role="group" aria-label="Chart period">
                    {(['week', 'month', 'year'] as const).map((item) => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={period === item}
                        onClick={() => setPeriod(item)}
                      >
                        {item[0]!.toUpperCase() + item.slice(1)}
                      </button>
                    ))}
                  </div>
                  <div className={styles.switch} role="group" aria-label="Transaction type">
                    {(['expense', 'income'] as const).map((item) => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={chartType === item}
                        onClick={() => setChartType(item)}
                      >
                        {item === 'expense' ? 'Expenses' : 'Income'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {inPeriod.length === 0 ? (
                <FinanceEmptyState
                  kind="analytics"
                  compact
                  title="No posted transactions in this range"
                  description="Category activity will appear when transactions are assigned here."
                />
              ) : (
                <ColumnChart
                  caption={`${chartType} activity over ${periodLabel.toLowerCase()} in ${currency}`}
                  height={220}
                  labels={buckets.map((bucket) => bucket.label)}
                  series={[
                    {
                      id: chartType,
                      label: chartType === 'income' ? 'Income' : 'Expenses',
                      values: buckets.map((bucket) => toMajor(bucket.value, currency)),
                      color: chartType === 'income' ? tokens.income : tokens.expense,
                    },
                  ]}
                  format={(value) => fullMoney(value, currency)}
                  axisFormat={(value) => compactMoney(value, currency)}
                />
              )}
              <div className={styles.chartFoot}>
                <span>{periodLabel}</span>
                <strong className={chartType === 'income' ? styles.incomeText : styles.expenseText}>
                  {formatMinor(chartType === 'income' ? received : spent, currency)}
                </strong>
              </div>
            </article>
            <article className={styles.panel}>
              <div className={styles.panelHead}>
                <div>
                  <Heading level={2} variant="heading">
                    Limit usage
                  </Heading>
                  <p>Current calendar month</p>
                </div>
                <Clock3 size={18} aria-hidden="true" />
              </div>
              {monthlyLimit === undefined ? (
                <div className={styles.noLimit}>
                  <div className={styles.ring}>
                    <span>—</span>
                  </div>
                  <strong>No monthly limit set</strong>
                  <small>Add a limit to track how much remains.</small>
                </div>
              ) : (
                <div className={styles.limitContent}>
                  <RingProgress
                    value={limitUsed / 100}
                    size={86}
                    stroke={9}
                    color={limitTone}
                    label={`${limitUsed}% of the monthly limit used`}
                  >
                    <span className={styles.ringText}>
                      <strong>{limitUsed}%</strong>
                      <small>used</small>
                    </span>
                  </RingProgress>
                  <div>
                    <strong>{formatMinor(monthlySpent, category.limitCurrency ?? currency)}</strong>
                    <small>
                      of {formatMinor(monthlyLimit, category.limitCurrency ?? currency)}
                    </small>
                  </div>
                  <Meter
                    value={Number(monthlySpent)}
                    max={Number(monthlyLimit)}
                    warnAt={alertPercent / 100}
                    label={`Alert at ${alertPercent}%`}
                    detail={
                      remaining !== undefined && remaining < 0n
                        ? `${formatMinor(-remaining, category.limitCurrency ?? currency)} over`
                        : `${formatMinor(remaining ?? 0n, category.limitCurrency ?? currency)} left`
                    }
                  />
                </div>
              )}
              <div className={styles.limitStats}>
                <div>
                  <ReceiptText size={16} aria-hidden="true" />
                  <span>Average transaction</span>
                  <strong>{formatMinor(averageExpense, currency)}</strong>
                </div>
                <div>
                  <CalendarDays size={16} aria-hidden="true" />
                  <span>Total transactions</span>
                  <strong>{monthlyExpenseTransactions.length}</strong>
                </div>
                <div>
                  <TrendingUp size={16} aria-hidden="true" />
                  <span>Biggest expense</span>
                  <strong>{formatMinor(biggestExpense, currency)}</strong>
                </div>
              </div>
              {category.archivedAt === undefined && (
                <form
                  className={styles.limitForm}
                  onSubmit={(event) => {
                    event.preventDefault();
                    onSaveLimit();
                  }}
                >
                  <Label htmlFor="category-limit">
                    {monthlyLimit === undefined ? 'Set monthly limit' : 'Change monthly limit'} ·{' '}
                    {currency}
                  </Label>
                  <div>
                    <Input
                      id="category-limit"
                      type="number"
                      min="0.01"
                      step={currency === 'JPY' || currency === 'KRW' ? '1' : '0.01'}
                      value={limitValue}
                      onChangeText={onLimitChange}
                      placeholder="Amount"
                    />
                    {onAlertChange && (
                      <Input
                        id="category-limit-alert"
                        type="number"
                        min="1"
                        max="100"
                        step="1"
                        value={alertValue}
                        onChangeText={onAlertChange}
                        placeholder="Alert %"
                        accessibilityLabel="Alert when this % of the limit is spent"
                      />
                    )}
                    <Button type="submit" disabled={pending || !limitValue.trim()}>
                      {pending ? 'Saving…' : 'Save limit'}
                    </Button>
                  </div>
                  {monthlyLimit !== undefined && (
                    <Button type="button" variant="ghost" disabled={pending} onPress={onClearLimit}>
                      Remove limit
                    </Button>
                  )}
                </form>
              )}
            </article>
            <article className={styles.panel}>
              <div className={styles.panelHead}>
                <div>
                  <Heading level={2} variant="heading">
                    Category details
                  </Heading>
                  <p>Preferences and defaults</p>
                </div>
                <CalendarDays size={17} aria-hidden="true" />
              </div>
              <dl className={styles.details}>
                <Detail label="Kind" value={category.kind === 'income' ? 'Income' : 'Expense'} />
                <Detail
                  label="Monthly limit"
                  value={
                    monthlyLimit === undefined
                      ? 'Not set'
                      : formatMinor(monthlyLimit, category.limitCurrency ?? currency)
                  }
                />
                {monthlyLimit !== undefined && (
                  <Detail label="Limit alert" value={`At ${alertPercent}% used`} />
                )}
                <Detail
                  label="Default for expenses"
                  value={profile ? (isDefaultExpense ? 'Yes' : 'No') : 'Unavailable'}
                />
                <Detail
                  label="Default for income"
                  value={profile ? (isDefaultIncome ? 'Yes' : 'No') : 'Unavailable'}
                />
                <Detail label="Emoji" value={category.icon ?? 'No emoji'} />
                <Detail label="Last updated" value={dateUpdated} />
              </dl>
              {profile ? (
                <div className={styles.defaults}>
                  <span>Default for expenses</span>
                  <Button
                    size="sm"
                    variant={isDefaultExpense ? 'outline' : 'ghost'}
                    disabled={pending || category.archivedAt !== undefined}
                    onPress={() => onToggleDefault('expense')}
                  >
                    {isDefaultExpense ? 'Remove default' : 'Set default'}
                  </Button>
                  <span>Default for income</span>
                  <Button
                    size="sm"
                    variant={isDefaultIncome ? 'outline' : 'ghost'}
                    disabled={pending || category.archivedAt !== undefined}
                    onPress={() => onToggleDefault('income')}
                  >
                    {isDefaultIncome ? 'Remove default' : 'Set default'}
                  </Button>
                </div>
              ) : (
                <p className={styles.noData}>Default preferences are unavailable.</p>
              )}
            </article>
            <article className={styles.panel}>
              <div className={styles.panelHead}>
                <div>
                  <Heading level={2} variant="heading">
                    Top merchants
                  </Heading>
                  <p>By posted expense in this period</p>
                </div>
                <TrendingUp size={17} aria-hidden="true" />
              </div>
              {topMerchants.length ? (
                <div className={styles.merchants}>
                  {topMerchants.map((merchant, index) => (
                    <div className={styles.merchant} key={merchant.name}>
                      <span className={styles.merchantIndex}>
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span>
                        <strong>{merchant.name}</strong>
                        <small>
                          {merchant.count} {merchant.count === 1 ? 'transaction' : 'transactions'}
                        </small>
                      </span>
                      <b>{formatMinor(merchant.amount, currency)}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <FinanceEmptyState
                  kind="analytics"
                  compact
                  title="No merchant details in this period"
                  description="Merchant totals appear when matching transactions include merchant information."
                />
              )}
            </article>
          </section>
          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <div>
                <Heading level={2} variant="heading">
                  Recent transactions
                </Heading>
                <p>
                  {inPeriod.length} posted {inPeriod.length === 1 ? 'transaction' : 'transactions'}{' '}
                  · {periodLabel.toLowerCase()}
                </p>
              </div>
              <ReceiptText size={18} aria-hidden="true" />
            </div>
            {validTransactions.length === 0 ? (
              <FinanceEmptyState
                kind="category"
                title="No transactions in this category"
                description="Choose this category when adding income or spending to build its activity history."
                action={<Button onPress={onAddTransaction}>Add transaction</Button>}
              />
            ) : (
              <div className={styles.transactions}>
                {validTransactions.slice(0, 10).map((transaction) => (
                  <TransactionRow
                    key={transaction.id}
                    title={transaction.title}
                    merchant={transaction.merchant}
                    category={category.name}
                    categoryIcon={category.icon}
                    account={transaction.account}
                    amountMinor={transaction.amountMinor}
                    currency={transaction.currency}
                    type={
                      transaction.type as
                        'expense' | 'income' | 'transfer' | 'refund' | 'adjustment'
                    }
                    date={formatTransactionDate(
                      transaction.occurredAt,
                      transaction.hasTime,
                      profile?.timezone,
                    )}
                    semanticType={transaction.groupId ? 'split' : undefined}
                    onPress={() => onOpenTransaction(transaction.id)}
                  />
                ))}
              </div>
            )}
          </section>
          {category.archivedAt === undefined && !category.isSystem && (
            <Button variant="destructive" onPress={onRequestArchive}>
              Delete category
            </Button>
          )}
        </>
      )}
      <Sheet visible={confirmingArchive} title="Delete category?" onClose={onCancelArchive}>
        <p className={styles.archiveCopy}>
          {category?.name ?? 'This category'} moves to Trash, where you can restore it. It won’t be
          offered for new transactions.
        </p>
        <fieldset className={styles.archiveChoice}>
          <legend>Its {transactions.length ? `${transactions.length} ` : ''}transactions</legend>
          <label>
            <input
              type="radio"
              name="category-delete-mode"
              checked={!deleteWithTransactions}
              onChange={() => setDeleteWithTransactions(false)}
            />
            <span>Keep them (they stay in your history, uncategorised)</span>
          </label>
          <label>
            <input
              type="radio"
              name="category-delete-mode"
              checked={deleteWithTransactions}
              onChange={() => setDeleteWithTransactions(true)}
            />
            <span>Move them to Trash too (restored with the category)</span>
          </label>
        </fieldset>
        <Button
          variant="destructive"
          disabled={pending}
          onPress={() => onConfirmArchive(deleteWithTransactions)}
        >
          Delete {category?.name ?? 'category'}
        </Button>
        <Button variant="outline" onPress={onCancelArchive}>
          Keep category
        </Button>
      </Sheet>
    </div>
  );
}

function Metric({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone: string;
}) {
  return (
    <article className={styles.metric} data-tone={tone}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
