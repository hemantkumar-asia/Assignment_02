import React from 'react';
import { AlertCircle, Inbox } from 'lucide-react';
import type { DecisionStatus, EventType, TransactionLifecycleStatus } from '../../types/api';
import { ProcessingLogo } from './BrandLogo';

export const StatusBadge: React.FC<{ status: DecisionStatus }> = ({ status }) => {
  const styles: Record<DecisionStatus, string> = {
    VERIFIED: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    MATCHED: 'border-sky-200 bg-sky-50 text-sky-800',
    SUGGESTED: 'border-amber-200 bg-amber-50 text-amber-800',
    NEEDS_REVIEW: 'border-rose-200 bg-rose-50 text-rose-800',
    UNKNOWN: 'border-stone-200 bg-stone-100 text-stone-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-tight ${styles[status]}`}
    >
      {status.replace('_', ' ')}
    </span>
  );
};

export const LifecycleBadge: React.FC<{ lifecycle: TransactionLifecycleStatus }> = ({ lifecycle }) => {
  const styles: Record<TransactionLifecycleStatus, string> = {
    POSTED: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    PENDING: 'bg-amber-50 text-amber-700 border-amber-200/80',
    REVERSED: 'bg-purple-50 text-purple-700 border-purple-200/80',
    CANCELLED: 'bg-stone-100 text-stone-500 border-stone-200',
  };
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${styles[lifecycle]}`}>
      {lifecycle}
    </span>
  );
};

export const EventBadge: React.FC<{ eventType: EventType }> = ({ eventType }) => {
  const label = eventType.replace(/_/g, ' ');
  const tone =
    eventType === 'INCOME'
      ? 'text-emerald-800 bg-emerald-50 border-emerald-200/80'
      : eventType === 'EXPENSE'
        ? 'text-stone-700 bg-stone-100 border-stone-200'
        : eventType === 'UNKNOWN'
          ? 'text-amber-800 bg-amber-50 border-amber-200/80'
          : 'text-teal-800 bg-teal-50 border-teal-200/80';
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${tone}`}>
      {label}
    </span>
  );
};

export const LoadingState: React.FC<{ label?: string; sublabel?: string }> = ({
  label = 'Loading SmartSpend data...',
  sublabel,
}) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-stone-200 bg-white py-14 text-stone-500 shadow-[0_1px_2px_rgba(20,20,19,0.03)]">
    <ProcessingLogo size="md" label={label} sublabel={sublabel} />
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => (
  <div
    role="alert"
    className="flex flex-col items-start justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50/80 p-5 text-rose-900 sm:flex-row sm:items-center"
  >
    <div className="flex items-start gap-3">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
      <div>
        <p className="text-sm font-semibold">Request Failed</p>
        <p className="text-sm text-rose-700">{message}</p>
      </div>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
      >
        Retry
      </button>
    )}
  </div>
);

export const EmptyState: React.FC<{ title: string; description: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-50/70 px-6 py-12 text-center">
    <Inbox className="mb-3 h-7 w-7 text-stone-400" />
    <h3 className="text-sm font-semibold text-stone-800">{title}</h3>
    <p className="mt-1 max-w-md text-xs text-stone-500">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Card: React.FC<{
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, action, children, className = '' }) => (
  <section
    className={`rounded-xl border border-stone-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(20,20,19,0.04)] ${className}`}
  >
    {(title || action) && (
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
        <div>
          {title && <h2 className="text-[15px] font-semibold tracking-tight text-stone-900">{title}</h2>}
          {subtitle && <p className="mt-0.5 text-xs text-stone-500">{subtitle}</p>}
        </div>
        {action}
      </header>
    )}
    {children}
  </section>
);
