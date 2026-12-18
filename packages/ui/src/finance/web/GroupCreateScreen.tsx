'use client';
import React from 'react';
import { Plus, X, UsersThree, Lightbulb, CaretRight } from '@phosphor-icons/react';
import { Button, CustomSelect, Input, useTheme } from '@finapp/ui/web';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIconPicker } from './EntityIconPicker';
import {
  GroupPage,
  Crumb,
  Tile,
  Tip,
  Permissions,
  PersonAvatar,
  groupTemplates,
  s,
} from './GroupUI';
export type GroupCreateSuggestion = {
  id: string;
  username?: string;
  displayName?: string;
  avatarId?: string;
  avatarUrl?: string | null;
};
export type GroupCreateScreenProps = {
  onBack: () => void;
  name: string;
  onNameChange: (value: string) => void;
  currency: string;
  currencies: readonly string[];
  onCurrencyChange: (value: string) => void;
  icon?: string;
  onIconChange: (value?: string) => void;
  color?: string;
  onColorChange: (value?: string) => void;
  phoneVerified: boolean;
  contactBusy: boolean;
  pickerAvailable: boolean;
  onChooseContacts?: () => void;
  phoneInput: string;
  onPhoneInputChange: (value: string) => void;
  phones: readonly string[];
  onAddPhone: () => void;
  onRemovePhone: (phone: string) => void;
  usernameInput: string;
  onUsernameInputChange: (value: string) => void;
  suggestions?: readonly GroupCreateSuggestion[];
  query: string;
  usernames: readonly string[];
  onAddUsername: (username?: string) => void;
  onRemoveUsername: (username: string) => void;
  error?: string;
  busy: boolean;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
} & import('./GroupMetadataFields').GroupMetadataProps;
export function GroupCreateScreen(p: GroupCreateScreenProps) {
  const { tokens } = useTheme();
  return (
    <GroupPage>
      <Crumb onBack={p.onBack} current="New group" />
      <form onSubmit={p.onSubmit} className={s.stack}>
        <header className={s.heading}>
          <div>
            <h1>New group</h1>
            <p className={s.subtitle}>
              Create a shared group for expenses, chats, and settlements.
            </p>
          </div>
          <div className={s.actions}>
            <Button type="button" variant="outline" onPress={p.onBack}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={p.busy || !p.name.trim() || !p.currency || !p.icon || !p.color}
            >
              <UsersThree size={18} />
              {p.busy ? 'Saving locally…' : 'Create group'}
            </Button>
          </div>
        </header>
        <div className={s.columns}>
          <div className={s.stack}>
            <section className={s.panel}>
              <div>
                <h2>Group details</h2>
                <p className={s.muted}>Set up the basics for your group.</p>
              </div>
              <div className={s.details}>
                <div className={s.appearance}>
                  <Tile large icon={p.icon} color={p.color} />
                  <EntityIconPicker
                    mode="phosphor"
                    value={p.icon}
                    onChange={p.onIconChange}
                    label="Choose group icon"
                    compact
                  />
                  <EntityColorPicker
                    value={p.color}
                    onChange={p.onColorChange}
                    label="Group color"
                  />
                  <p className={s.muted}>Pick an icon that represents your group.</p>
                </div>
                <div className={s.fields}>
                  <label className={s.field}>
                    <span>
                      Group name <span className={s.negative}>*</span>
                    </span>
                    <Input
                      aria-label="Group name"
                      placeholder="E.g. Goa Trip, Flatmates, Office Lunch"
                      maxLength={80}
                      required
                      value={p.name}
                      onChangeText={p.onNameChange}
                    />
                  </label>
                  <div className={s.field}>
                    <span>
                      Currency <span className={s.negative}>*</span>
                    </span>
                    <CustomSelect
                      aria-label="Group currency"
                      value={p.currency}
                      required
                      onChange={(e) => p.onCurrencyChange(e.currentTarget.value)}
                    >
                      <option value="" disabled>
                        Choose a currency
                      </option>
                      {p.currencies.map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </CustomSelect>
                  </div>
                  <div className={`${s.field} ${s.full}`}>
                    <span>Private shared ledger</span>
                    <p className={s.muted}>
                      Expenses and messages are shared with the people you invite. Group details
                      save on this device first and sync when connected.
                    </p>
                  </div>
                  <div className={`${s.field} ${s.full}`}>
                    <span>Group purpose</span>
                    <p className={s.muted}>
                      Use a descriptive group name. Separate descriptions and group-type settings
                      are not available.
                    </p>
                  </div>
                </div>
              </div>
            </section>
            <section className={s.panel}>
              <div className={s.panelHead}>
                <div>
                  <h2>Invite members</h2>
                  <p className={s.muted}>Add friends, family or colleagues to your group.</p>
                </div>
                {p.pickerAvailable && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!p.phoneVerified || p.contactBusy}
                    onPress={p.onChooseContacts}
                  >
                    {p.contactBusy ? 'Loading…' : 'Add from contacts'}
                  </Button>
                )}
              </div>
              <div className={s.inviteRow}>
                <Input
                  aria-label="Username to invite"
                  value={p.usernameInput}
                  onChangeText={p.onUsernameInputChange}
                  placeholder="Search by username…"
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      p.onAddUsername();
                    }
                  }}
                />
                <Button type="button" variant="outline" onPress={() => p.onAddUsername()}>
                  <Plus size={16} /> Add
                </Button>
              </div>
              {p.query.length >= 2 && (
                <div className={s.searchResults} aria-live="polite" aria-busy={!p.suggestions}>
                  {p.suggestions === undefined ? (
                    <p className={s.muted}>Searching profiles…</p>
                  ) : p.suggestions.length === 0 ? (
                    <p className={s.muted}>No matching usernames found.</p>
                  ) : (
                    p.suggestions.map((person) => {
                      const selected = !!person.username && p.usernames.includes(person.username);
                      const name = person.displayName || person.username || 'Finapp user';
                      return (
                        <button
                          key={person.id}
                          type="button"
                          className={s.searchResult}
                          disabled={!person.username || selected}
                          onClick={() => person.username && p.onAddUsername(person.username)}
                        >
                          <span
                            aria-hidden="true"
                            style={{ display: 'inline-flex', flexShrink: 0 }}
                          >
                            <PersonAvatar
                              name={name}
                              avatarId={person.avatarId}
                              url={person.avatarUrl}
                              size={42}
                            />
                          </span>
                          <span className={s.searchResultCopy}>
                            <strong>{name}</strong>
                            <small>
                              {person.username ? `@${person.username}` : 'Username unavailable'}
                            </small>
                          </span>
                          <span>{selected ? 'Added' : 'Add +'}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
              <div className={s.inviteRow}>
                <Input
                  aria-label="Phone number to invite"
                  type="tel"
                  value={p.phoneInput}
                  onChangeText={p.onPhoneInputChange}
                  placeholder="Phone number with country code"
                  disabled={!p.phoneVerified}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      p.onAddPhone();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!p.phoneVerified || !p.phoneInput.trim()}
                  onPress={p.onAddPhone}
                >
                  Add phone
                </Button>
              </div>
              {!p.phoneVerified && (
                <p className={s.muted}>Verify your phone to invite contacts by phone number.</p>
              )}
              {!p.pickerAvailable && (
                <p className={s.muted}>
                  Contact Picker is unavailable in this browser. Use a phone number or username.
                </p>
              )}
              <p className={s.muted}>Added members ({p.usernames.length + p.phones.length})</p>
              <div className={s.chips}>
                {p.usernames.map((x) => (
                  <button
                    key={x}
                    type="button"
                    className={s.chip}
                    onClick={() => p.onRemoveUsername(x)}
                  >
                    @{x}
                    <span className="finapp-sr-only"> remove</span>
                    <X size={13} aria-hidden="true" />
                  </button>
                ))}
                {p.phones.map((x) => (
                  <button
                    key={x}
                    type="button"
                    className={s.chip}
                    onClick={() => p.onRemovePhone(x)}
                  >
                    {x}
                    <span className="finapp-sr-only"> remove</span>
                    <X size={13} aria-hidden="true" />
                  </button>
                ))}
              </div>
              {!p.usernames.length && !p.phones.length && (
                <p className={s.muted}>
                  No invitations added. You can invite members later from group settings.
                </p>
              )}
            </section>
            <Permissions />
            {p.error && (
              <p className={s.error} role="alert">
                {p.error}
              </p>
            )}
          </div>
          <aside className={s.stack}>
            <section className={s.panel}>
              <h3>
                <Lightbulb color={tokens.warning} size={22} /> Tips for a great group
              </h3>
              <div className={s.tips}>
                <Tip
                  title="Keep it clear and specific"
                  text="Use a name and icon that everyone can recognize."
                  icon="phosphor:PencilSimple"
                  color={tokens.positive}
                />
                <Tip
                  title="Invite the right people"
                  text="Add the people who share expenses in this group."
                  icon="phosphor:UsersThree"
                  color={tokens.chart.violet}
                />
                <Tip
                  title="Track all kinds of expenses"
                  text="Add shared bills and everyday expenses."
                  icon="phosphor:Receipt"
                  color={tokens.warning}
                />
                <Tip
                  title="Use flexible splits"
                  text="Split equally, by amount, percentage or shares."
                  icon="phosphor:ChartPieSlice"
                  color={tokens.chart.blue}
                />
                <Tip
                  title="Settle up easily"
                  text="View complete balances and record payments."
                  icon="phosphor:ArrowUpRight"
                  color={tokens.expense}
                />
                <Tip
                  title="Chat and share"
                  text="Discuss plans and share receipt images online."
                  icon="phosphor:ChatCircleDots"
                  color={tokens.chart.violet}
                />
              </div>
            </section>
            <section className={s.panel}>
              <h3>Quick start with a template</h3>
              <p className={s.muted}>Choose a name, icon and color to get started.</p>
              {groupTemplates.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  className={s.template}
                  onClick={() => {
                    p.onNameChange(t.name);
                    p.onIconChange(t.icon);
                    p.onColorChange(t.color);
                  }}
                >
                  <Tile icon={t.icon} color={t.color} />
                  <div className={s.activityCopy}>
                    <strong>{t.name}</strong>
                    <small>{t.text}</small>
                  </div>
                  <CaretRight size={16} />
                </button>
              ))}
            </section>
          </aside>
        </div>
      </form>
    </GroupPage>
  );
}
