import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Brain,
  Database,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthConfigStatus, AuthSession } from '../types/supportmind';

interface LoginViewProps {
  authStatus: AuthConfigStatus | null;
  onAuthenticated: (session: AuthSession) => void;
}

export function LoginView({ authStatus, onAuthenticated }: LoginViewProps) {
  const [tab, setTab] = useState<'customer' | 'register' | 'admin'>('customer');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regProduct, setRegProduct] = useState('');

  const [adminPasscode, setAdminPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsAdminClaim =
    authStatus !== null && !authStatus.adminConfiguredViaEnv && !authStatus.adminClaimedInDb;

  async function handleDemoLogin(customerId: 'C101' | 'C102') {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ session: AuthSession }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ customerId }),
      });
      onAuthenticated(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCustomerLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ session: AuthSession }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      onAuthenticated(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ session: AuthSession }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: regName,
          email: regEmail,
          password: regPassword,
          productName: regProduct,
        }),
      });
      onAuthenticated(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = needsAdminClaim ? '/api/auth/admin/claim' : '/api/auth/admin/login';
      const res = await apiRequest<{ session: AuthSession }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode: adminPasscode }),
      });
      onAuthenticated(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-[#0B192C] text-white border-b border-slate-800 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <Brain className="w-5 h-5 text-sky-400 shrink-0" />
            <span className="text-lg font-semibold tracking-tight">SupportMind AI</span>
          </div>
          <div className="hidden md:flex items-center gap-6 text-xs text-slate-300">
            <span>Persistent Customer Memory via Hindsight</span>
            <span aria-hidden="true">·</span>
            <span>Meta Llama via OpenRouter</span>
            <span aria-hidden="true">·</span>
            <span>SQLite Ticket Ledger</span>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-5 bg-[#0B192C] text-white rounded-xl p-8 flex flex-col justify-between border border-slate-800">
            <div className="space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-medium text-sky-400">Customer Support Platform</p>
                <h1 className="text-2xl font-bold tracking-tight text-balance leading-snug">
                  The customer support agent that never forgets.
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  SupportMind AI connects Meta Llama via OpenRouter with Hindsight by Vectorize
                  memory banks so returning customers never repeat their complaints or retry failed
                  troubleshooting steps.
                </p>
              </div>

              <div className="space-y-4 pt-4 border-t border-slate-800">
                <div className="flex items-start gap-3">
                  <Brain className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-white">Isolated Memory Banks</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Each customer has an isolated Hindsight memory bank enforced on the server.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Database className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-white">Outcome-Based Learning Loop</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Confirmed successes and failures are retained to Hindsight and tracked in
                      SQLite.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-white">Automatic Human Escalation</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Repeated failures or hardware safety risks escalate cleanly to specialists.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-6 mt-6 border-t border-slate-800 text-xs text-slate-400 space-y-1.5 font-mono tabular-nums">
              <div className="flex items-center justify-between">
                <span>OpenRouter (Meta Llama)</span>
                <span
                  className={
                    authStatus?.openrouterConfigured ? 'text-emerald-400' : 'text-amber-400'
                  }
                >
                  {authStatus?.openrouterConfigured
                    ? `Ready (${authStatus.openrouterModel})`
                    : 'Key Required'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Hindsight Cloud</span>
                <span
                  className={authStatus?.hindsightConfigured ? 'text-emerald-400' : 'text-amber-400'}
                >
                  {authStatus?.hindsightConfigured ? 'Configured' : 'Key Required'}
                </span>
              </div>
            </div>
          </section>

          <section className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setTab('customer');
                    setError(null);
                  }}
                  className={`flex-1 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    tab === 'customer'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Customer Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setError(null);
                  }}
                  className={`flex-1 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    tab === 'register'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('admin');
                    setError(null);
                  }}
                  className={`flex-1 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    tab === 'admin'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Admin Console
                </button>
              </div>

              {error && (
                <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-800">
                  <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {tab === 'customer' && (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 mb-1">
                      Demonstration Customer Accounts
                    </h2>
                    <p className="text-xs text-slate-500 mb-3">
                      Sign in with isolated demo accounts to test cross-session memory and customer
                      isolation.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLogin('C101')}
                        className="text-left p-4 rounded-lg border border-slate-200 hover:border-sky-400 hover:bg-sky-50/40 transition-colors group"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono text-xs font-semibold text-sky-700">C101</span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-600" />
                        </div>
                        <p className="text-sm font-semibold text-slate-900">Maya Lin</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          AeroBook Pro 16 Laptop · Pro Member
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLogin('C102')}
                        className="text-left p-4 rounded-lg border border-slate-200 hover:border-sky-400 hover:bg-sky-50/40 transition-colors group"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono text-xs font-semibold text-sky-700">C102</span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-600" />
                        </div>
                        <p className="text-sm font-semibold text-slate-900">David Park</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          SmartHome Hub X2 · Standard
                        </p>
                      </button>
                    </div>
                  </div>

                  <div className="pt-5 border-t border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      Sign In with Customer ID or Email
                    </h3>
                    <form onSubmit={handleCustomerLogin} className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Customer ID or Email
                        </label>
                        <input
                          type="text"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="e.g. C101 or maya.lin@example.com"
                          required
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Password
                        </label>
                        <input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          required
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 px-4 bg-[#0B192C] hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <UserCheck className="w-4 h-4" />
                        <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {tab === 'register' && (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 mb-1">
                      Register New Customer Account
                    </h2>
                    <p className="text-xs text-slate-500">
                      Creates a new customer record in SQLite and assigns an isolated Hindsight
                      memory bank.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Alex Rivera"
                        required
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="alex@example.com"
                        required
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Purchased Product (Optional)
                    </label>
                    <input
                      type="text"
                      value={regProduct}
                      onChange={(e) => setRegProduct(e.target.value)}
                      placeholder="e.g. AeroBook Pro 16 Laptop"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Password (min 6 characters)
                    </label>
                    <input
                      type="password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      required
                      minLength={6}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
                  >
                    {loading ? 'Creating account...' : 'Create Customer Account'}
                  </button>
                </form>
              )}

              {tab === 'admin' && (
                <form onSubmit={handleAdminSubmit} className="space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 mb-1">
                      {needsAdminClaim
                        ? 'First-Run Admin Setup'
                        : 'Support Staff & Admin Sign In'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {needsAdminClaim
                        ? 'ADMIN_PASSCODE is not set in environment variables yet. Set an initial admin passcode (minimum 6 characters) to unlock the operations, analytics, and memory verification dashboards.'
                        : 'Enter your administrator passcode to access issue tracking, escalations, analytics, and Hindsight memory verification.'}
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {needsAdminClaim ? 'Create Admin Passcode' : 'Admin Passcode'}
                    </label>
                    <input
                      type="password"
                      value={adminPasscode}
                      onChange={(e) => setAdminPasscode(e.target.value)}
                      placeholder={
                        needsAdminClaim ? 'Minimum 6 characters' : 'Enter admin passcode'
                      }
                      required
                      minLength={needsAdminClaim ? 6 : 1}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-[#0B192C] hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Lock className="w-4 h-4" />
                    <span>
                      {loading
                        ? 'Verifying...'
                        : needsAdminClaim
                          ? 'Claim Admin Passcode & Enter'
                          : 'Sign In to Admin Console'}
                    </span>
                  </button>
                </form>
              )}
            </div>

            <p className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-400">
              Demo credentials for password login: C101 (<span className="font-mono">demo-c101</span>) ·
              C102 (<span className="font-mono">demo-c102</span>). Sessions are verified server-side.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
