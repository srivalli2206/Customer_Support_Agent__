import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { EscalationRecord } from '../types/supportmind';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

export function EscalationsView() {
  const [escalations, setEscalations] = useState<EscalationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [assigneeById, setAssigneeById] = useState<Record<string, string>>({});

  const loadEscalations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ escalations: EscalationRecord[] }>('/api/escalations');
      setEscalations(res.escalations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load escalations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEscalations();
  }, [loadEscalations]);

  async function handleUpdateEscalation(
    id: string,
    status: 'Pending Review' | 'In Specialist Queue' | 'Resolved'
  ) {
    try {
      await apiRequest(`/api/escalations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          assignedTo: assigneeById[id] || undefined,
          resolutionNotes: notesById[id] || undefined,
        }),
      });
      await loadEscalations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update escalation.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <p className="text-xs font-mono text-sky-700 mb-1">Admin Operations</p>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Human Escalation Management
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Review issues automatically escalated after repeated failed troubleshooting or hardware
          safety risks, complete with attempted solutions and customer history.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="h-56 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
      ) : escalations.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 bg-white text-center space-y-2">
          <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">No Active Escalations</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Issues automatically escalate here when a customer confirms 2 or more failed
            troubleshooting attempts or reports a hardware safety hazard.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {escalations.map((esc) => {
            const attempts = (() => {
              try {
                return JSON.parse(esc.attempted_solutions_json || '[]') as Array<{
                  step_title: string;
                  status: string;
                  customer_feedback?: string;
                }>;
              } catch {
                return [];
              }
            })();

            return (
              <div
                key={esc.id}
                className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                      <ShieldAlert className="w-4 h-4 text-red-600" />
                      <span className="font-semibold text-slate-800">{esc.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>Ticket {esc.ticket_id}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {esc.customer_id} ({esc.customer_name})
                      </span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-900 mt-1">
                      {esc.issue_summary}
                    </h2>
                    <p className="text-xs text-red-700 mt-1">Escalation Reason: {esc.reason}</p>
                  </div>
                  <div className="text-right">
                    <StatusIndicator status={esc.status} />
                    <p className="text-xs font-mono text-slate-400 mt-1">
                      {formatUtcTimestamp(esc.created_at)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800 mb-2">
                      Previous Attempted Solutions ({attempts.length})
                    </p>
                    <ul className="space-y-2">
                      {attempts.map((a, idx) => (
                        <li
                          key={idx}
                          className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="font-medium text-slate-900">{a.step_title}</p>
                            {a.customer_feedback && (
                              <p className="text-slate-500 mt-0.5">{a.customer_feedback}</p>
                            )}
                          </div>
                          <StatusIndicator status={a.status} />
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <p className="font-semibold text-slate-800 mb-1">Customer History Context</p>
                      <p className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 leading-relaxed">
                        {esc.customer_history_summary || 'No prior tickets.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        placeholder={esc.assigned_to || 'Assign specialist name...'}
                        value={assigneeById[esc.id] ?? esc.assigned_to ?? ''}
                        onChange={(e) =>
                          setAssigneeById((prev) => ({ ...prev, [esc.id]: e.target.value }))
                        }
                        className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        placeholder={esc.resolution_notes || 'Specialist resolution notes...'}
                        value={notesById[esc.id] ?? esc.resolution_notes ?? ''}
                        onChange={(e) =>
                          setNotesById((prev) => ({ ...prev, [esc.id]: e.target.value }))
                        }
                        className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleUpdateEscalation(esc.id, 'In Specialist Queue')}
                        className="px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100"
                      >
                        Assign to Specialist Queue
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateEscalation(esc.id, 'Resolved')}
                        className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                      >
                        Mark Resolved
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
