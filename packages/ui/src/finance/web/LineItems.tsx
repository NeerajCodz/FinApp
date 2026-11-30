'use client';
import React from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { AvatarStack, IconTile, StatusPill } from '@finapp/ui/web';
import {
  addLineItem,
  computeLineItems,
  formatLineAmount,
  itemSharers,
  lineItemsSummary,
  MAX_LINE_ITEM_TITLE,
  MAX_LINE_ITEMS,
  removeLineItem,
  stepLineItemQuantity,
  toggleItemParticipant,
  updateLineItem,
  type LineItemDraft,
  type LineItemView,
} from '../lineItems';
import { EntityIcon } from './EntityIconPicker';
import { PersonAvatar } from './GroupUI';
import s from './LineItems.module.css';

export type LineItemPerson = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
};

export type LineItemsEditorProps = {
  rows: readonly LineItemDraft[];
  currency: string;
  onChange: (rows: LineItemDraft[]) => void;
  /** Per-row problems from `computeLineItems`; computed here when omitted. */
  rowErrors?: readonly string[];
  /** People sharing the expense: small avatar toggles on every item ("who had this"). */
  people?: readonly LineItemPerson[];
  disabled?: boolean;
  /** Rows to highlight for review (e.g. lines a receipt scan was unsure about). */
  reviewIds?: readonly string[];
};

/** Compact bill: one row per item (name, qty, amount, remove), add rows and a summary. */
export function LineItemsEditor({
  rows,
  currency,
  onChange,
  rowErrors,
  people,
  disabled,
  reviewIds,
}: LineItemsEditorProps) {
  const parsed = computeLineItems(rows, currency);
  const errors = rowErrors ?? parsed.rowErrors;
  const summary = lineItemsSummary(rows, currency);
  const participantIds = people?.map((person) => person.userId) ?? [];
  const full = rows.length >= MAX_LINE_ITEMS;
  return (
    <div className={s.bill}>
      {rows.map((row, index) => {
        const sharers = people ? itemSharers(row, participantIds) : [];
        // An untouched row isn't an error yet; flag it once the user starts filling it in.
        const untouched = !row.title.trim() && !row.amount.trim();
        const error = untouched ? '' : (errors[index] ?? '');
        const nobody = Boolean(people && !sharers.length);
        const warn = Boolean(error) || nobody || Boolean(reviewIds?.includes(row.id));
        const qty = Number(row.quantity) || 1;
        return (
          <div className={s.billRow} key={row.id} data-warn={warn || undefined}>
            <div className={s.billLine}>
              <input
                className={s.billName}
                aria-label={`Item ${index + 1} name`}
                placeholder="Item"
                value={row.title}
                maxLength={MAX_LINE_ITEM_TITLE}
                disabled={disabled}
                onChange={(event) =>
                  onChange(updateLineItem(rows, row.id, { title: event.currentTarget.value }))
                }
              />
              <span className={s.stepper}>
                <button
                  type="button"
                  aria-label={`Less of item ${index + 1}`}
                  disabled={disabled || qty <= 1}
                  onClick={() => onChange(stepLineItemQuantity(rows, row.id, -1, currency))}
                >
                  <Minus size={13} aria-hidden />
                </button>
                <span aria-label={`Quantity ${qty}`}>{qty}</span>
                <button
                  type="button"
                  aria-label={`More of item ${index + 1}`}
                  disabled={disabled}
                  onClick={() => onChange(stepLineItemQuantity(rows, row.id, 1, currency))}
                >
                  <Plus size={13} aria-hidden />
                </button>
              </span>
              <input
                className={s.billAmount}
                aria-label={`Item ${index + 1} amount in ${currency}`}
                inputMode="decimal"
                placeholder="0.00"
                value={row.amount}
                disabled={disabled}
                onChange={(event) =>
                  onChange(updateLineItem(rows, row.id, { amount: event.currentTarget.value }))
                }
              />
              <button
                type="button"
                className={s.billRemove}
                aria-label={`Remove item ${index + 1}`}
                disabled={disabled}
                onClick={() => onChange(removeLineItem(rows, row.id))}
              >
                <X size={15} aria-hidden />
              </button>
            </div>
            {people?.length ? (
              <div className={s.billPeople} role="group" aria-label={`Who had item ${index + 1}`}>
                {people.map((person) => {
                  const on = sharers.includes(person.userId);
                  return (
                    <button
                      key={person.userId}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      aria-label={`${person.name} had item ${index + 1}`}
                      title={person.name}
                      className={s.billPerson}
                      disabled={disabled}
                      onClick={() =>
                        onChange(
                          rows.map((item) =>
                            item.id === row.id
                              ? toggleItemParticipant(item, person.userId, participantIds)
                              : item,
                          ),
                        )
                      }
                    >
                      <PersonAvatar
                        name={person.name}
                        url={person.avatarUrl}
                        avatarId={person.avatarId}
                        size={22}
                      />
                    </button>
                  );
                })}
              </div>
            ) : null}
            {error && error !== 'Add at least one item.' ? (
              <p className={s.billProblem} role="alert">
                {error}
              </p>
            ) : nobody ? (
              <p className={s.billProblem} role="alert">
                Pick who had it.
              </p>
            ) : null}
          </div>
        );
      })}
      <div className={s.billAdd}>
        <button
          type="button"
          disabled={disabled || full}
          onClick={() => onChange(addLineItem(rows))}
        >
          <Plus size={15} aria-hidden /> Add item
        </button>
        <button
          type="button"
          disabled={disabled || full}
          onClick={() => onChange(addLineItem(rows, 'Tax / tip'))}
        >
          <Plus size={15} aria-hidden /> Tax / tip
        </button>
      </div>
      <dl className={s.billSummary}>
        {summary.extrasMinor > 0n ? (
          <>
            <dt>Subtotal</dt>
            <dd>{formatLineAmount(summary.subtotalMinor, currency)}</dd>
            <dt>Tax &amp; tip</dt>
            <dd>{formatLineAmount(summary.extrasMinor, currency)}</dd>
          </>
        ) : null}
        <dt className={s.billTotal}>Total</dt>
        <dd className={s.billTotal}>{formatLineAmount(parsed.totalMinor, currency)}</dd>
      </dl>
    </div>
  );
}

export type LineItemsReceiptProps = {
  items: readonly (LineItemView & { sharers?: readonly string[] })[];
  currency: string;
  /** Resolves people for the "who shared it" stacks on an itemized group expense. */
  people?: readonly LineItemPerson[];
  /** Each person's total, shown under the items. */
  totals?: readonly { userId: string; amountMinor: bigint }[];
  title?: string;
};

/** Receipt-style breakdown of a transaction's items. */
export function LineItemsReceipt({
  items,
  currency,
  people,
  totals,
  title = 'Items',
}: LineItemsReceiptProps) {
  if (!items.length) return null;
  const total = items.reduce((sum, item) => sum + item.amountMinor, 0n);
  const personFor = (id: string) => people?.find((person) => person.userId === id);
  return (
    <section className={s.receipt} aria-label={title}>
      <div className={s.receiptHead}>
        <IconTile tone="neutral" size={32}>
          <EntityIcon value="phosphor:Receipt" size={18} color="currentColor" />
        </IconTile>
        <h3>{title}</h3>
        <StatusPill label={`${items.length} ${items.length === 1 ? 'item' : 'items'}`} />
      </div>
      {items.map((item) => {
        const sharers = item.sharers ?? [];
        return (
          <div key={item.id} className={s.line}>
            <div className={s.lineCopy}>
              <span>
                {item.quantity && item.quantity > 1 ? `${item.quantity} × ` : ''}
                {item.title}
              </span>
              {people && sharers.length > 0 && (
                <span className={s.sharers}>
                  <AvatarStack
                    size={20}
                    people={sharers.map((id) => {
                      const person = personFor(id);
                      return {
                        id,
                        name: person?.name ?? 'Member',
                        avatarId: person?.avatarId,
                        imageUrl: person?.avatarUrl ?? null,
                      };
                    })}
                  />
                  <span>
                    {sharers.length === people.length
                      ? 'Everyone'
                      : sharers
                          .map((id) => personFor(id)?.name.split(' ')[0] ?? 'Member')
                          .join(', ')}
                  </span>
                </span>
              )}
            </div>
            <span className={s.lineAmount}>{formatLineAmount(item.amountMinor, currency)}</span>
          </div>
        );
      })}
      <div className={s.receiptTotal}>
        <strong>Total</strong>
        <strong>{formatLineAmount(total, currency)}</strong>
      </div>
      {!!totals?.length && (
        <div className={s.people}>
          <p className={s.peopleTitle}>Each person</p>
          {totals.map((row) => {
            const person = personFor(row.userId);
            return (
              <div key={row.userId} className={s.person}>
                <PersonAvatar
                  name={person?.name ?? 'Member'}
                  url={person?.avatarUrl}
                  avatarId={person?.avatarId}
                  size={26}
                />
                <span>{person?.name ?? 'Member'}</span>
                <strong className={s.lineAmount}>
                  {formatLineAmount(row.amountMinor, currency)}
                </strong>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
