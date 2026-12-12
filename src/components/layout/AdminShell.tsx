import { useState } from 'react';
import {
  Activity,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Repeat,
  Server,
  Settings2,
  ShieldAlert,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { formatRoleLabel } from '../../lib/formatters';
import type { AdminSession, NavSection, SecurityStatusResponse } from '../../types/admin';

interface AdminShellProps {
  session: AdminSession;
  securityStatus: SecurityStatusResponse | null;
  activeSection: NavSection;
  pendingPaymentsCount: number;
  onSelectSection: (section: NavSection) => void;
  onLogout: () => Promise<void>;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'operations' | 'system';
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'operations' },
  { id: 'users', label: 'Users', icon: Users, group: 'operations' },
  { id: 'payments', label: 'Payments', icon: CreditCard, group: 'operations' },
  { id: 'subscriptions', label: 'Subscriptions', icon: Repeat, group: 'operations' },
  { id: 'coupons', label: 'Coupons', icon: Ticket, group: 'operations' },
  { id: 'providers', label: 'AI Providers', icon: Activity, group: 'system' },
  { id: 'api-health', label: 'API Health', icon: Server, group: 'system' },
  { id: 'audit', label: 'Audit Logs', icon: FileText, group: 'system' },
  { id: 'integrations', label: 'Integration & Security', icon: Settings2, group: 'system' },
];

export function AdminShell({
  session,
  securityStatus,
  activeSection,
  pendingPaymentsCount,
  onSelectSection,
  onLogout,
  children,
}: AdminShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeSection);
  const isDemo = session.mode === 'demo_preview';

  const handleNavClick = (id: NavSection) => {
    onSelectSection(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#090E1A] text-slate-200">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-white/[0.07] px-5">
          <span className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap">
            ORYQEN ADMIN
          </span>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-md p-1.5 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-6 px-3 py-5" aria-label="Admin sections">
          <div>
            <p className="px-3 pb-2 text-[11px] font-medium text-slate-500">
              Operations
            </p>
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === 'operations').map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600/15 text-blue-400'
                        : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'payments' && pendingPaymentsCount > 0 && (
                      <span className="font-mono text-xs tabular-nums text-amber-400">
                        {pendingPaymentsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="px-3 pb-2 text-[11px] font-medium text-slate-500">
              Infrastructure & Governance
            </p>
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === 'system').map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600/15 text-blue-400'
                        : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      </div>

      <div className="border-t border-white/[0.07] p-4 space-y-3">
        <div className="space-y-1">
          <p className="truncate text-xs font-medium text-white">{session.displayName}</p>
          <p className="truncate text-[11px] text-slate-400">{session.email}</p>
          <p className="text-[11px] text-slate-500">
            {isDemo
              ? 'Demo Preview · Unverified'
              : `${formatRoleLabel(session.role)} · Server Verified`}
          </p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>{isDemo ? 'Exit Demo Preview' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#070B14] text-slate-100">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-white/[0.07] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] border-r border-white/10">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#070B14]/95 px-4 backdrop-blur-sm sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/5 hover:text-white lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline">ORYQEN ADMIN</span>
              <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="truncate font-display font-semibold text-white">
                {currentNav?.label ?? 'Overview'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {isDemo ? (
              <button
                type="button"
                onClick={() => handleNavClick('integrations')}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/15 whitespace-nowrap shrink-0"
              >
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>Demo Data · Setup Required</span>
              </button>
            ) : (
              <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                {securityStatus?.backendBridgeConfigured
                  ? 'Live Backend Connected'
                  : 'Auth Verified · Bridge Pending'}
              </span>
            )}
          </div>
        </header>

        {isDemo && (
          <div className="border-b border-amber-500/20 bg-amber-500/[0.05] px-4 py-2.5 text-xs text-amber-200/90 sm:px-8">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
              <span>
                Demo preview active: displaying sample records only. No live student data from oryqenprep.dpdns.org is connected or modified.
              </span>
              <button
                type="button"
                onClick={() => handleNavClick('integrations')}
                className="font-medium text-amber-300 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
              >
                Inspect missing backend setup
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
