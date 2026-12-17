import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthSession, TicketRecord } from '../types/supportmind';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

const TICKET_STATUSES = ['All', 'New', 'In Progress', 'Resolved', 'Unresolved', 'Escalated'] as const;

export function IssueTrackingView({ session }: { session: AuthSession }) {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'All') params.set('status', statusFilter);
      if (search.trim()) params.set('q', search.trim());
      const res = await apiRequest<{ tickets: TicketRecord[] }>(
        `/api/tickets?${params.toString()}`
      );
      setTickets(res.tickets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tickets.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  async function handleStatusChange(ticketId: string, nextStatus: string) {
    try {
      await apiRequest(`/api/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update ticket status.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-sky-700 mb-1">
            {session.role === 'admin' ? 'Operations Queue' : `Customer ${session.customerId}`}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Smart Issue Tracking</h1>
          <p className="text-sm text-slate-500 mt-1">
            Track support tickets, recurring complaints, prior troubleshooting attempts, and
            remembered context.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by ID, customer, product..."
            className="w-full pl-9 pr-3.5 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {TICKET_STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              statusFilter === st
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="h-56 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
      ) : tickets.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 bg-white text-center text-sm text-slate-500">
          No support tickets match the selected filter.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="divide-y divide-slate-200">
            {tickets.map((t) => {
              const isOpen = expandedId === t.id;
              return (
                <div key={t.id} className="bg-white">
                  <div className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/60">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">{t.id}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{t.customer_id}</span>
                        {t.customer_name && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{t.customer_name}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{t.product_name}</span>
                        {t.recurrence_count > 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-amber-700">
                              Recurring ({t.recurrence_count}x)
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{t.subject}</p>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      {session.role === 'admin' ? (
                        <select
                          aria-label={`Status for ${t.id}`}
                          value={t.status}
                          onChange={(e) => handleStatusChange(t.id, e.target.value)}
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
                        >
                          {TICKET_STATUSES.filter((s) => s !== 'All').map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <StatusIndicator status={t.status} />
                      )}

                      <span className="font-mono text-xs text-slate-400 tabular-nums hidden sm:inline">
                        {formatUtcTimestamp(t.updated_at)}
                      </span>

                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : t.id)}
                        className="text-xs font-medium text-sky-700 hover:text-sky-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <span>{isOpen ? 'Hide Details' : 'Attempts & Memory'}</span>
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-2 bg-slate-50/70 border-t border-slate-100 space-y-4">
                      {t.memory_summary && (
                        <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs">
                          <p className="font-semibold text-slate-800 mb-1">
                            Hindsight Memory Context
                          </p>
                          <p className="text-slate-600 leading-relaxed">{t.memory_summary}</p>
                        </div>
                      )}

                      <div>
                        <p className="text-xs font-semibold text-slate-800 mb-2">
                          Troubleshooting Attempts ({t.attempts?.length || 0})
                        </p>
                        {!t.attempts || t.attempts.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            No troubleshooting attempts recorded for this ticket yet.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {t.attempts.map((a) => (
                              <div
                                key={a.id}
                                className="p-3 rounded-lg bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <p className="font-semibold text-slate-900">{a.step_title}</p>
                                  <p className="text-slate-600 mt-0.5">{a.step_instructions}</p>
                                  {a.customer_feedback && (
                                    <p className="text-slate-500 mt-1">
                                      Feedback: {a.customer_feedback}
                                    </p>
                                  )}
                                </div>
                                <StatusIndicator status={a.status} />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
