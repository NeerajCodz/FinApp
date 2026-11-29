import React from 'react';
import { ArrowUpRight, UsersRound } from 'lucide-react';
import { Avatar } from '@finapp/ui/web';
import { formatMinor } from '@convex/shared/money';
import { FinanceEmptyState } from '../../finance/web/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomePerson } from '../types';

const copy = homeCopy.people;

export function HomePeople({
  people,
  loading,
  error,
  currency,
  onOpenPerson,
}: {
  people: readonly HomePerson[];
  loading: boolean;
  error: boolean;
  currency: string;
  onOpenPerson: (username: string) => void;
}) {
  return (
    <section className="finance-home-panel finance-home-people-panel">
      <div className="finance-home-section-heading">
        <div>
          <span className="finance-eyebrow">{copy.eyebrow}</span>
          <h2>{copy.title}</h2>
        </div>
        <UsersRound size={18} aria-hidden="true" />
      </div>
      {loading ? (
        <p className="finance-home-empty">{copy.loading}</p>
      ) : error ? (
        <p className="finance-home-empty" role="status">
          {copy.error}
        </p>
      ) : people.length ? (
        <div className="finance-home-people-rail">
          {people.map((person) => (
            <button
              className="finance-home-person"
              key={person.id}
              type="button"
              disabled={!person.username}
              onClick={() => person.username && onOpenPerson(person.username)}
            >
              <Avatar
                initials={person.name.trim().slice(0, 1).toLocaleUpperCase() || 'F'}
                label={person.name}
                avatarId={person.avatarId}
                imageUrl={person.image}
                size={42}
              />
              <span className="finance-home-person-name">{person.name}</span>
              <small>{copy.count(person.transactionCount)}</small>
              <strong>{formatMinor(person.amountMinor, currency)}</strong>
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <FinanceEmptyState
          kind="group"
          compact
          title={copy.emptyTitle}
          description={copy.emptyDescription}
        />
      )}
    </section>
  );
}
