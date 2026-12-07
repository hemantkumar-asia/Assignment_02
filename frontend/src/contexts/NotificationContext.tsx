import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { Link } from 'react-router-dom';

export type NotificationTone = 'success' | 'info' | 'warning' | 'error';

export interface NotificationInput {
  type: NotificationTone;
  title: string;
  message: string;
  actionLabel?: string;
  actionPath?: string;
  persist?: boolean;
  dedupeKey?: string;
}

export interface NotificationItem extends NotificationInput {
  id: string;
  createdAt: string;
  read: boolean;
}

export interface WorkspaceAlertCounts {
  needsReviewCount?: number;
  pendingDuplicatesCount?: number;
  failedJobsCount?: number;
}

interface NotificationContextValue {
  toasts: NotificationItem[];
  notifications: NotificationItem[];
  alerts: WorkspaceAlertCounts;
  unreadCount: number;
  notify: (input: NotificationInput) => void;
  dismissToast: (id: string) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  clearNotifications: () => void;
  syncWorkspaceAlerts: (partial: WorkspaceAlertCounts) => void;
}

const noop = () => undefined;

const DEFAULT_NOTIFICATION_CONTEXT: NotificationContextValue = {
  toasts: [],
  notifications: [],
  alerts: {},
  unreadCount: 0,
  notify: noop,
  dismissToast: noop,
  markRead: noop,
  markAllRead: noop,
  clearNotifications: noop,
  syncWorkspaceAlerts: noop,
};

const NotificationContext = createContext<NotificationContextValue>(DEFAULT_NOTIFICATION_CONTEXT);

const NOTIF_STORAGE_KEY = 'smartspend_notifications_v1';

function readStoredNotifications(): NotificationItem[] {
  if (typeof window === 'undefined' || import.meta.env.VITEST) return [];
  try {
    const raw = window.sessionStorage.getItem(NOTIF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NotificationItem[]).slice(0, 30) : [];
  } catch {
    return [];
  }
}

function writeStoredNotifications(items: NotificationItem[]): void {
  if (typeof window === 'undefined' || import.meta.env.VITEST) return;
  try {
    window.sessionStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<NotificationItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>(readStoredNotifications);
  const [alerts, setAlerts] = useState<WorkspaceAlertCounts>({});

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((input: NotificationInput) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const item: NotificationItem = {
      ...input,
      id,
      createdAt: new Date().toISOString(),
      read: false,
    };

    setToasts((prev) => [item, ...prev].slice(0, 4));
    if (input.persist !== false) {
      setNotifications((prev) => {
        const filtered = input.dedupeKey
          ? prev.filter((existing) => existing.dedupeKey !== input.dedupeKey)
          : prev;
        const next = [item, ...filtered].slice(0, 30);
        writeStoredNotifications(next);
        return next;
      });
    }

    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5200);
    }
  }, []);

  const markRead = useCallback((id: string) => {
    setNotifications((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, read: true } : n));
      writeStoredNotifications(next);
      return next;
    });
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      writeStoredNotifications(next);
      return next;
    });
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
    writeStoredNotifications([]);
  }, []);

  const syncWorkspaceAlerts = useCallback((partial: WorkspaceAlertCounts) => {
    setAlerts((prev) => ({
      ...prev,
      ...partial,
    }));
  }, []);

  const attentionCount = useMemo(() => {
    let total = 0;
    if ((alerts.needsReviewCount ?? 0) > 0) total += 1;
    if ((alerts.pendingDuplicatesCount ?? 0) > 0) total += 1;
    if ((alerts.failedJobsCount ?? 0) > 0) total += 1;
    return total;
  }, [alerts]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length + attentionCount,
    [notifications, attentionCount],
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      toasts,
      notifications,
      alerts,
      unreadCount,
      notify,
      dismissToast,
      markRead,
      markAllRead,
      clearNotifications,
      syncWorkspaceAlerts,
    }),
    [
      toasts,
      notifications,
      alerts,
      unreadCount,
      notify,
      dismissToast,
      markRead,
      markAllRead,
      clearNotifications,
      syncWorkspaceAlerts,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </NotificationContext.Provider>
  );
};

export function useNotifications(): NotificationContextValue {
  return useContext(NotificationContext);
}

const TONE_STYLE: Record<
  NotificationTone,
  { border: string; iconColor: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  success: {
    border: 'border-l-emerald-600 border-stone-200',
    iconColor: 'text-emerald-700',
    Icon: CheckCircle2,
  },
  info: {
    border: 'border-l-[#0F5E4E] border-stone-200',
    iconColor: 'text-[#0F5E4E]',
    Icon: Info,
  },
  warning: {
    border: 'border-l-amber-600 border-stone-200',
    iconColor: 'text-amber-700',
    Icon: AlertTriangle,
  },
  error: {
    border: 'border-l-rose-600 border-stone-200',
    iconColor: 'text-rose-700',
    Icon: AlertCircle,
  },
};

const ToastViewport: React.FC<{
  toasts: NotificationItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const { border, iconColor, Icon } = TONE_STYLE[toast.type];
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border border-l-4 bg-white p-3.5 shadow-lg shadow-stone-900/10 ${border}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-stone-900">{toast.title}</p>
              <p className="mt-0.5 leading-relaxed text-stone-600">{toast.message}</p>
              {toast.actionLabel && toast.actionPath && (
                <Link
                  to={toast.actionPath}
                  onClick={() => onDismiss(toast.id)}
                  className="mt-1.5 inline-block font-semibold text-[#0F5E4E] hover:underline"
                >
                  {toast.actionLabel} →
                </Link>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
              className="rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
