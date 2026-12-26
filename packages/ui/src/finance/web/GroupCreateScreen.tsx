'use client';
import React from 'react';
import { Plus, X, UsersThree, CaretRight } from '@phosphor-icons/react';
import { Button, CustomSelect, Input } from '@finapp/ui/web';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIconPicker } from './EntityIconPicker';
import { GroupPage, Crumb, Tile, PersonAvatar, groupTemplates, s } from './GroupUI';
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
};
export function GroupCreateScreen(p: GroupCreateScreenProps) {
  return (
    <GroupPage>
      <form onSubmit={p.onSubmit} className={s.createForm}>
        <Crumb onBack={p.onBack} current="New group" />
        <header className={s.workspaceHeader}>
          <div>
            <h1>New group</h1>
            <p className={s.muted}>Create a private ledger for expenses you share.</p>
          </div>
        </header>
        <div className={s.settingsLayout}>
          <div className={s.workspaceStack}>
            <section className={s.ledgerSection}>
              <h2>Group details</h2>
              <div className={s.formFields}>
                <label className={s.field}>
                  <span>
                    Group name <span className={s.negative}>*</span>
                  </span>
                  <Input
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
              </div>
              <div className={s.groupAppearance}>
                <Tile icon={p.icon} color={p.color} size={52} />
                <div className={s.ledgerCopy}>
                  <strong>Group appearance</strong>
                  <div className={s.actions}>
                    <EntityIconPicker
                      mode="phosphor"
                      value={p.icon}
                      onChange={p.onIconChange}
                      label="Choose group icon"
                    />
                    <EntityColorPicker
                      value={p.color}
                      onChange={p.onColorChange}
                      label="Group color"
                    />
                  </div>
                </div>
              </div>
            </section>
            <section className={s.ledgerSection}>
              <div className={s.sectionHead}>
                <div>
                  <h2>Invite members</h2>
                  <p className={s.muted}>
                    Optional. You can also invite people from group settings.
                  </p>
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
              <div className={s.formInline}>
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
                  <Plus size={16} aria-hidden="true" /> Add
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
              <div className={s.formInline}>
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
              {(p.usernames.length > 0 || p.phones.length > 0) && (
                <>
                  <p className={s.muted}>Added members ({p.usernames.length + p.phones.length})</p>
                  <div className={s.chips}>
                    {p.usernames.map((x) => (
                      <button
                        key={x}
                        type="button"
                        className={s.chip}
                        onClick={() => p.onRemoveUsername(x)}
                      >
                        <span>
                          @{x}
                          <span className="finapp-sr-only"> remove</span>
                        </span>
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
                        <span>
                          {x}
                          <span className="finapp-sr-only"> remove</span>
                        </span>
                        <X size={13} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>
          <section className={s.ledgerSection}>
            <div>
              <h2>Quick start</h2>
              <p className={s.muted}>A template sets the name, icon, and color.</p>
            </div>
            <div className={s.templateList}>
              {groupTemplates.map((template) => (
                <button
                  key={template.name}
                  type="button"
                  className={s.template}
                  onClick={() => {
                    p.onNameChange(template.name);
                    p.onIconChange(template.icon);
                    p.onColorChange(template.color);
                  }}
                >
                  <Tile icon={template.icon} color={template.color} size={36} />
                  <span className={s.ledgerCopy}>
                    <strong>{template.name}</strong>
                    <small>{template.text}</small>
                  </span>
                  <CaretRight size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        </div>
        {p.error && (
          <p className={s.error} role="alert">
            {p.error}
          </p>
        )}
        <footer className={s.formFooter}>
          <p className={s.muted}>
            Group details save on this device first and sync when connected.
          </p>
          <div className={s.actions}>
            <Button type="button" variant="outline" onPress={p.onBack}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={p.busy || !p.name.trim() || !p.currency || !p.icon || !p.color}
            >
              <UsersThree size={18} aria-hidden="true" />
              {p.busy ? 'Saving locally…' : 'Create group'}
            </Button>
          </div>
        </footer>
      </form>
    </GroupPage>
  );
}
