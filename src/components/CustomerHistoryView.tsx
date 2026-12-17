import { useEffect, useState } from 'react';
import { AlertCircle, History, MessageSquare, Wrench } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AuthSession,
  ChatSessionRecord,
  TicketRecord,
  TroubleshootingAttempt,
} from '../types/supportmind';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

export function CustomerHistoryView({ session }: { session: AuthSession }) {
  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiRequest<{ sessions: ChatSessionRecord[] }>('/api/chat/sessions'),
      apiRequest<{ tickets: TicketRecord[] }>('/api/tickets'),
    ])
      .then(([sRes, tRes]) => {
        if (!active) return;
        setSessions(sRes.sessions);
        setTickets(tRes.tickets);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.customerId]);

  if (loading) {
    return <div className="h-64 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />;
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  const allAttempts: TroubleshootingAttempt[] = tickets.flatMap((t) => t.attempts || []);

  return (
    <div className="space-y-8">
      <div className="pb-5 border-b border-slate-200">
        <p className="text-xs font-mono text-sky-700 mb-1">
          {session.role === 'admin' ? 'All Customers (Admin View)' : `Customer ${session.customerId}`}
        </p>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Support Interaction History
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Chronological timeline of support conversations, ticket outcomes, and troubleshooting
          attempts.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              Conversation Sessions ({sessions.length})
            </h2>
          </div>
          {sessions.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No conversation sessions recorded yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {sessions.map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{s.title}</p>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      {s.id} · {s.customer_id} · {formatUtcTimestamp(s.created_at)}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-600 capitalize whitespace-nowrap">
                    {s.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <Wrench className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              Troubleshooting Timeline ({allAttempts.length})
            </h2>
          </div>
          {allAttempts.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No troubleshooting attempts recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {allAttempts.map((att) => (
                <div key={att.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-900">{att.step_title}</span>
                    <StatusIndicator status={att.status} />
                  </div>
                  <p className="text-xs text-slate-600">{att.step_instructions}</p>
                  <p className="text-xs text-slate-400 font-mono">
                    {att.product_name} · {att.ticket_id} · {formatUtcTimestamp(att.updated_at)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-semibold text-slate-900">Ticket History ({tickets.length})</h2>
        </div>
        {tickets.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No support tickets found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Ticket ID</th>
                  <th className="px-5 py-3 font-medium">Product</th>
                  <th className="px-5 py-3 font-medium">Subject</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tickets.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-mono text-xs text-slate-700">{t.id}</td>
                    <td className="px-5 py-3 text-slate-900">{t.product_name}</td>
                    <td className="px-5 py-3 text-slate-600 max-w-md truncate">{t.subject}</td>
                    <td className="px-5 py-3">
                      <StatusIndicator status={t.status} />
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                      {formatUtcTimestamp(t.updated_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
