import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderTree,
  Info,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  Settings,
  Sun,
  Trash2,
  UploadCloud,
  User,
  X,
} from 'lucide-react';
import { reconciliationService } from '../../api/services/reconciliation';
import { transactionsService } from '../../api/services/transactions';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useTheme } from '../../contexts/ThemeContext';
import { BrandLogo } from '../ui/BrandLogo';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/transactions', label: 'Transactions', icon: ReceiptText },
  { to: '/imports', label: 'Import Center', icon: UploadCloud },
  { to: '/reconciliation', label: 'Reconciliation', icon: ArrowLeftRight },
  { to: '/categories-rules', label: 'Categories & Rules', icon: FolderTree },
  { to: '/accounts-settings', label: 'Accounts & Settings', icon: Settings },
];

export const AppShell: React.FC = () => {
  const { user, logout } = useAuth();
  const { resolvedMode, toggleDarkMode } = useTheme();
  const navigate = useNavigate();
  const {
    notifications,
    alerts,
    unreadCount,
    markRead,
    markAllRead,
    clearNotifications,
    syncWorkspaceAlerts,
  } = useNotifications();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const headerControlsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (headerControlsRef.current && !headerControlsRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  useEffect(() => {
    if (!user || import.meta.env.VITEST) return;
    let active = true;
    void Promise.allSettled([
      transactionsService.search(),
      reconciliationService.listPendingDuplicates(),
      transactionsService.listJobs(),
    ]).then(([txnsRes, dupRes, jobsRes]) => {
      if (!active) return;
      syncWorkspaceAlerts({
        needsReviewCount:
          txnsRes.status === 'fulfilled'
            ? txnsRes.value.filter(
                (t) =>
                  t.lifecycleStatus !== 'REVERSED' &&
                  t.lifecycleStatus !== 'CANCELLED' &&
                  (t.status === 'NEEDS_REVIEW' || t.status === 'SUGGESTED' || t.status === 'UNKNOWN'),
              ).length
            : undefined,
        pendingDuplicatesCount:
          dupRes.status === 'fulfilled' ? dupRes.value.length : undefined,
        failedJobsCount:
          jobsRes.status === 'fulfilled'
            ? jobsRes.value.filter((j) => j.status === 'FAILED').length
            : undefined,
      });
    });
    return () => {
      active = false;
    };
  }, [user, syncWorkspaceAlerts]);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const renderNavLinks = (isMobile = false) => (
    <nav aria-label="Primary Navigation" className="flex flex-1 flex-col gap-0.5 px-2.5 py-4">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => isMobile && setMobileOpen(false)}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                isActive
                  ? 'bg-[#0F5E4E]/10 text-[#0F5E4E] font-semibold'
                  : 'text-stone-600 hover:bg-stone-200/60 hover:text-stone-900'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F6F3] text-stone-900">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden border-r border-stone-200/90 bg-[#FAFAF8] transition-all duration-200 md:flex md:flex-col ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="flex h-15 items-center justify-between border-b border-stone-200/80 px-3.5">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <BrandLogo size="sm" />
            {!collapsed && (
              <div className="leading-tight">
                <p className="text-sm font-bold tracking-tight text-stone-900">SmartSpend</p>
                <p className="text-[11px] text-stone-500">Personal Ledger</p>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-md p-1 text-stone-400 hover:bg-stone-200/70 hover:text-stone-700"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
        {renderNavLinks(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-stone-950/35 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-stone-200 bg-[#FAFAF8]">
            <div className="flex h-15 items-center justify-between border-b border-stone-200 px-4">
              <div className="flex items-center gap-2">
                <BrandLogo size="sm" />
                <span className="text-sm font-bold text-stone-900">SmartSpend</span>
              </div>
              <button
                type="button"
                aria-label="Close mobile menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1 text-stone-500 hover:bg-stone-200 hover:text-stone-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(true)}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-15 items-center justify-between border-b border-stone-200/80 bg-white/90 px-4 backdrop-blur md:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-stone-200 bg-white p-2 text-stone-700 hover:bg-stone-100 md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="hidden text-xs font-medium text-stone-500 sm:inline">
              Multi-Account Statement Ledger
            </span>
          </div>

          {/* Theme Toggle, Notification Center & User Profile Menu */}
          <div ref={headerControlsRef} className="relative flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={resolvedMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={resolvedMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900"
            >
              {resolvedMode === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label="Notifications"
              aria-expanded={notifOpen}
              onClick={() => {
                setNotifOpen((v) => !v);
                setProfileMenuOpen(false);
              }}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0F5E4E] px-1 font-mono text-[10px] font-semibold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="fixed inset-x-4 top-16 z-40 rounded-xl border border-stone-200 bg-white shadow-xl shadow-stone-900/10 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
                <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
                  <div>
                    <p className="text-xs font-semibold text-stone-900">Notifications</p>
                    <p className="text-[11px] text-stone-500">
                      Workspace alerts & recent ledger activity
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    {notifications.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="inline-flex items-center gap-1 font-medium text-[#0F5E4E] hover:underline"
                        >
                          <CheckCheck className="h-3 w-3" /> Read all
                        </button>
                        <button
                          type="button"
                          onClick={clearNotifications}
                          className="inline-flex items-center gap-1 text-stone-400 hover:text-stone-700"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="max-h-96 divide-y divide-stone-100 overflow-y-auto">
                  {((alerts.needsReviewCount ?? 0) > 0 ||
                    (alerts.pendingDuplicatesCount ?? 0) > 0 ||
                    (alerts.failedJobsCount ?? 0) > 0) && (
                    <div className="space-y-1.5 bg-stone-50/70 p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                        Needs Attention
                      </p>
                      {(alerts.needsReviewCount ?? 0) > 0 && (
                        <Link
                          to="/transactions?status=PENDING_REVIEW"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs hover:bg-amber-100/70"
                        >
                          <span className="flex items-center gap-2 font-medium text-amber-900">
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                            {alerts.needsReviewCount} transaction(s) awaiting manual review
                          </span>
                          <span className="font-semibold text-[#0F5E4E]">Review</span>
                        </Link>
                      )}
                      {(alerts.pendingDuplicatesCount ?? 0) > 0 && (
                        <Link
                          to="/reconciliation"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs hover:bg-sky-100/70"
                        >
                          <span className="flex items-center gap-2 font-medium text-sky-900">
                            <Info className="h-3.5 w-3.5 text-sky-700" />
                            {alerts.pendingDuplicatesCount} potential duplicate candidate(s)
                          </span>
                          <span className="font-semibold text-[#0F5E4E]">Resolve</span>
                        </Link>
                      )}
                      {(alerts.failedJobsCount ?? 0) > 0 && (
                        <Link
                          to="/imports"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs hover:bg-rose-100/70"
                        >
                          <span className="flex items-center gap-2 font-medium text-rose-900">
                            <AlertCircle className="h-3.5 w-3.5 text-rose-700" />
                            {alerts.failedJobsCount} import job(s) failed
                          </span>
                          <span className="font-semibold text-[#0F5E4E]">Inspect</span>
                        </Link>
                      )}
                    </div>
                  )}

                  {notifications.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-stone-500">
                      {(alerts.needsReviewCount ?? 0) === 0 &&
                      (alerts.pendingDuplicatesCount ?? 0) === 0 &&
                      (alerts.failedJobsCount ?? 0) === 0
                        ? 'All clear — no pending alerts or recent notifications.'
                        : 'Recent activity notifications from uploads, reconciliations, and edits will appear here.'}
                    </div>
                  ) : (
                    notifications.map((n) => {
                      const IconComp =
                        n.type === 'success'
                          ? CheckCircle2
                          : n.type === 'warning'
                            ? AlertTriangle
                            : n.type === 'error'
                              ? AlertCircle
                              : Info;
                      const iconColor =
                        n.type === 'success'
                          ? 'text-emerald-700'
                          : n.type === 'warning'
                            ? 'text-amber-700'
                            : n.type === 'error'
                              ? 'text-rose-700'
                              : 'text-[#0F5E4E]';
                      return (
                        <div
                          key={n.id}
                          onClick={() => markRead(n.id)}
                          className={`flex items-start gap-2.5 px-4 py-3 text-xs transition ${
                            n.read ? 'bg-white' : 'bg-teal-50/40'
                          }`}
                        >
                          <IconComp className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${iconColor}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-stone-900">{n.title}</p>
                              {!n.read && (
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F5E4E]" />
                              )}
                            </div>
                            <p className="mt-0.5 text-stone-600">{n.message}</p>
                            <div className="mt-1 flex items-center justify-between text-[10px] text-stone-400">
                              <span>
                                {new Date(n.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {n.actionLabel && n.actionPath && (
                                <Link
                                  to={n.actionPath}
                                  onClick={() => {
                                    markRead(n.id);
                                    setNotifOpen(false);
                                  }}
                                  className="font-semibold text-[#0F5E4E] hover:underline"
                                >
                                  {n.actionLabel} →
                                </Link>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              aria-expanded={profileMenuOpen}
              onClick={() => {
                setProfileMenuOpen((v) => !v);
                setNotifOpen(false);
              }}
              className="flex items-center gap-2.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-left transition hover:border-stone-300 hover:bg-stone-50"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0F5E4E]/10 text-[#0F5E4E]">
                <User className="h-3.5 w-3.5" />
              </div>
              <div className="hidden sm:block">
                <p className="text-xs font-semibold text-stone-900">{user?.displayName ?? 'User'}</p>
                <p className="text-[11px] text-stone-500">{user?.email}</p>
              </div>
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 top-11 z-40 w-56 rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg shadow-stone-900/10">
                <div className="border-b border-stone-100 px-3 py-2 sm:hidden">
                  <p className="text-xs font-semibold text-stone-900">{user?.displayName}</p>
                  <p className="text-[11px] text-stone-500">{user?.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    navigate('/accounts-settings');
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                >
                  <Settings className="h-3.5 w-3.5" />
                  Accounts & Preferences
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-rose-700 hover:bg-rose-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-x-hidden bg-[#F6F6F3] p-4 md:p-7">
          <div className="mx-auto max-w-7xl min-w-0">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
