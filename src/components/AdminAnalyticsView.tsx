import { useEffect, useState } from 'react';
import { AlertCircle, BarChart3, TrendingUp } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

interface AnalyticsPayload {
  kpis: {
    totalCustomers: number;
    totalTickets: number;
    resolvedTickets: number;
    unresolvedTickets: number;
    escalatedTickets: number;
    repeatedComplaints: number;
  };
  recurringProducts: Array<{
    product_name: string;
    issue_category: string;
    ticket_count: number;
    max_recurrence: number;
  }>;
  failedSolutions: Array<{
    step_title: string;
    product_name: string;
    failure_count: number;
  }>;
  attemptOutcomes: Array<{ status: string; count: number }>;
  ticketStatusBreakdown: Array<{ status: string; count: number }>;
  recentTickets: Array<{
    id: string;
    customer_id: string;
    customer_name: string;
    product_name: string;
    subject: string;
    status: string;
    updated_at: string;
  }>;
}

export function AdminAnalyticsView() {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<AnalyticsPayload>('/api/admin/analytics')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load analytics.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-64 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />;
  }

  if (error || !data) {
    return (
      <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{error || 'Analytics unavailable.'}</span>
      </div>
    );
  }

  const maxProductCount = Math.max(1, ...data.recurringProducts.map((p) => p.ticket_count));
  const maxFailCount = Math.max(1, ...data.failedSolutions.map((f) => f.failure_count));
  const totalAttempts = Math.max(
    1,
    data.attemptOutcomes.reduce((sum, item) => sum + item.count, 0)
  );

  return (
    <div className="space-y-8">
      <div className="pb-5 border-b border-slate-200">
        <p className="text-xs font-mono text-sky-700 mb-1">Live SQLite Business Intelligence</p>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Admin & Business Impact Analytics
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Computed directly from live SQLite customer, ticket, and troubleshooting outcome records.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs text-slate-500">Total Customers</p>
          <p className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {data.kpis.totalCustomers}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs text-slate-500">Total Tickets</p>
          <p className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {data.kpis.totalTickets}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs text-slate-500">Resolved</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {data.kpis.resolvedTickets}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs text-slate-500">Unresolved / Active</p>
          <p className="text-2xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
            {data.kpis.unresolvedTickets}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs text-slate-500">Escalated</p>
          <p className="text-2xl font-bold text-red-700 mt-1 font-mono tabular-nums">
            {data.kpis.escalatedTickets}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs text-slate-500">Repeated Complaints</p>
          <p className="text-2xl font-bold text-sky-700 mt-1 font-mono tabular-nums">
            {data.kpis.repeatedComplaints}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">Recurring Product Problems</h2>
          </div>
          {data.recurringProducts.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              No ticket data yet. Start customer conversations to populate product insights.
            </p>
          ) : (
            <div className="space-y-3">
              {data.recurringProducts.map((p, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {p.product_name} · {p.issue_category}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {p.ticket_count} tickets (max {p.max_recurrence}x)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-sky-600 rounded-full"
                      style={{ width: `${Math.round((p.ticket_count / maxProductCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              Frequently Unsuccessful Troubleshooting Steps
            </h2>
          </div>
          {data.failedSolutions.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              No failed troubleshooting attempts recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {data.failedSolutions.map((f, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 truncate pr-3">
                      {f.step_title} ({f.product_name})
                    </span>
                    <span className="font-mono tabular-nums text-red-700 shrink-0">
                      {f.failure_count} failed
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-red-600 rounded-full"
                      style={{ width: `${Math.round((f.failure_count / maxFailCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Troubleshooting Outcome Distribution
          </h2>
          {data.attemptOutcomes.length === 0 ? (
            <p className="text-sm text-slate-500">No troubleshooting attempts logged yet.</p>
          ) : (
            <div className="space-y-3">
              {data.attemptOutcomes.map((o) => (
                <div key={o.status} className="flex items-center justify-between text-xs">
                  <StatusIndicator status={o.status} />
                  <span className="font-mono tabular-nums text-slate-700">
                    {o.count} ({Math.round((o.count / totalAttempts) * 100)}%)
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-800">
              How Persistent Memory Improves Operations
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              By retaining confirmed failures in Hindsight Cloud and recalling them before every
              subsequent conversation, SupportMind AI stops repeating dead-end instructions, surfaces
              recurring product defects earlier, and routes unresolved hardware problems to human
              specialists with full troubleshooting history intact.
            </p>
          </div>
        </section>

        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Recent Customer Support Activity</h2>
          </div>
          {data.recentTickets.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No recent support tickets.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentTickets.map((t) => (
                <div key={t.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{t.subject}</p>
                    <p className="text-slate-500 font-mono mt-0.5">
                      {t.id} · {t.customer_id} ({t.customer_name}) · {t.product_name}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <StatusIndicator status={t.status} />
                    <span className="font-mono text-slate-400 tabular-nums hidden sm:inline">
                      {formatUtcTimestamp(t.updated_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
