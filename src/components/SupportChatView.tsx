import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AuthSession,
  ChatMessageRecord,
  ChatSessionRecord,
  EscalationRecord,
  RecalledMemoryItem,
  TicketRecord,
  TroubleshootingAttempt,
} from '../types/supportmind';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

interface SessionDetailResponse {
  chatSession: ChatSessionRecord;
  messages: ChatMessageRecord[];
  attempts: TroubleshootingAttempt[];
  ticket: TicketRecord | null;
  escalation: EscalationRecord | null;
}

interface SendMessageResponse {
  customerMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
  ticket: TicketRecord;
  suggestedAttempt: TroubleshootingAttempt | null;
  escalation: EscalationRecord | null;
  memoryTrace: {
    hindsightAvailable: boolean;
    hindsightError?: string;
    recalledMemories: RecalledMemoryItem[];
    reflectionSummary: string | null;
    retainStatus: 'success' | 'failed';
    retainError?: string;
    avoidedFailedSteps: string[];
  };
}

export function SupportChatView({ session }: { session: AuthSession }) {
  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null);
  const [input, setInput] = useState('');
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sending, setSending] = useState(false);
  const [feedbackBusyId, setFeedbackBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastRetainNotice, setLastRetainNotice] = useState<{
    status: 'success' | 'failed';
    message: string;
  } | null>(null);
  const [expandedTraceIds, setExpandedTraceIds] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadSessions = useCallback(async (selectId?: string) => {
    setLoadingSessions(true);
    try {
      const res = await apiRequest<{ sessions: ChatSessionRecord[] }>('/api/chat/sessions');
      setSessions(res.sessions);
      if (selectId) {
        setActiveSessionId(selectId);
      } else if (res.sessions.length > 0) {
        setActiveSessionId((prev) => prev || res.sessions[0].id);
      } else {
        setActiveSessionId(null);
        setDetail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chat sessions.');
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  const loadSessionDetail = useCallback(async (id: string) => {
    try {
      const res = await apiRequest<SessionDetailResponse>(`/api/chat/sessions/${id}/messages`);
      setDetail(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversation.');
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (activeSessionId) {
      loadSessionDetail(activeSessionId);
    }
  }, [activeSessionId, loadSessionDetail]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [detail?.messages.length]);

  async function handleNewSession() {
    setError(null);
    setLastRetainNotice(null);
    try {
      const res = await apiRequest<{ session: ChatSessionRecord }>('/api/chat/sessions', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Support Conversation' }),
      });
      await loadSessions(res.session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start a new conversation.');
    }
  }

  async function handleCloseSession() {
    if (!activeSessionId) return;
    setError(null);
    try {
      await apiRequest(`/api/chat/sessions/${activeSessionId}/close`, {
        method: 'POST',
      });
      await loadSessions(activeSessionId);
      await loadSessionDetail(activeSessionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to close session.');
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || sending) return;
    if (session.role !== 'customer') {
      setError('Sign in as a customer (e.g. C101 or C102) to send support chat messages.');
      return;
    }

    setSending(true);
    setError(null);
    setLastRetainNotice(null);

    try {
      let targetSessionId = activeSessionId;
      if (!targetSessionId || detail?.chatSession.status === 'closed') {
        const created = await apiRequest<{ session: ChatSessionRecord }>('/api/chat/sessions', {
          method: 'POST',
          body: JSON.stringify({ title: 'New Support Conversation' }),
        });
        targetSessionId = created.session.id;
        setActiveSessionId(targetSessionId);
      }

      const res = await apiRequest<SendMessageResponse>(
        `/api/chat/sessions/${targetSessionId}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ content: input.trim() }),
        }
      );

      setInput('');
      setExpandedTraceIds((prev) => ({
        ...prev,
        [res.assistantMessage.id]: true,
      }));
      setLastRetainNotice({
        status: res.memoryTrace.retainStatus,
        message:
          res.memoryTrace.retainStatus === 'success'
            ? 'Complaint and suggested step retained in Hindsight Cloud.'
            : `Hindsight retain failed: ${res.memoryTrace.retainError || 'Unknown error'}`,
      });
      await loadSessions(targetSessionId);
      await loadSessionDetail(targetSessionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process message.');
    } finally {
      setSending(false);
    }
  }

  async function handleFeedback(
    attemptId: string,
    outcome: 'succeeded' | 'failed' | 'attempted'
  ) {
    setFeedbackBusyId(attemptId);
    setError(null);
    try {
      const res = await apiRequest<{
        retainStatus: 'success' | 'failed';
        retainError?: string;
        escalation: EscalationRecord | null;
      }>(`/api/attempts/${attemptId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      });

      setLastRetainNotice({
        status: res.retainStatus,
        message:
          res.retainStatus === 'success'
            ? `Outcome (${outcome}) retained to Hindsight Cloud.`
            : `SQLite updated, but Hindsight retain failed: ${res.retainError || 'Unavailable'}`,
      });
      if (activeSessionId) {
        await loadSessionDetail(activeSessionId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record outcome feedback.');
    } finally {
      setFeedbackBusyId(null);
    }
  }

  if (session.role !== 'customer') {
    return (
      <div className="p-8 rounded-xl border border-slate-200 bg-white text-center space-y-3">
        <p className="text-base font-semibold text-slate-900">
          Customer Support Chat is for Signed-In Customers
        </p>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          You are currently signed in as Support Operations Admin. To demonstrate the customer
          chat experience, sign out and sign in as C101 or C102.
        </p>
      </div>
    );
  }

  const attemptsByMessage = new Map<string, TroubleshootingAttempt>();
  for (const att of detail?.attempts || []) {
    if (att.message_id) {
      attemptsByMessage.set(att.message_id, att);
    }
  }

  const isClosed = detail?.chatSession.status === 'closed';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[calc(100vh-11rem)]">
      <aside className="lg:col-span-4 xl:col-span-3 rounded-xl border border-slate-200 bg-white flex flex-col overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Conversations</h2>
            <p className="text-xs text-slate-500 font-mono">{session.customerId}</p>
          </div>
          <button
            type="button"
            onClick={handleNewSession}
            className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loadingSessions ? (
            <div className="p-4 text-xs text-slate-500">Loading sessions...</div>
          ) : sessions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 space-y-2">
              <p>No conversations yet.</p>
              <p>Click New Chat or send a message below to begin.</p>
            </div>
          ) : (
            sessions.map((s) => {
              const active = s.id === activeSessionId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSessionId(s.id)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    active ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="font-mono text-[11px] text-slate-500">{s.id}</span>
                    <span
                      className={`text-[11px] font-medium ${
                        s.status === 'active' ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {s.status === 'active' ? 'Active' : 'Closed'}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 truncate">{s.title}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {formatUtcTimestamp(s.updated_at)}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <section className="lg:col-span-8 xl:col-span-9 rounded-xl border border-slate-200 bg-white flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{detail?.chatSession.id || 'Ready'}</span>
              {detail?.ticket && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-700">{detail.ticket.id}</span>
                  <span aria-hidden="true">·</span>
                  <StatusIndicator status={detail.ticket.status} />
                </>
              )}
            </div>
            <h1 className="text-sm font-semibold text-slate-900 truncate mt-0.5">
              {detail?.chatSession.title || 'Start a Support Conversation'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 text-slate-700 whitespace-nowrap">
              meta-llama/llama-3.3-70b-instruct
            </span>

            {detail && !isClosed && (
              <button
                type="button"
                onClick={handleCloseSession}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Close Session
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
            <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="flex-1 leading-relaxed break-words">{error}</span>
          </div>
        )}

        {lastRetainNotice && (
          <div
            className={`mx-5 mt-3 px-3.5 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
              lastRetainNotice.status === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <Brain className="w-3.5 h-3.5 shrink-0" />
            <span>{lastRetainNotice.message}</span>
          </div>
        )}

        {detail?.escalation && (
          <div className="mx-5 mt-3 p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
            <div className="text-xs text-red-900">
              <p className="font-semibold">
                Escalated to Human Support Specialist ({detail.escalation.id})
              </p>
              <p className="mt-0.5 text-red-800">{detail.escalation.reason}</p>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!detail || detail.messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
              <Brain className="w-8 h-8 text-sky-600 mb-3" />
              <h3 className="text-base font-semibold text-slate-900">
                SupportMind AI Ready ({session.customerId})
              </h3>
              <p className="text-sm text-slate-500 max-w-md mt-1">
                Describe any issue with your purchased products. Before answering, SupportMind
                queries your isolated Hindsight memory bank so you never have to repeat failed
                troubleshooting steps.
              </p>
              {session.customerId === 'C101' && (
                <button
                  type="button"
                  onClick={() => setInput('My laptop is overheating.')}
                  className="mt-4 px-3.5 py-2 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100 transition-colors"
                >
                  Try Demo Prompt: &ldquo;My laptop is overheating.&rdquo;
                </button>
              )}
            </div>
          ) : (
            detail.messages.map((msg) => {
              const isCustomer = msg.sender === 'customer';
              const attempt = attemptsByMessage.get(msg.id);
              const recalledMemories: RecalledMemoryItem[] = (() => {
                try {
                  return msg.recalled_memories_json ? JSON.parse(msg.recalled_memories_json) : [];
                } catch {
                  return [];
                }
              })();
              const avoidedSteps: string[] = (() => {
                try {
                  return msg.avoided_steps_json ? JSON.parse(msg.avoided_steps_json) : [];
                } catch {
                  return [];
                }
              })();
              const traceOpen = Boolean(expandedTraceIds[msg.id]);

              if (isCustomer) {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-xl bg-[#0B192C] text-white rounded-xl px-4 py-3 text-sm">
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      <p className="text-[11px] text-slate-400 mt-1.5 text-right font-mono">
                        {formatUtcTimestamp(msg.created_at)}
                      </p>
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex flex-col items-start space-y-2.5 max-w-2xl">
                  {msg.memory_status === 'unavailable' && (
                    <div className="w-full p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          Hindsight memory retrieval failed — response generated without remote memory
                        </p>
                        <p className="text-amber-800 mt-0.5">{msg.memory_error}</p>
                      </div>
                    </div>
                  )}

                  <div className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3.5 text-sm text-slate-900">
                    <div className="flex items-center justify-between gap-4 mb-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">SupportMind AI</span>
                      <span className="font-mono">
                        {msg.model_used || 'meta-llama/llama-3.3-70b-instruct'} ·{' '}
                        {formatUtcTimestamp(msg.created_at)}
                      </span>
                    </div>

                    <p className="whitespace-pre-wrap leading-relaxed text-slate-800">{msg.content}</p>

                    {avoidedSteps.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">
                          Avoided previously failed steps:{' '}
                        </span>
                        <span>{avoidedSteps.join(', ')}</span>
                      </div>
                    )}

                    <div className="mt-3 pt-2.5 border-t border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Brain className="w-3.5 h-3.5 text-sky-600" />
                        <span>
                          Hindsight Recall:{' '}
                          <span className="font-mono font-medium text-slate-700">
                            {msg.memory_status === 'available'
                              ? `${recalledMemories.length} memories retrieved`
                              : 'Unavailable'}
                          </span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTraceIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                        }
                        className="text-xs font-medium text-sky-700 hover:text-sky-800 flex items-center gap-1"
                      >
                        <span>{traceOpen ? 'Hide Trace' : 'Inspect Recall'}</span>
                        {traceOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    {traceOpen && (
                      <div className="mt-3 p-3 rounded-lg bg-white border border-slate-200 space-y-2.5 text-xs">
                        {msg.reflection_summary && (
                          <div>
                            <p className="font-semibold text-slate-800 mb-1">
                              Hindsight Reflection Synthesis
                            </p>
                            <p className="text-slate-600 leading-relaxed">{msg.reflection_summary}</p>
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-slate-800 mb-1">
                            Retrieved Memories ({recalledMemories.length})
                          </p>
                          {recalledMemories.length === 0 ? (
                            <p className="text-slate-500">
                              No prior memories matched this query in Hindsight.
                            </p>
                          ) : (
                            <ul className="space-y-1.5">
                              {recalledMemories.map((m) => (
                                <li
                                  key={m.id}
                                  className="p-2 rounded bg-slate-50 border border-slate-100 text-slate-700"
                                >
                                  <span className="font-mono text-[11px] text-sky-700 mr-1.5">
                                    [{m.type}]
                                  </span>
                                  <span>{m.text}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {attempt && (
                    <div className="w-full rounded-xl border border-sky-200 bg-white p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium text-sky-700">
                            Recommended Troubleshooting Step
                          </p>
                          <p className="text-sm font-semibold text-slate-900 mt-0.5">
                            {attempt.step_title}
                          </p>
                        </div>
                        <StatusIndicator status={attempt.status} />
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {attempt.step_instructions}
                      </p>

                      {attempt.status !== 'succeeded' && attempt.status !== 'failed' ? (
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                          <span className="text-xs text-slate-500 mr-1">Did this resolve it?</span>
                          <button
                            type="button"
                            disabled={feedbackBusyId === attempt.id}
                            onClick={() => handleFeedback(attempt.id, 'succeeded')}
                            className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Tried — It Worked</span>
                          </button>
                          <button
                            type="button"
                            disabled={feedbackBusyId === attempt.id}
                            onClick={() => handleFeedback(attempt.id, 'failed')}
                            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Tried — Did Not Work</span>
                          </button>
                          <button
                            type="button"
                            disabled={feedbackBusyId === attempt.id}
                            onClick={() => handleFeedback(attempt.id, 'attempted')}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>Still Testing</span>
                          </button>
                        </div>
                      ) : (
                        <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between">
                          <span>{attempt.customer_feedback}</span>
                          <span className="font-mono text-[11px]">
                            {attempt.retained_to_hindsight ? 'Retained in Hindsight' : 'Pending retain'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSendMessage} className="p-4 border-t border-slate-200 bg-slate-50/50">
          {isClosed ? (
            <div className="flex items-center justify-between gap-4 px-3 py-2 rounded-lg bg-slate-100 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  This session is closed. Start a new conversation to test cross-session Hindsight
                  recall.
                </span>
              </div>
              <button
                type="button"
                onClick={handleNewSession}
                className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg whitespace-nowrap shrink-0"
              >
                Start New Chat
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Describe your product complaint or question..."
                disabled={sending}
                className="flex-1 px-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="px-4 py-2.5 bg-[#0B192C] hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>{sending ? 'Thinking...' : 'Send'}</span>
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
