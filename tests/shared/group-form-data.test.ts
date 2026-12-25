import { describe, expect, it } from 'vitest';
import {
  dateInput,
  dateTimestamp,
  groupMetadataDraft,
  groupMetadataPayload,
} from '../../packages/ui/src/finance/groupFormData';

describe('groupFormData helpers', () => {
  it('formats finite timestamps to YYYY-MM-DD and ignores invalid values', () => {
    expect(dateInput(Date.UTC(2026, 5, 14))).toBe('2026-06-14');
    expect(dateInput(undefined)).toBe('');
    expect(dateInput(Number.NaN)).toBe('');
    expect(dateInput('2026-06-14')).toBe('');
  });

  it('parses valid calendar dates and rejects invalid dates', () => {
    expect(dateTimestamp('2026-02-28')).toBe(Date.UTC(2026, 1, 28));
    expect(() => dateTimestamp('2026-02-30')).toThrow('Choose a valid date.');
    expect(() => dateTimestamp('not-a-date')).toThrow('Choose a valid date.');
  });

  it('hydrates draft fields from a record with empty fallbacks', () => {
    expect(groupMetadataDraft()).toEqual({
      description: '',
      groupType: '',
      purpose: '',
      location: '',
      startDate: '',
      endDate: '',
    });
    expect(
      groupMetadataDraft({
        description: 'Goa trip',
        groupType: 'trip',
        purpose: 'Holiday',
        location: 'Goa',
        startAt: Date.UTC(2026, 10, 1),
        endAt: Date.UTC(2026, 10, 5),
      }),
    ).toEqual({
      description: 'Goa trip',
      groupType: 'trip',
      purpose: 'Holiday',
      location: 'Goa',
      startDate: '2026-11-01',
      endDate: '2026-11-05',
    });
  });

  it('validates description length and date ordering when building payload', () => {
    expect(
      groupMetadataPayload({
        description: '  Weekend getaway  ',
        groupType: ' trip ',
        purpose: ' Fun ',
        location: ' Hills ',
        startDate: '2026-07-10',
        endDate: '2026-07-12',
      }),
    ).toEqual({
      description: 'Weekend getaway',
      groupType: 'trip',
      purpose: 'Fun',
      location: 'Hills',
      startAt: Date.UTC(2026, 6, 10),
      endAt: Date.UTC(2026, 6, 12),
    });

    expect(() =>
      groupMetadataPayload({
        description: 'a'.repeat(201),
        groupType: '',
        purpose: '',
        location: '',
        startDate: '',
        endDate: '',
      }),
    ).toThrow('Description must be 200 characters or fewer.');

    expect(() =>
      groupMetadataPayload({
        description: 'Trip',
        groupType: '',
        purpose: '',
        location: '',
        startDate: '2026-07-12',
        endDate: '2026-07-10',
      }),
    ).toThrow('End date must be on or after the start date.');
  });
});
