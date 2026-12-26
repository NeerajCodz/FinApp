'use client';

import React from 'react';
import { CaretRight, ChartBar, MagnifyingGlass } from '@phosphor-icons/react';
import { LiveRegion, SearchField } from '@finapp/ui/web';
import { PersonAvatar, Tile } from './GroupUI';
import {
  matchesHubSearch,
  personStatus,
  unreadBadge,
  type HubGroup,
  type HubPerson,
} from '../peopleHub';
import styles from './PeopleHub.module.css';

export type PeopleHubScreenProps = {
  people: readonly HubPerson[] | undefined;
  peopleTruncated?: boolean;
  groups: readonly HubGroup[] | undefined;
  onOpenAnalytics: () => void;
  onOpenPeople: () => void;
  onOpenGroups: () => void;
  onOpenPerson: (person: HubPerson) => void;
  onOpenPersonAnalytics: (person: HubPerson) => void;
  onOpenGroup: (group: HubGroup) => void;
  onOpenGroupAnalytics: (group: HubGroup) => void;
};

function HubListHeader({
  id,
  title,
  count,
  onOpen,
}: {
  id: string;
  title: string;
  count?: number;
  onOpen: () => void;
}) {
  return (
    <header className={styles.sectionHead}>
      <h2 id={id}>{title}</h2>
      {count !== undefined ? <span className={styles.sectionCount}>{count}</span> : null}
      <button type="button" className={styles.sectionAction} onClick={onOpen}>
        View {title.toLowerCase()} <CaretRight size={14} aria-hidden="true" />
      </button>
    </header>
  );
}

function UnreadBadge({ badge }: { badge: string | null }) {
  return badge ? (
    <span className={styles.badge}>
      {badge}
      <span className="finapp-sr-only"> new messages</span>
    </span>
  ) : null;
}

/** Search and browse the people and groups in your network. */
export function PeopleHubScreen(p: PeopleHubScreenProps) {
  const [query, setQuery] = React.useState('');
  const people = p.people?.filter((person) => matchesHubSearch(person, query));
  const groups = p.groups?.filter((group) => matchesHubSearch(group, query));
  const searching = Boolean(query.trim());
  const searchStatus = searching
    ? [
        people === undefined
          ? ''
          : people.length === 0
            ? 'No people match your search.'
            : `${people.length} ${people.length === 1 ? 'person' : 'people'} found.`,
        groups === undefined
          ? ''
          : groups.length === 0
            ? 'No groups match your search.'
            : `${groups.length} ${groups.length === 1 ? 'group' : 'groups'} found.`,
      ]
        .join(' ')
        .trim()
    : '';
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>Your network</p>
          <h1>People</h1>
          <p>People you talk to and groups you share.</p>
        </div>
        <button type="button" className={styles.analyticsButton} onClick={p.onOpenAnalytics}>
          <ChartBar size={18} aria-hidden="true" /> Analytics
        </button>
      </header>

      <SearchField
        className={styles.search}
        icon={<MagnifyingGlass size={18} aria-hidden="true" />}
        value={query}
        onChangeText={setQuery}
        placeholder="Search people and groups"
        accessibilityLabel="Search people and groups"
      />
      <LiveRegion visuallyHidden debounceMs={300}>
        {searchStatus}
      </LiveRegion>

      <div className={styles.hubSections}>
        <section className={styles.section} aria-labelledby="hub-people">
          <HubListHeader
            id="hub-people"
            title="People"
            count={people?.length}
            onOpen={p.onOpenPeople}
          />
          {people === undefined ? (
            <p className={styles.empty} role="status">
              Loading people…
            </p>
          ) : people.length ? (
            <ul className={styles.ledger} role="list">
              {people.map((person) => {
                const status = personStatus(person);
                return (
                  <li key={person.id} className={styles.hubRow}>
                    <button
                      type="button"
                      className={`${styles.rowMain} ${styles.personMain}`}
                      onClick={() => p.onOpenPerson(person)}
                    >
                      <span className={styles.avatarWrap} aria-hidden="true">
                        <PersonAvatar
                          name={person.displayName}
                          url={person.avatarUrl}
                          avatarId={person.avatarId}
                          size={36}
                        />
                        {person.active ? <span className={styles.activeDot} /> : null}
                      </span>
                      <span className={styles.identityCopy}>
                        <strong>{person.displayName}</strong>
                        {status || person.username ? (
                          <small>{status || `@${person.username?.replace(/^@+/, '')}`}</small>
                        ) : null}
                      </span>
                      <UnreadBadge badge={unreadBadge(person.unreadCount, person.unreadCapped)} />
                    </button>
                    <button
                      type="button"
                      className={styles.rowAnalytics}
                      aria-label={`${person.displayName} analytics`}
                      title={`${person.displayName} analytics`}
                      onClick={() => p.onOpenPersonAnalytics(person)}
                    >
                      <ChartBar size={18} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.empty}>
              {searching ? 'No people match your search.' : 'Add friends to see them here.'}
            </p>
          )}
          {p.peopleTruncated ? (
            <p className={styles.empty}>
              Showing a limited set of people; some contacts may be omitted.
            </p>
          ) : null}
        </section>

        <section className={styles.section} aria-labelledby="hub-groups">
          <HubListHeader
            id="hub-groups"
            title="Groups"
            count={groups?.length}
            onOpen={p.onOpenGroups}
          />
          {groups === undefined ? (
            <p className={styles.empty} role="status">
              Loading groups…
            </p>
          ) : groups.length ? (
            <ul className={styles.ledger} role="list">
              {groups.map((group) => (
                <li key={group.id} className={styles.hubRow}>
                  <button
                    type="button"
                    className={`${styles.rowMain} ${styles.groupMain}`}
                    onClick={() => p.onOpenGroup(group)}
                  >
                    <span className={styles.avatarWrap} aria-hidden="true">
                      <Tile icon={group.icon} color={group.color} />
                    </span>
                    <span className={styles.identityCopy}>
                      <strong>{group.name}</strong>
                      <span className={styles.groupMeta}>
                        <small>
                          {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                        </small>
                        <UnreadBadge badge={unreadBadge(group.unreadCount, group.unreadCapped)} />
                      </span>
                    </span>
                    {group.balanceLabel ? (
                      <span className={styles.balance} data-tone={group.balanceTone}>
                        {group.balanceLabel}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className={styles.rowAnalytics}
                    aria-label={`${group.name} analytics`}
                    title={`${group.name} analytics`}
                    onClick={() => p.onOpenGroupAnalytics(group)}
                  >
                    <ChartBar size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>
              {searching
                ? 'No groups match your search.'
                : 'No groups yet. Create a group to split trips, rent or dinners.'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
