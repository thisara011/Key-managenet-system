import { useEffect, useState } from 'react';
import { useData } from './hooks';
import { Empty, ErrorBox, Loading, PageHead, Panel } from './ui';

type Period = 'daily' | 'weekly' | 'monthly';
type RankedItem = { id: string; name: string; count: number; keyCode?: string; staffNumber?: string };
type AnalyticsResponse = {
  period: Period;
  from: string;
  generatedAt: string;
  truncated: boolean;
  totals: { completed: number; expired: number; averageDurationSeconds: number; currentCustody: number };
  trend: { bucket: string; completed: number; expired: number }[];
  branches: RankedItem[];
  departments: RankedItem[];
  keys: RankedItem[];
  employees: RankedItem[];
};

function Breakdown({ title, subtitle, rows }: { title: string; subtitle: string; rows: RankedItem[] }) {
  const max = Math.max(1, ...rows.map((item) => item.count));
  return <Panel title={title} subtitle={subtitle}>
    {rows.length ? <div className="analytics-breakdown">{rows.map((item) => <div className="analytics-breakdown-row" key={item.id}>
      <div><strong>{item.name}</strong>{(item.keyCode || item.staffNumber) && <small>{item.keyCode || item.staffNumber}</small>}</div>
      <span className="analytics-breakdown-track"><span style={{ width: `${item.count / max * 100}%` }} /></span>
      <b>{item.count}</b>
    </div>)}</div> : <Empty title="No matching activity" />}
  </Panel>;
}

export function AnalyticsPage() {
  const [period, setPeriod] = useState<Period>('weekly');
  const response = useData<AnalyticsResponse>(`/admin/analytics?period=${period}`);
  useEffect(() => { const timer = window.setInterval(() => { void response.reload(); }, 60_000); return () => window.clearInterval(timer); }, [response.reload]);
  const data = response.data?.period === period ? response.data : null;
  const max = Math.max(1, ...(data?.trend || []).map((item) => Math.max(item.completed, item.expired)));
  const average = data?.totals.averageDurationSeconds ?? 0;
  const averageLabel = `${Math.floor(average / 60)}m ${String(average % 60).padStart(2, '0')}s`;

  return <>
    <PageHead eyebrow="CUSTODY ANALYTICS" title="Movement trends" description="Review completed and expired handovers, key movements, and current custody." />
    <Panel>
      <div className="analytics-toolbar"><div><strong>Analysis period</strong><small>Times grouped in Sri Lanka time</small></div><select aria-label="Analysis period" value={period} onChange={(event) => setPeriod(event.target.value as Period)}><option value="daily">Daily · 30 days</option><option value="weekly">Weekly · 12 weeks</option><option value="monthly">Monthly · 12 months</option></select></div>
      {response.error && <ErrorBox message={response.error} onRetry={response.reload} />}
      {response.loading && !data ? <Loading label="Loading analytics" /> : data && <>
        {data.truncated && <div className="analytics-warning">This view reached its 5,000-record limit. Use filtered reports for a complete record set.</div>}
        <div className="analytics-metrics">
          <div><span>Completed</span><strong>{data.totals.completed.toLocaleString()}</strong></div>
          <div><span>Expired</span><strong>{data.totals.expired.toLocaleString()}</strong></div>
          <div><span>Average takeover</span><strong>{averageLabel}</strong></div>
          <div><span>Keys in custody</span><strong>{data.totals.currentCustody.toLocaleString()}</strong></div>
        </div>
        <div className="analytics-chart-title"><h3>Handover outcomes</h3><div><span><i className="legend-complete" /> Completed</span><span><i className="legend-expired" /> Expired</span></div></div>
        <div className="analytics-chart" role="img" aria-label={`${period} completed and expired handovers`}>
          {data.trend.map((item, index) => <div className="analytics-chart-group" key={item.bucket} title={`${item.bucket}: ${item.completed} completed, ${item.expired} expired`}>
            <div className="analytics-chart-bars"><span className="analytics-chart-completed" style={{ height: `${item.completed / max * 100}%` }} /><span className="analytics-chart-expired" style={{ height: `${item.expired / max * 100}%` }} /></div>
            <small>{period === 'daily' && index % 5 !== 0 ? '' : item.bucket.slice(period === 'monthly' ? 2 : 5)}</small>
          </div>)}
        </div>
      </>}
    </Panel>
    {data && <div className="analytics-grid">
      <Breakdown title="Movements by branch" subtitle="Completed handovers in this period" rows={data.branches} />
      <Breakdown title="Movements by department" subtitle="Completed handovers in this period" rows={data.departments} />
      <Breakdown title="Frequently transferred keys" subtitle="Most completed handovers" rows={data.keys} />
      <Breakdown title="Employee custody" subtitle="Current keys held per employee" rows={data.employees} />
    </div>}
  </>;
}
