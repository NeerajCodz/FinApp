import React from 'react';
import { ArrowUpRight, ListMusic, Plus } from 'lucide-react';
import { useTheme } from '@finapp/ui/web';
import { EntityIcon } from '../../finance/web/EntityIconPicker';
import type { HomeListSummary } from '../types';

export function HomeLists({
  lists,
  loading,
  onOpen,
  onSeeAll,
  onCreate,
}: {
  lists: readonly HomeListSummary[];
  loading: boolean;
  onOpen: (id: string) => void;
  onSeeAll: () => void;
  onCreate: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <section className="finance-home-panel finance-home-lists-panel">
      <div className="finance-home-section-heading">
        <div>
          <span className="finance-eyebrow">YOUR COLLECTIONS</span>
          <h2>Lists</h2>
        </div>
        <button type="button" onClick={onSeeAll}>
          See all
        </button>
      </div>
      {loading ? (
        <p className="finance-home-list-loading">Loading lists…</p>
      ) : lists.length ? (
        <div className="finance-home-list-grid">
          {lists.slice(0, 3).map((list) => (
            <button
              className="finance-home-list-card"
              key={list.id}
              type="button"
              onClick={() => onOpen(list.id)}
              style={{ borderColor: tokens.borderSubtle, background: tokens.surfaceRaised }}
            >
              <span className="finance-home-list-icon" style={{ borderColor: tokens.borderSubtle }}>
                <EntityIcon
                  value={list.icon ?? 'phosphor:ListBullets'}
                  size={20}
                  color={list.color ?? tokens.primary}
                />
              </span>
              <span className="finance-home-list-copy">
                <strong>{list.name}</strong>
                <small>
                  {list.transactionCount}{' '}
                  {list.transactionCount === 1 ? 'transaction' : 'transactions'}
                  {list.access === 'shared' ? ' · Shared with you' : ''}
                </small>
              </span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          ))}
          <button className="finance-home-list-create" type="button" onClick={onCreate}>
            <Plus size={16} aria-hidden="true" />
            New list
          </button>
        </div>
      ) : (
        <div className="finance-home-list-empty" style={{ color: tokens.foregroundMuted }}>
          <ListMusic size={20} aria-hidden="true" />
          <span>Collect transactions into lists you can share.</span>
          <button type="button" onClick={onCreate}>
            Create a list
          </button>
        </div>
      )}
    </section>
  );
}
