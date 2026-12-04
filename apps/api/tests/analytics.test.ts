import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyticsWindow, summarizeAnalytics, type AnalyticsHandover } from '../src/analytics.js';

test('analytics groups outcomes by Sri Lanka date and calculates custody measures', () => {
  const now = new Date('2026-12-03T00:00:00.000Z');
  const key = { id: 'key-1', keyCode: 'KEY-001', name: 'Vault key', branch: { id: 'branch-1', name: 'Main branch' }, department: { id: 'department-1', name: 'Operations' } };
  const handovers: AnalyticsHandover[] = [
    { status: 'COMPLETED', initiatedAt: new Date('2026-12-02T18:00:00.000Z'), durationSeconds: 60, key },
    { status: 'COMPLETED', initiatedAt: new Date('2026-12-02T19:00:00.000Z'), durationSeconds: 120, key },
    { status: 'EXPIRED', initiatedAt: new Date('2026-12-02T20:00:00.000Z'), durationSeconds: null, key },
  ];
  const custody = [
    { custodian: { id: 'employee-1', fullName: 'Example Employee', staffNumber: '1001' } },
    { custodian: { id: 'employee-1', fullName: 'Example Employee', staffNumber: '1001' } },
  ];
  const daily = summarizeAnalytics('daily', handovers, custody, now);
  assert.deepEqual(daily.totals, { completed: 2, expired: 1, averageDurationSeconds: 90, currentCustody: 2 });
  assert.deepEqual(daily.trend.slice(-2), [
    { bucket: '2026-12-02', completed: 1, expired: 0 },
    { bucket: '2026-12-03', completed: 1, expired: 1 },
  ]);
  assert.equal(daily.branches[0]?.count, 2);
  assert.equal(daily.departments[0]?.count, 2);
  assert.equal(daily.keys[0]?.count, 2);
  assert.equal(daily.employees[0]?.count, 2);
  assert.equal(analyticsWindow('weekly', now).buckets.at(-1), '2026-11-30');
  assert.equal(analyticsWindow('monthly', now).buckets.at(-1), '2026-12');
});
