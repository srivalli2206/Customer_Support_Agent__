import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Database,
  Package,
  RefreshCw,
  Search,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AuthSession,
  CustomerProduct,
  CustomerProfile,
  EscalationRecord,
  MemoryOperationLog,
  RecalledMemoryItem,
  TicketRecord,
  TroubleshootingAttempt,
} from '../types/supportmind';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

interface MemoryExplorerResponse {
  customer: CustomerProfile;
  bankId: string;
  hindsight: {
    list: {
      ok: boolean;
      bankId: string;
      items: Array<{
        id: string;
        text: string;
        factType: string;
        context?: string | null;
        createdAt?: string | null;
      }>;
      total: number;
      durationMs: number;
      error?: string;
    };
    recall: {
      ok: boolean;
      results: RecalledMemoryItem[];
      durationMs: number;
      error?: string;
    } | null;
    reflect: {
      ok: boolean;
      text: string;
      basedOnCount: number;
      durationMs: number;
      error?: string;
    } | null;
  };
  sqlite: {
    tickets: TicketRecord[];
    attempts: TroubleshootingAttempt[];
    escalations: EscalationRecord[];
  };
  sampleCatalog: CustomerProduct[];
  memoryLogs: MemoryOperationLog[];
}

export function MemoryExplorerView({ session }: { session: AuthSession }) {
  const [targetCustomerId, setTargetCustomerId] = useState(session.customerId || 'C101');
  const [adminCustomers, setAdminCustomers] = useState<Array<{ id: string; name: string }>>([]);
  const [queryText, setQueryText] = useState('');
  const [data, setData] = useState<MemoryExplorerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session.role === 'admin') {
      apiRequest<{ customers: Array<{ id: string; name: string }> }>('/api/admin/customers')
        .then((res) => setAdminCustomers(res.customers))
        .catch(() => {});
    }
  }, [session.role]);

  const loadMemories = useCallback(async (cid: string, q?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = q && q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await apiRequest<MemoryExplorerResponse>(
        `/api/customers/${encodeURIComponent(cid)}/memories${qs}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load customer memories.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMemories(targetCustomerId);
  }, [targetCustomerId, loadMemories]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    loadMemories(targetCustomerId, queryText);
  }

  const failedSteps = data?.sqlite.attempts.filter((a) => a.status === 'failed') || [];
  const succeededSteps = data?.sqlite.attempts.filter((a) => a.status === 'succeeded') || [];
  const unresolvedTickets =
    data?.sqlite.tickets.filter((t) => t.status === 'Unresolved' || t.status === 'Escalated') || [];

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-sky-700 mb-1">
            Isolated Bank · {data?.bankId || `supportmind-customer-${targetCustomerId}`}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Hindsight Memory Explorer
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Inspect live memories retrieved from Hindsight Cloud separately from structured SQLite
            records and demo catalog data.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {session.role === 'admin' && adminCustomers.length > 0 && (
            <select
              aria-label="Select Customer"
              value={targetCustomerId}
              onChange={(e) => setTargetCustomerId(e.target.value)}
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
            >
              {adminCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} — {c.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => loadMemories(targetCustomerId, queryText)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Memories</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Run live Hindsight RECALL + REFLECT query (e.g. laptop overheating)..."
            className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2.5 text-xs font-medium text-white bg-[#0B192C] hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          Run Recall & Reflect
        </button>
      </form>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="h-64 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
      ) : data ? (
        <div className="space-y-8">
          {/* Source 1: Hindsight Cloud Memories */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-sky-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  1. Live Memories Retrieved from Hindsight Cloud
                </h2>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <StatusIndicator status={data.hindsight.list.ok ? 'available' : 'unavailable'} />
                <span className="font-mono text-slate-500 tabular-nums">
                  {data.hindsight.list.durationMs}ms · {data.hindsight.list.total} units
                </span>
              </div>
            </div>

            {!data.hindsight.list.ok ? (
              <div className="p-5 bg-amber-50/70 text-sm text-amber-900 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">Hindsight Cloud Retrieval Failed</p>
                  <p className="text-xs text-amber-800 mt-1">
                    {data.hindsight.list.error || 'Unable to connect to Hindsight API.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-5 space-y-5">
                {data.hindsight.reflect && (
                  <div className="p-4 rounded-lg bg-sky-50/60 border border-sky-200 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-sky-900">
                        Hindsight REFLECT Pattern Synthesis
                      </span>
                      <span className="font-mono text-sky-700 tabular-nums">
                        {data.hindsight.reflect.ok
                          ? `${data.hindsight.reflect.basedOnCount} facts · ${data.hindsight.reflect.durationMs}ms`
                          : 'Failed'}
                      </span>
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed">
                      {data.hindsight.reflect.ok
                        ? data.hindsight.reflect.text
                        : data.hindsight.reflect.error}
                    </p>
                  </div>
                )}

                {data.hindsight.recall && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        Live Recall Matches ({data.hindsight.recall.results.length})
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {data.hindsight.recall.durationMs}ms
                      </span>
                    </div>
                    {data.hindsight.recall.results.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No Hindsight memories matched that recall query.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                        {data.hindsight.recall.results.map((item) => (
                          <div key={item.id} className="p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between text-slate-500 font-mono">
                              <span>
                                [{item.type}] {item.id}
                              </span>
                              <span>{item.context || 'Support memory'}</span>
                            </div>
                            <p className="text-sm text-slate-900">{item.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <h3 className="text-xs font-semibold text-slate-700 mb-2">
                    Stored Memory Units in Hindsight Bank ({data.hindsight.list.items.length})
                  </h3>
                  {data.hindsight.list.items.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      This customer&apos;s Hindsight memory bank has no stored memory units yet.
                      Start a support chat to retain experiences.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {data.hindsight.list.items.map((unit) => (
                        <div key={unit.id} className="p-3.5 text-xs space-y-1">
                          <div className="flex items-center justify-between text-slate-500 font-mono">
                            <span>
                              {unit.factType} · {unit.id}
                            </span>
                            <span>{formatUtcTimestamp(unit.createdAt)}</span>
                          </div>
                          <p className="text-sm text-slate-900">{unit.text}</p>
                          {unit.context && (
                            <p className="text-xs text-slate-500">Context: {unit.context}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Source 2: Structured SQLite Records */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-slate-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  2. Structured Records Stored in SQLite
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Customer {data.customer.id} · {data.sqlite.tickets.length} tickets ·{' '}
                {data.sqlite.attempts.length} attempts
              </span>
            </div>

            <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <h3 className="text-xs font-semibold text-red-700 mb-2">
                  Failed Troubleshooting ({failedSteps.length})
                </h3>
                {failedSteps.length === 0 ? (
                  <p className="text-xs text-slate-500">No failed troubleshooting steps logged.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {failedSteps.map((a) => (
                      <li key={a.id} className="p-3 rounded-lg border border-red-200 bg-red-50/40 text-xs">
                        <p className="font-semibold text-slate-900">{a.step_title}</p>
                        <p className="text-slate-600 mt-0.5">{a.product_name}</p>
                        <p className="text-slate-500 font-mono mt-1">
                          {formatUtcTimestamp(a.updated_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-emerald-700 mb-2">
                  Successful Troubleshooting ({succeededSteps.length})
                </h3>
                {succeededSteps.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No confirmed successful solutions yet.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {succeededSteps.map((a) => (
                      <li
                        key={a.id}
                        className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/40 text-xs"
                      >
                        <p className="font-semibold text-slate-900">{a.step_title}</p>
                        <p className="text-slate-600 mt-0.5">{a.product_name}</p>
                        <p className="text-slate-500 font-mono mt-1">
                          {formatUtcTimestamp(a.updated_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-amber-700 mb-2">
                  Unresolved & Escalated Issues ({unresolvedTickets.length})
                </h3>
                {unresolvedTickets.length === 0 ? (
                  <p className="text-xs text-slate-500">No unresolved or escalated tickets.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {unresolvedTickets.map((t) => (
                      <li
                        key={t.id}
                        className="p-3 rounded-lg border border-amber-200 bg-amber-50/40 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-800">{t.id}</span>
                          <StatusIndicator status={t.status} />
                        </div>
                        <p className="text-slate-900 font-medium mt-1">{t.product_name}</p>
                        <p className="text-slate-600 truncate">{t.subject}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* Source 3: Demo / Sample Catalog Data */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">
                  3. Order & Product Reference Data
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                {data.customer.is_demo ? 'Seeded Demo Sample Data' : 'Customer Account Data'}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {data.sampleCatalog.map((prod) => (
                <div key={prod.id} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-medium text-slate-900">{prod.product_name}</span>
                    <span className="text-slate-500 ml-2 font-mono">
                      ({prod.sku} · {prod.order_number})
                    </span>
                  </div>
                  <span className="text-slate-500">
                    {prod.is_sample_data ? 'Sample Catalog Record' : 'Live Record'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
