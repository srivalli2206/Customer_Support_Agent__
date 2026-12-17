import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Brain,
  MessageSquarePlus,
  Package,
  Ticket,
  User,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AppPage,
  ChatSessionRecord,
  CustomerProduct,
  CustomerProfile,
  MemoryOperationLog,
  TicketRecord,
  TroubleshootingAttempt,
} from '../types/supportmind';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

interface DashboardResponse {
  customer: CustomerProfile;
  products: CustomerProduct[];
  tickets: TicketRecord[];
  sessions: ChatSessionRecord[];
  attempts: TroubleshootingAttempt[];
  recentMemoryLogs: MemoryOperationLog[];
  bankId: string;
}

export function CustomerDashboardView({
  onNavigate,
}: {
  onNavigate: (page: AppPage) => void;
}) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<DashboardResponse>('/api/customer/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-24 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center gap-2.5">
        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
        <span>{error || 'Dashboard data unavailable.'}</span>
      </div>
    );
  }

  const openTickets = data.tickets.filter((t) => t.status !== 'Resolved').length;
  const resolvedTickets = data.tickets.filter((t) => t.status === 'Resolved').length;
  const failedStepsCount = data.attempts.filter((a) => a.status === 'failed').length;
  const prefs = (() => {
    try {
      return JSON.parse(data.customer.preferences_json || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  })();

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <span className="font-mono font-semibold text-sky-700">{data.customer.id}</span>
            <span aria-hidden="true">·</span>
            <span>{data.customer.tier}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{data.bankId}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Welcome back, {data.customer.name}
          </h1>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('memory')}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            Inspect Hindsight Memory
          </button>
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>Open Support Chat</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs font-medium text-slate-500">Purchased Products</p>
          <p className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {data.products.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Active warranty tracking</p>
        </div>
        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs font-medium text-slate-500">Active / Unresolved Issues</p>
          <p className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {openTickets}
          </p>
          <p className="text-xs text-slate-500 mt-1">Tracked across conversations</p>
        </div>
        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs font-medium text-slate-500">Resolved Tickets</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {resolvedTickets}
          </p>
          <p className="text-xs text-slate-500 mt-1">Confirmed solutions retained</p>
        </div>
        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <p className="text-xs font-medium text-slate-500">Failed Steps Remembered</p>
          <p className="text-2xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
            {failedStepsCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Excluded from future suggestions</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">Purchased Products</h2>
            </div>
            <span className="text-xs text-slate-500">
              {data.customer.is_demo ? 'Demo Sample Order Records' : 'Customer Orders'}
            </span>
          </div>
          {data.products.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No product orders on file yet. Mention your product in Support Chat to begin.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.products.map((prod) => (
                <div
                  key={prod.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-900">{prod.product_name}</p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">
                      {prod.sku} · {prod.order_number} · Purchased {prod.purchased_at}
                    </p>
                  </div>
                  <div className="text-xs text-slate-600 font-medium whitespace-nowrap">
                    {prod.warranty_status}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <User className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">Customer Profile & Preferences</h2>
          </div>
          <div className="p-5 space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Email</span>
              <span className="text-slate-900 font-medium">{data.customer.email}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Hindsight Memory Bank</span>
              <span className="font-mono text-xs text-sky-700">{data.bankId}</span>
            </div>
            {Object.entries(prefs).map(([key, val]) => (
              <div key={key} className="flex justify-between gap-4">
                <span className="text-slate-500 capitalize">
                  {key.replace(/([A-Z])/g, ' $1').trim()}
                </span>
                <span className="text-slate-900 text-right">{val}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Ticket className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">Recent Support Tickets</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tickets')}
              className="text-xs font-medium text-sky-700 hover:text-sky-800"
            >
              View All
            </button>
          </div>
          {data.tickets.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">No support tickets logged yet.</p>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="mt-3 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                Start First Conversation
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.tickets.slice(0, 5).map((t) => (
                <div
                  key={t.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-700">{t.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.product_name}</span>
                      {t.recurrence_count > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 font-medium">
                            Recurring ({t.recurrence_count}x)
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-medium text-slate-900 truncate mt-0.5">{t.subject}</p>
                  </div>
                  <StatusIndicator status={t.status} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">Recent Hindsight Activity</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('memory')}
              className="text-xs font-medium text-sky-700 hover:text-sky-800"
            >
              Explorer
            </button>
          </div>
          {data.recentMemoryLogs.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No Hindsight recall or retain calls recorded for this customer yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentMemoryLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-800 uppercase">
                        {log.operation_type}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {log.memories_count} items
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {log.duration_ms}ms
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {log.error_message || formatUtcTimestamp(log.created_at)}
                    </p>
                  </div>
                  <StatusIndicator status={log.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
