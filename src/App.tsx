import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  ShieldAlert,
  Ticket,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api';
import type { AppPage, AuthConfigStatus, AuthSession } from './types/supportmind';
import { LoginView } from './components/LoginView';
import { CustomerDashboardView } from './components/CustomerDashboardView';
import { SupportChatView } from './components/SupportChatView';
import { CustomerHistoryView } from './components/CustomerHistoryView';
import { MemoryExplorerView } from './components/MemoryExplorerView';
import { IssueTrackingView } from './components/IssueTrackingView';
import { EscalationsView } from './components/EscalationsView';
import { AdminAnalyticsView } from './components/AdminAnalyticsView';
import { MemoryVerificationView } from './components/MemoryVerificationView';
import { SettingsView } from './components/SettingsView';

interface NavItem {
  id: AppPage;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Array<'customer' | 'admin'>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Customer Dashboard', icon: LayoutDashboard, roles: ['customer'] },
  { id: 'chat', label: 'AI Support Chat', icon: MessageSquare, roles: ['customer'] },
  { id: 'history', label: 'Customer History', icon: History, roles: ['customer', 'admin'] },
  { id: 'memory', label: 'Memory Explorer', icon: Brain, roles: ['customer', 'admin'] },
  { id: 'tickets', label: 'Issue Tracking', icon: Ticket, roles: ['customer', 'admin'] },
  { id: 'escalations', label: 'Human Escalations', icon: ShieldAlert, roles: ['admin'] },
  { id: 'analytics', label: 'Admin Analytics', icon: BarChart3, roles: ['admin'] },
  { id: 'verification', label: 'Memory Verification', icon: Activity, roles: ['admin'] },
  { id: 'settings', label: 'Settings & Project Info', icon: Settings, roles: ['customer', 'admin'] },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthConfigStatus | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    apiRequest<AuthConfigStatus>('/api/auth/status')
      .then(setAuthStatus)
      .catch(() => {});
  }, []);

  function handleAuthenticated(newSession: AuthSession) {
    setAuthToken(newSession.token);
    setSession(newSession);
    setActivePage(newSession.role === 'admin' ? 'analytics' : 'dashboard');
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout network errors
    }
    setAuthToken(null);
    setSession(null);
    setMobileMenuOpen(false);
    apiRequest<AuthConfigStatus>('/api/auth/status')
      .then(setAuthStatus)
      .catch(() => {});
  }

  if (!session) {
    return <LoginView authStatus={authStatus} onAuthenticated={handleAuthenticated} />;
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(session.role));
  const currentNav = visibleNav.find((n) => n.id === activePage) || visibleNav[0];

  function renderPage() {
    switch (currentNav.id) {
      case 'dashboard':
        return <CustomerDashboardView onNavigate={setActivePage} />;
      case 'chat':
        return <SupportChatView session={session!} />;
      case 'history':
        return <CustomerHistoryView session={session!} />;
      case 'memory':
        return <MemoryExplorerView session={session!} />;
      case 'tickets':
        return <IssueTrackingView session={session!} />;
      case 'escalations':
        return <EscalationsView />;
      case 'analytics':
        return <AdminAnalyticsView />;
      case 'verification':
        return <MemoryVerificationView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <CustomerDashboardView onNavigate={setActivePage} />;
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Navy Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col bg-[#0B192C] text-white border-r border-slate-800 shrink-0">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-800">
          <Brain className="w-5 h-5 text-sky-400 shrink-0" />
          <span className="text-base font-semibold tracking-tight whitespace-nowrap">
            SupportMind AI
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = currentNav.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="font-medium text-white truncate">{session.displayName}</p>
            <p className="font-mono text-slate-400 mt-0.5">
              {session.role === 'admin' ? 'Admin Operations' : `Customer ${session.customerId}`}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/70 hover:bg-slate-800 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-full bg-[#0B192C] text-white flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Brain className="w-5 h-5 text-sky-400" />
                <span className="text-base font-semibold">SupportMind AI</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = currentNav.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActivePage(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-sky-500/15 text-sky-300'
                        : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 bg-slate-800 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="md:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-medium text-slate-700">SupportMind AI</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-900 font-medium truncate">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 font-mono">
              {session.role === 'admin' ? 'Admin' : session.customerId} · {session.displayName}
            </span>
            {session.role === 'customer' && currentNav.id !== 'chat' && (
              <button
                type="button"
                onClick={() => setActivePage('chat')}
                className="px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Support Chat
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto">{renderPage()}</main>
      </div>
    </div>
  );
}
