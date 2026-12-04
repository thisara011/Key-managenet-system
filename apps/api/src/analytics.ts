export type AnalyticsPeriod = 'daily' | 'weekly' | 'monthly';

type Location = { id: string; name: string };
export type AnalyticsHandover = {
  status: string;
  initiatedAt: Date;
  durationSeconds: number | null;
  key: { id: string; keyCode: string; name: string; branch: Location; department: Location };
};
export type AnalyticsCustody = { custodian: { id: string; fullName: string; staffNumber: string } | null };

const COLOMBO_OFFSET_MS = 330 * 60_000;
const LIMIT = 5_000;

function bucketStart(date: Date, period: AnalyticsPeriod): Date {
  const local = new Date(date.getTime() + COLOMBO_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  if (period === 'weekly') local.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7));
  if (period === 'monthly') local.setUTCDate(1);
  return local;
}

function shiftBucket(date: Date, period: AnalyticsPeriod, steps: number): Date {
  const result = new Date(date);
  if (period === 'monthly') result.setUTCMonth(result.getUTCMonth() + steps);
  else result.setUTCDate(result.getUTCDate() + steps * (period === 'weekly' ? 7 : 1));
  return result;
}

function bucketLabel(date: Date, period: AnalyticsPeriod): string {
  const iso = date.toISOString().slice(0, 10);
  return period === 'monthly' ? iso.slice(0, 7) : iso;
}

export function analyticsWindow(period: AnalyticsPeriod, now = new Date()) {
  const count = period === 'daily' ? 30 : 12;
  const current = bucketStart(now, period);
  const buckets = Array.from({ length: count }, (_, index) => bucketLabel(shiftBucket(current, period, index - count + 1), period));
  const firstLocal = shiftBucket(current, period, 1 - count);
  return { startUtc: new Date(firstLocal.getTime() - COLOMBO_OFFSET_MS), buckets };
}

function ranked<T extends { count: number; name: string }>(items: Map<string, T>, limit: number) {
  return [...items.values()].sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)).slice(0, limit);
}

export function summarizeAnalytics(period: AnalyticsPeriod, handovers: AnalyticsHandover[], custody: AnalyticsCustody[], now = new Date()) {
  const window = analyticsWindow(period, now);
  const trend = window.buckets.map((bucket) => ({ bucket, completed: 0, expired: 0 }));
  const trendByBucket = new Map(trend.map((item) => [item.bucket, item]));
  const branches = new Map<string, { id: string; name: string; count: number }>();
  const departments = new Map<string, { id: string; name: string; count: number }>();
  const keys = new Map<string, { id: string; name: string; keyCode: string; count: number }>();
  const employees = new Map<string, { id: string; name: string; staffNumber: string; count: number }>();
  let completed = 0;
  let expired = 0;
  let durationTotal = 0;
  let durationCount = 0;

  for (const item of handovers.slice(0, LIMIT)) {
    const point = trendByBucket.get(bucketLabel(bucketStart(item.initiatedAt, period), period));
    if (!point) continue;
    if (item.status === 'EXPIRED') { point.expired++; expired++; continue; }
    if (item.status !== 'COMPLETED') continue;
    point.completed++;
    completed++;
    if (item.durationSeconds !== null) { durationTotal += item.durationSeconds; durationCount++; }
    const branch = branches.get(item.key.branch.id) ?? { id: item.key.branch.id, name: item.key.branch.name, count: 0 };
    branch.count++; branches.set(branch.id, branch);
    const department = departments.get(item.key.department.id) ?? { id: item.key.department.id, name: item.key.department.name, count: 0 };
    department.count++; departments.set(department.id, department);
    const key = keys.get(item.key.id) ?? { id: item.key.id, keyCode: item.key.keyCode, name: item.key.name, count: 0 };
    key.count++; keys.set(key.id, key);
  }
  for (const item of custody.slice(0, LIMIT)) {
    if (!item.custodian) continue;
    const employee = employees.get(item.custodian.id) ?? { id: item.custodian.id, name: item.custodian.fullName, staffNumber: item.custodian.staffNumber, count: 0 };
    employee.count++; employees.set(employee.id, employee);
  }

  return {
    period,
    from: window.startUtc.toISOString(),
    generatedAt: now.toISOString(),
    truncated: handovers.length > LIMIT || custody.length > LIMIT,
    totals: { completed, expired, averageDurationSeconds: durationCount ? Math.round(durationTotal / durationCount) : 0, currentCustody: Math.min(custody.length, LIMIT) },
    trend,
    branches: ranked(branches, 10),
    departments: ranked(departments, 10),
    keys: ranked(keys, 10),
    employees: ranked(employees, 10),
  };
}
