import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import {
  createZip,
  csvValue,
  exportCsv,
  financeBackupFiles,
  type FinanceBackupTables,
} from '../../apps/web/lib/browser/export';

const archiveEntries = (files: readonly { name: string; content: string }[]) => {
  const archive = unzipSync(createZip(files));
  return new Map(Object.entries(archive).map(([name, bytes]) => [name, strFromU8(bytes)]));
};

const EXPECTED_FILES = [
  'accounts.csv',
  'transactions.csv',
  'categories.csv',
  'groups.csv',
  'settlements.csv',
  'budgets.csv',
  'goals.csv',
  'goal_contributions.csv',
  'recurring_rules.csv',
];

describe('browser financial backup archive', () => {
  it('exports all nine finance tables, formats bigints as plain integers, and strips forbidden keys', () => {
    const tables: FinanceBackupTables = {
      accounts: [
        {
          id: 'account-1',
          cloudId: 'cloud-account-1',
          name: 'Cash',
          archivedAt: 10,
          secret: 'never-export-this',
        },
      ],
      transactions: [
        {
          id: 'transaction-1',
          title: 'Removed transaction',
          amountMinor: 123n,
          externalReference: '00125',
          deletedAt: 30,
        },
        {
          id: 'transaction-2',
          title: 'Refund',
          amountMinor: -500n,
          note: 'Late optional column',
        },
      ],
      categories: [{ id: 'category-1', name: 'Travel' }],
      groups: [{ id: 'group-1', name: 'Weekend', token: 'never-export-this' }],
      settlements: [{ id: 'settlement-1', amountMinor: 500n, session: 'never-export-this' }],
      budgets: [{ id: 'budget-1', limitMinor: 25000n, accessToken: 'never-export-this' }],
      goals: [{ id: 'goal-1', name: 'Vacation', targetMinor: 100000n }],
      goal_contributions: [
        {
          id: 'contrib-1',
          goalId: 'goal-1',
          amountMinor: 5000n,
          refreshToken: 'never-export-this',
        },
      ],
      recurring_rules: [{ id: 'rule-1', title: 'Gym', amountMinor: 4500n, cadence: 'monthly' }],
    };

    const files = financeBackupFiles(tables);
    expect(files.map((file) => file.name)).toEqual(EXPECTED_FILES);

    const archive = archiveEntries(files);
    expect([...archive.keys()]).toEqual(EXPECTED_FILES);
    expect(archive.get('accounts.csv')).toContain('account-1');
    expect(archive.get('accounts.csv')).toContain('archivedAt');
    expect(archive.get('accounts.csv')).not.toContain('never-export-this');
    expect(archive.get('transactions.csv')).toBe(
      [
        'id,title,amountMinor,externalReference,deletedAt,note',
        'transaction-1,Removed transaction,123,00125,30,',
        'transaction-2,Refund,-500,,,Late optional column',
      ].join('\n'),
    );
    expect(archive.get('groups.csv')).toContain('group-1');
    expect(archive.get('groups.csv')).not.toContain('never-export-this');
    expect(archive.get('settlements.csv')).toBe('id,amountMinor\nsettlement-1,500');
    expect(archive.get('budgets.csv')).toBe('id,limitMinor\nbudget-1,25000');
    expect(archive.get('goals.csv')).toBe('id,name,targetMinor\ngoal-1,Vacation,100000');
    expect(archive.get('goal_contributions.csv')).toBe(
      'id,goalId,amountMinor\ncontrib-1,goal-1,5000',
    );
    expect(archive.get('recurring_rules.csv')).toBe(
      'id,title,amountMinor,cadence\nrule-1,Gym,4500,monthly',
    );
  });

  it('neutralizes spreadsheet formula prefixes while preserving negative numbers and bigints', () => {
    const files = financeBackupFiles({
      accounts: [{ id: 'acc-1', name: 'Checking', balance: -250.5 }],
      transactions: [
        { id: 'tx-1', title: '=1+1', merchant: '+1+1', amountMinor: -500n, rawAmount: '-12.50' },
      ],
      categories: [{ id: 'cat-1', name: '\t=1+1' }],
      groups: [{ id: 'grp-1', name: '=1+1', description: '@SUM(1,1)' }],
      settlements: [{ id: 'set-1', note: '-1+1', amountMinor: 500n }],
      budgets: [],
      goals: [],
      goal_contributions: [],
      recurring_rules: [],
    });

    const archive = archiveEntries(files);
    expect(archive.get('accounts.csv')).toBe('id,name,balance\nacc-1,Checking,-250.5');
    expect(archive.get('transactions.csv')).toBe(
      "id,title,merchant,amountMinor,rawAmount\ntx-1,'=1+1,'+1+1,-500,-12.50",
    );
    expect(archive.get('categories.csv')).toBe("id,name\ncat-1,'\t=1+1");
    expect(archive.get('groups.csv')).toBe(`id,name,description\ngrp-1,'=1+1,"'@SUM(1,1)"`);
    expect(archive.get('settlements.csv')).toBe("id,note,amountMinor\nset-1,'-1+1,500");

    expect(csvValue(1250n)).toBe('1250');
    expect(csvValue(-500n)).toBe('-500');
    expect(csvValue('=1+1')).toBe("'=1+1");
    expect(csvValue('+1+1')).toBe("'+1+1");
    expect(csvValue('-1+1')).toBe("'-1+1");
    expect(csvValue('@SUM(1,1)')).toBe(`"'@SUM(1,1)"`);
    expect(csvValue('\t=1+1')).toBe("'\t=1+1");
    expect(csvValue('-42.75')).toBe('-42.75');

    expect(exportCsv([{ id: '1' }, { id: '2', optionalCol: 'present' }])).toBe(
      'id,optionalCol\n1,\n2,present',
    );
  });
});
