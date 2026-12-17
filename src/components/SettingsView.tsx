import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Laptop,
  Play,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

interface OpenRouterTestResult {
  configured: boolean;
  reachable: boolean;
  model: string;
  baseUrl: string;
  latencyMs?: number;
  responsePreview?: string;
  geminiFallbackConfigured: boolean;
  error?: string;
}

interface SystemStatusResponse {
  openrouter: {
    configured: boolean;
    model: string;
    baseUrl: string;
    geminiFallbackConfigured?: boolean;
  };
  hindsight: {
    configured: boolean;
    apiUrl: string;
  };
  liveChecks: {
    hindsight: {
      configured: boolean;
      reachable: boolean;
      apiUrl: string;
      apiVersion?: string;
      error?: string;
    };
    openrouter: OpenRouterTestResult;
  } | null;
}

export function SettingsView() {
  const [status, setStatus] = useState<SystemStatusResponse | null>(null);
  const [checkingLive, setCheckingLive] = useState(false);
  const [testingOpenRouter, setTestingOpenRouter] = useState(false);
  const [openRouterTest, setOpenRouterTest] = useState<OpenRouterTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async (live: boolean) => {
    if (live) setCheckingLive(true);
    setError(null);
    try {
      const res = await apiRequest<SystemStatusResponse>(
        `/api/system/status${live ? '?live=true' : ''}`
      );
      setStatus(res);
      if (res.liveChecks?.openrouter) {
        setOpenRouterTest(res.liveChecks.openrouter);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch system status.');
    } finally {
      setCheckingLive(false);
    }
  }, []);

  useEffect(() => {
    loadStatus(false);
  }, [loadStatus]);

  async function runOpenRouterTest() {
    setTestingOpenRouter(true);
    setError(null);
    try {
      const res = await apiRequest<OpenRouterTestResult>('/api/system/test-openrouter', {
        method: 'POST',
      });
      setOpenRouterTest(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OpenRouter connectivity test failed.');
    } finally {
      setTestingOpenRouter(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-sky-700 mb-1">System & Compliance</p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Settings & Project Information
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Verify live OpenRouter Meta Llama and Hindsight Cloud connectivity, review Band AI
            Desktop compliance, and inspect the 60-second judge demonstration script.
          </p>
        </div>

        <button
          type="button"
          disabled={checkingLive}
          onClick={() => loadStatus(true)}
          className="px-4 py-2 text-xs font-medium text-white bg-[#0B192C] hover:bg-slate-800 rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checkingLive ? 'animate-spin' : ''}`} />
          <span>{checkingLive ? 'Testing Connections...' : 'Run Live Connectivity Check'}</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {status && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-sky-600 shrink-0" />
                <h2 className="text-sm font-semibold text-slate-900">Meta Llama Integration</h2>
              </div>
              {status.openrouter.configured ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>OPENROUTER_API_KEY Set</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 whitespace-nowrap">
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Missing OPENROUTER_API_KEY</span>
                </span>
              )}
            </div>

            <div className="text-xs text-slate-600 space-y-1 font-mono">
              <p>Model ID: {status.openrouter.model}</p>
              <p>API Base URL: {status.openrouter.baseUrl}</p>
              <p>Secret Variable: OPENROUTER_API_KEY (server-side only)</p>
            </div>

            <div className="pt-1 flex items-center gap-3">
              <button
                type="button"
                disabled={testingOpenRouter}
                onClick={runOpenRouterTest}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingOpenRouter ? 'animate-spin' : ''}`} />
                <span>
                  {testingOpenRouter ? 'Testing OpenRouter...' : 'Test OpenRouter Connection'}
                </span>
              </button>
            </div>

            {openRouterTest && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  openRouterTest.reachable
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {openRouterTest.reachable ? (
                  <span>
                    Live OpenRouter API verified ({openRouterTest.model} ·{' '}
                    <span className="font-mono">{openRouterTest.latencyMs}ms</span> · response:{' '}
                    <span className="font-mono">&ldquo;{openRouterTest.responsePreview}&rdquo;</span>
                    ).
                  </span>
                ) : (
                  <span>OpenRouter connectivity check failed: {openRouterTest.error}</span>
                )}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-sky-600 shrink-0" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Hindsight by Vectorize Cloud
                </h2>
              </div>
              {status.hindsight.configured ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Key Set</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 whitespace-nowrap">
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Missing HINDSIGHT_API_KEY</span>
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600 space-y-1 font-mono">
              <p>API URL: {status.hindsight.apiUrl}</p>
              <p>Promo Code: MEMHACK1218 (check eligibility in Hindsight Cloud)</p>
            </div>
            {status.liveChecks?.hindsight && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  status.liveChecks.hindsight.reachable
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {status.liveChecks.hindsight.reachable
                  ? `Live Hindsight API verified (v${status.liveChecks.hindsight.apiVersion}).`
                  : `Hindsight check failed: ${status.liveChecks.hindsight.error}`}
              </div>
            )}
          </section>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Laptop className="w-4 h-4 text-slate-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Band AI Desktop Setup & Hackathon Compliance Checklist
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Band AI Desktop is a separate hackathon requirement used by the development team on
            desktop alongside SupportMind AI. SupportMind AI does not claim any runtime software
            integration with Band AI Desktop.
          </p>
          <ul className="space-y-2.5 text-xs text-slate-700">
            <li className="flex items-start gap-2">
              <span className="font-mono text-sky-700 font-semibold">01.</span>
              <span>
                Download and install Band AI Desktop from{' '}
                <span className="font-mono text-slate-900">https://www.band.ai</span> on your
                development workstation.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-mono text-sky-700 font-semibold">02.</span>
              <span>
                Configure <span className="font-mono">OPENROUTER_API_KEY</span>,{' '}
                <span className="font-mono">HINDSIGHT_API_KEY</span>, and{' '}
                <span className="font-mono">HINDSIGHT_API_URL</span> in AI Studio Secrets (or{' '}
                <span className="font-mono">.env</span> locally).
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-mono text-sky-700 font-semibold">03.</span>
              <span>
                Redeem Hindsight Cloud hackathon code <span className="font-mono">MEMHACK1218</span>{' '}
                in Hindsight Cloud if eligible.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-mono text-sky-700 font-semibold">04.</span>
              <span>
                Verify live Hindsight & OpenRouter checks above, then run the C101/C102 Isolation
                Test in Memory Verification.
              </span>
            </li>
          </ul>
        </section>

        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Play className="w-4 h-4 text-slate-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              60-Second Hackathon Judge Demonstration Script
            </h2>
          </div>
          <ol className="space-y-2 text-xs text-slate-700 list-decimal list-inside leading-relaxed">
            <li>Sign in as demo customer C101 (Maya Lin) and open Support Chat.</li>
            <li>Send &ldquo;My laptop is overheating.&rdquo; and review the suggested step.</li>
            <li>Click &ldquo;Tried — Did Not Work&rdquo; to trigger Hindsight RETAIN.</li>
            <li>Click &ldquo;Close Session&rdquo;, then click &ldquo;New Chat&rdquo;.</li>
            <li>
              Send &ldquo;My laptop is overheating again.&rdquo; and inspect the Hindsight RECALL
              trace showing the AI avoided repeating the failed step.
            </li>
            <li>
              Sign out, sign in as C102 (David Park), and open Memory Explorer to verify C102 has
              zero access to C101&apos;s memories.
            </li>
            <li>
              Sign in to Admin Console to show Business Analytics, Escalations, and Memory
              Verification logs.
            </li>
          </ol>
        </section>
      </div>
    </div>
  );
}
