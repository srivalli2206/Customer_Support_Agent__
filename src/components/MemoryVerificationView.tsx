import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { MemoryOperationLog } from '../types/supportmind';
import { StatusIndicator, formatUtcTimestamp } from './StatusLabel';

interface VerificationPayload {
  summary: {
    retainSuccess: number;
    retainFailed: number;
    recallSuccess: number;
    recallFailed: number;
    reflectSuccess: number;
    reflectFailed: number;
    avgMemoriesPerRecall: number;
    failedSolutionsAvoidedCount: number;
    recurringIssuesCount: number;
  };
  logs: MemoryOperationLog[];
  isolationTests: MemoryOperationLog[];
}

export function MemoryVerificationView() {
  const [data, setData] = useState<VerificationPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [testingIsolation, setTestingIsolation] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [isolationBanner, setIsolationBanner] = useState<{
    passed: boolean;
    details: Record<string, unknown>;
  } | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadVerification = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<VerificationPayload>('/api/admin/memory-verification');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load verification logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVerification();
  }, [loadVerification]);

  async function runIsolationTest() {
    setTestingIsolation(true);
    setError(null);
    try {
      const res = await apiRequest<{ passed: boolean; details: Record<string, unknown> }>(
        '/api/admin/memory-verification/isolation-test',
        { method: 'POST' }
      );
      setIsolationBanner(res);
      await loadVerification();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Isolation test failed.');
    } finally {
      setTestingIsolation(false);
    }
  }

  async function handleResetDemo() {
    setResettingDemo(true);
    setResetNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; resetCustomer: string }>(
        '/api/admin/demo/reset',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setResetNotice(
        `SQLite sessions, tickets, attempts, and escalations cleared for ${res.resetCustomer}.`
      );
      await loadVerification();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset demo records.');
    } finally {
      setResettingDemo(false);
    }
  }

  if (loading && !data) {
    return <div className="h-64 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-sky-700 mb-1">Admin-Only Audit Console</p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Memory Verification Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Real Hindsight retain, recall, reflect, and customer isolation audit logs with actual
            latencies and error reporting.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={resettingDemo}
            onClick={handleResetDemo}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{resettingDemo ? 'Resetting...' : 'Reset Demo SQLite Data'}</span>
          </button>
          <button
            type="button"
            disabled={testingIsolation}
            onClick={runIsolationTest}
            className="px-4 py-2 text-xs font-medium text-white bg-[#0B192C] hover:bg-slate-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{testingIsolation ? 'Verifying...' : 'Run C101 / C102 Isolation Test'}</span>
          </button>
          <button
            type="button"
            onClick={loadVerification}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            aria-label="Refresh logs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {resetNotice && (
        <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-900">
          {resetNotice}
        </div>
      )}

      {isolationBanner && (
        <div
          className={`p-4 rounded-xl border text-xs space-y-2 ${
            isolationBanner.passed
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Customer Isolation Test:{' '}
              {isolationBanner.passed ? 'PASSED — Zero Cross-Customer Leakage' : 'FAILED'}
            </span>
          </div>
          <pre className="font-mono text-[11px] bg-white/80 p-3 rounded border border-slate-200 overflow-x-auto text-slate-800">
            {JSON.stringify(isolationBanner.details, null, 2)}
          </pre>
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <p className="text-xs text-slate-500">Hindsight Retain Ops</p>
              <p className="text-xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                {data.summary.retainSuccess} ok /{' '}
                <span className="text-red-700">{data.summary.retainFailed} failed</span>
              </p>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <p className="text-xs text-slate-500">Hindsight Recall Ops</p>
              <p className="text-xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                {data.summary.recallSuccess} ok /{' '}
                <span className="text-red-700">{data.summary.recallFailed} failed</span>
              </p>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <p className="text-xs text-slate-500">Avg Memories / Recall</p>
              <p className="text-xl font-bold text-sky-700 mt-1 font-mono tabular-nums">
                {data.summary.avgMemoriesPerRecall}
              </p>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <p className="text-xs text-slate-500">Failed Solutions Avoided</p>
              <p className="text-xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
                {data.summary.failedSolutionsAvoidedCount}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {data.summary.recurringIssuesCount} recurring issues tracked
              </p>
            </div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Real Hindsight Operation Ledger ({data.logs.length})
              </h2>
              <span className="text-xs text-slate-500">
                Reflect ops: {data.summary.reflectSuccess} ok / {data.summary.reflectFailed} failed
              </span>
            </div>

            {data.logs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No Hindsight operations logged yet. Run a support chat or isolation test to see
                live records.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Operation</th>
                      <th className="px-4 py-3 font-medium">Customer / Bank</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Items</th>
                      <th className="px-4 py-3 font-medium text-right">Latency</th>
                      <th className="px-4 py-3 font-medium">Details / Error</th>
                      <th className="px-4 py-3 font-medium text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.logs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono font-semibold text-slate-800 uppercase">
                          {log.operation_type}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600">
                          <div>{log.customer_id || '—'}</div>
                          <div className="text-[11px] text-slate-400">{log.bank_id || ''}</div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusIndicator status={log.status} />
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {log.memories_count}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                          {log.duration_ms}ms
                        </td>
                        <td className="px-4 py-3 max-w-xs truncate text-slate-600">
                          {log.error_message || log.details_json || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                          {formatUtcTimestamp(log.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
