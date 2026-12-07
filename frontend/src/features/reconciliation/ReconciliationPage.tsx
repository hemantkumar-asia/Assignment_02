import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Link2, Play, Plus, X } from 'lucide-react';
import { ApiClientError } from '../../api/client';
import { accountsService } from '../../api/services/accounts';
import { categoriesService } from '../../api/services/categoriesRules';
import { reconciliationService } from '../../api/services/reconciliation';
import { transactionsService } from '../../api/services/transactions';
import { QuickCategoryForm } from '../../components/categories/QuickCategoryForm';
import { ProcessingBanner, ProcessingLogo } from '../../components/ui/BrandLogo';
import {
  Card,
  EmptyState,
  ErrorState,
  EventBadge,
  LoadingState,
  StatusBadge,
} from '../../components/ui/Primitives';
import { useNotifications } from '../../contexts/NotificationContext';
import type {
  AccountRecord,
  CategoryTreeNode,
  EventType,
  PendingDuplicateItem,
  StandardCanonicalTransaction,
  TransactionRelationshipRecord,
  TransactionRelationshipType,
} from '../../types/api';
import { formatCurrency, formatDateShort } from '../../utils/money';

type ReconTab = 'DUPLICATES' | 'REVIEW' | 'RELATIONSHIPS' | 'UNMATCHED';

const EVENT_TYPES: EventType[] = [
  'EXPENSE',
  'INCOME',
  'INTERNAL_TRANSFER',
  'CREDIT_CARD_SETTLEMENT',
  'REFUND',
  'REVERSAL',
  'LOAN_REPAYMENT',
  'LOAN_RECEIVED',
  'REIMBURSEMENT',
  'CASH_WITHDRAWAL',
  'UNKNOWN',
];

const RELATIONSHIP_TYPES: Array<{ value: TransactionRelationshipType; label: string }> = [
  { value: 'REVERSAL', label: 'Reversal' },
  { value: 'REFUND', label: 'Refund' },
  { value: 'INTERNAL_TRANSFER', label: 'Internal Transfer' },
  { value: 'BANK_TO_UPI', label: 'Bank to UPI' },
  { value: 'CREDIT_CARD_SETTLEMENT', label: 'Credit Card Settlement' },
  { value: 'PARTIAL_SETTLEMENT', label: 'Partial Settlement' },
  { value: 'SPLIT_PAYMENT', label: 'Split Payment' },
];

function isActiveRelationship(rel: TransactionRelationshipRecord): boolean {
  return rel.status !== 'UNKNOWN' && (rel.status as string) !== 'REJECTED';
}

function defaultRelationshipTypeForEvent(eventType: EventType): TransactionRelationshipType {
  if (eventType === 'REVERSAL') return 'REVERSAL';
  if (eventType === 'REFUND') return 'REFUND';
  if (eventType === 'CREDIT_CARD_SETTLEMENT') return 'CREDIT_CARD_SETTLEMENT';
  return 'INTERNAL_TRANSFER';
}

export const ReconciliationPage: React.FC = () => {
  const { notify, syncWorkspaceAlerts } = useNotifications();
  const [tab, setTab] = useState<ReconTab>('DUPLICATES');
  const [duplicates, setDuplicates] = useState<PendingDuplicateItem[]>([]);
  const [transactions, setTransactions] = useState<StandardCanonicalTransaction[]>([]);
  const [relationships, setRelationships] = useState<TransactionRelationshipRecord[]>([]);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [categories, setCategories] = useState<CategoryTreeNode[]>([]);
  const [relTypeFilter, setRelTypeFilter] = useState<'ALL' | TransactionRelationshipType>('ALL');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [quickCategoryMap, setQuickCategoryMap] = useState<Record<string, string>>({});
  const [quickEventTypeMap, setQuickEventTypeMap] = useState<Record<string, EventType>>({});
  const [showNewCatInReview, setShowNewCatInReview] = useState(false);

  // Manual link state for Unmatched Reconciliation Events tab
  const [linkingTxnId, setLinkingTxnId] = useState<string | null>(null);
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkRelType, setLinkRelType] = useState<TransactionRelationshipType>('REVERSAL');
  const [linkAmount, setLinkAmount] = useState('');
  const [linkingSubmit, setLinkingSubmit] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dups, txns, cats, accs, allRels] = await Promise.all([
        reconciliationService.listPendingDuplicates(),
        transactionsService.search(),
        categoriesService.getTree(),
        accountsService.list().catch(() => [] as AccountRecord[]),
        reconciliationService.listAllRelationships?.().catch(() => null) ?? Promise.resolve(null),
      ]);
      setDuplicates(dups);
      setTransactions(txns);
      setCategories(cats);
      setAccounts(accs);
      syncWorkspaceAlerts({
        pendingDuplicatesCount: dups.length,
        needsReviewCount: txns.filter(
          (t) => t.status === 'NEEDS_REVIEW' || t.status === 'UNKNOWN' || t.status === 'SUGGESTED',
        ).length,
      });

      if (allRels) {
        setRelationships(allRels.filter(isActiveRelationship));
      } else {
        const relLists = await Promise.all(
          txns.map((t) =>
            reconciliationService.getRelationshipsForTransaction(t.id).catch(() => []),
          ),
        );
        const unique = new Map<string, TransactionRelationshipRecord>();
        for (const list of relLists) {
          for (const r of list) {
            if (isActiveRelationship(r)) {
              unique.set(r.id, r);
            }
          }
        }
        setRelationships(Array.from(unique.values()));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load reconciliation data');
    } finally {
      setLoading(false);
    }
  }, [syncWorkspaceAlerts]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const flatCategories = useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    for (const p of categories) {
      out.push({ id: p.id, label: p.name });
      for (const c of p.children) {
        out.push({ id: c.id, label: `${p.name} / ${c.name}` });
      }
    }
    return out;
  }, [categories]);

  const accountNameById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );

  const txnById = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);

  const needsReviewTxns = useMemo(
    () =>
      transactions.filter(
        (t) => t.status === 'NEEDS_REVIEW' || t.status === 'UNKNOWN' || t.status === 'SUGGESTED',
      ),
    [transactions],
  );

  const matchedIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of relationships) {
      if (!isActiveRelationship(r)) continue;
      set.add(r.sourceCanonicalId);
      set.add(r.targetCanonicalId);
    }
    return set;
  }, [relationships]);

  const unmatchedEventCandidates = useMemo(
    () =>
      transactions.filter(
        (t) =>
          !matchedIds.has(t.id) &&
          (t.eventType === 'INTERNAL_TRANSFER' ||
            t.eventType === 'CREDIT_CARD_SETTLEMENT' ||
            t.eventType === 'REFUND' ||
            t.eventType === 'REVERSAL'),
      ),
    [transactions, matchedIds],
  );

  const filteredRelationships = useMemo(() => {
    if (relTypeFilter === 'ALL') return relationships;
    return relationships.filter((r) => r.relationshipType === relTypeFilter);
  }, [relationships, relTypeFilter]);

  const candidateLinkTargets = useMemo(() => {
    if (!linkingTxnId) return [];
    const src = txnById.get(linkingTxnId);
    if (!src) return [];
    const srcAmt = Number(src.amount);
    const srcTime = new Date(src.transactionDate).getTime();

    return transactions
      .filter((t) => t.id !== src.id && t.currency === src.currency)
      .sort((a, b) => {
        const aExact = Number(a.amount) === srcAmt ? 0 : 1;
        const bExact = Number(b.amount) === srcAmt ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aDays = Math.abs(new Date(a.transactionDate).getTime() - srcTime);
        const bDays = Math.abs(new Date(b.transactionDate).getTime() - srcTime);
        return aDays - bDays;
      })
      .slice(0, 40);
  }, [linkingTxnId, txnById, transactions]);

  const handleDuplicateAction = async (linkId: string, action: 'CONFIRM' | 'REJECT') => {
    setError(null);
    try {
      if (action === 'CONFIRM') {
        await reconciliationService.confirmDuplicate(linkId, 'Confirmed via Review Center');
        const msg = 'Duplicate match confirmed; source record linked to canonical event.';
        setBanner(msg);
        notify({ type: 'success', title: 'Duplicate confirmed', message: msg });
      } else {
        await reconciliationService.rejectDuplicate(linkId, 'Rejected via Review Center');
        const msg = 'Duplicate rejected; source record promoted to a separate canonical event.';
        setBanner(msg);
        notify({ type: 'info', title: 'Kept as separate entry', message: msg });
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Duplicate resolution failed';
      setError(msg);
      notify({ type: 'error', title: 'Duplicate resolution failed', message: msg });
    }
  };

  const handleRunReconciliation = async () => {
    setError(null);
    setRunning(true);
    try {
      const res = await reconciliationService.runControlledReconciliation();
      const msg = `Controlled reconciliation evaluated ${res.evaluatedCount} transactions and created ${res.createdRelationships.length} link(s).`;
      setBanner(msg);
      notify({ type: 'success', title: 'Reconciliation completed', message: msg });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Reconciliation run failed';
      setError(msg);
      notify({ type: 'error', title: 'Reconciliation failed', message: msg });
    } finally {
      setRunning(false);
    }
  };

  const handleRelationshipAction = async (relId: string, action: 'CONFIRM' | 'REJECT') => {
    setError(null);
    try {
      if (action === 'CONFIRM') {
        await reconciliationService.confirmRelationship(relId);
        setBanner('Relationship confirmed.');
        notify({ type: 'success', title: 'Relationship confirmed', message: 'Transfer/settlement link confirmed.' });
      } else {
        await reconciliationService.rejectRelationship(relId);
        setBanner('Relationship rejected and removed from active matches.');
        notify({ type: 'info', title: 'Relationship rejected', message: 'Proposed link was removed.' });
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Relationship update failed';
      setError(msg);
      notify({ type: 'error', title: 'Relationship update failed', message: msg });
    }
  };

  const handleQuickConfirmReview = async (txn: StandardCanonicalTransaction) => {
    const selectedCat = quickCategoryMap[txn.id] ?? txn.categoryId ?? null;
    const selectedEventType = quickEventTypeMap[txn.id] ?? txn.eventType;
    try {
      await transactionsService.correctClassification(txn.id, {
        mode: 'SINGLE_TRANSACTION',
        categoryId: selectedCat || null,
        eventType: selectedEventType,
        notes: 'Confirmed from Manual Review Queue',
      });
      const msg = `Confirmed classification (${selectedEventType}) for "${txn.originalDescription}".`;
      setBanner(msg);
      notify({ type: 'success', title: 'Transaction confirmed', message: msg });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Confirmation failed';
      setError(msg);
      notify({ type: 'error', title: 'Confirmation failed', message: msg });
    }
  };

  const openManualLinkForm = (txn: StandardCanonicalTransaction) => {
    setLinkingTxnId(txn.id);
    setLinkRelType(defaultRelationshipTypeForEvent(txn.eventType));
    setLinkAmount(String(Number(txn.amount).toFixed(2)));
    setLinkTargetId('');
  };

  const handleCreateManualLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkingTxnId || !linkTargetId || !linkAmount) return;
    setLinkingSubmit(true);
    setError(null);
    try {
      await reconciliationService.createSplitLink({
        sourceCanonicalId: linkingTxnId,
        targetCanonicalId: linkTargetId,
        relationshipType: linkRelType,
        allocatedAmount: linkAmount,
      });
      setLinkingTxnId(null);
      setBanner('Manual reconciliation link created and verified.');
      notify({ type: 'success', title: 'Transactions linked', message: 'Manual reconciliation link verified.' });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to create manual link';
      setError(msg);
      notify({ type: 'error', title: 'Linking failed', message: msg });
    } finally {
      setLinkingSubmit(false);
    }
  };

  const handleReclassifyUnmatched = async (txn: StandardCanonicalTransaction, nextEventType: EventType) => {
    try {
      await transactionsService.correctClassification(txn.id, {
        mode: 'SINGLE_TRANSACTION',
        categoryId: txn.categoryId ?? null,
        eventType: nextEventType,
        notes: `Reclassified from Unmatched Reconciliation Events (${txn.eventType} -> ${nextEventType})`,
      });
      setBanner(`Updated "${txn.originalDescription}" to ${nextEventType}.`);
      notify({ type: 'success', title: 'Event type updated', message: `Marked as ${nextEventType}.` });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to reclassify event';
      setError(msg);
      notify({ type: 'error', title: 'Update failed', message: msg });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Reconciliation & Review
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Resolve potential duplicates, manual reviews, internal transfers, refunds, reversals, and
            card settlements.
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={() => void handleRunReconciliation()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F5E4E] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0B4A3D] disabled:opacity-60"
        >
          {running ? <ProcessingLogo size="xs" tone="light" /> : <Play className="h-3.5 w-3.5" />}
          {running ? 'Running Reconciliation...' : 'Run Controlled Reconciliation'}
        </button>
      </div>

      {running && (
        <ProcessingBanner
          title="Running controlled reconciliation"
          detail="Matching internal transfers, card settlements, refunds, and reversals across linked accounts..."
        />
      )}

      {banner && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {banner}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-stone-200 text-xs">
        {(
          [
            { id: 'DUPLICATES', label: `Potential Duplicates (${duplicates.length})` },
            { id: 'REVIEW', label: `Needs Manual Review (${needsReviewTxns.length})` },
            { id: 'RELATIONSHIPS', label: `Matched Relationships (${relationships.length})` },
            {
              id: 'UNMATCHED',
              label: `Unmatched Reconciliation Events (${unmatchedEventCandidates.length})`,
            },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`-mb-px border-b-2 px-3.5 py-2.5 font-medium transition-colors ${
              tab === item.id
                ? 'border-[#0F5E4E] font-semibold text-[#0F5E4E]'
                : 'border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : tab === 'DUPLICATES' ? (
        duplicates.length === 0 ? (
          <EmptyState
            title="No pending duplicates"
            description="All uncertain duplicate candidates have been resolved."
          />
        ) : (
          <div className="space-y-3">
            {duplicates.map(({ link, sourceTransaction, candidateCanonical }) => {
              const reason =
                typeof link.matchEvidence?.reason === 'string'
                  ? link.matchEvidence.reason
                  : null;
              const confidencePct = Math.round(Number(link.confidenceScore || 0) * 100);
              return (
                <Card key={link.id}>
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                      Tier {link.matchTier} · {confidencePct}% match
                    </span>
                    {reason && <span className="text-stone-600">{reason}</span>}
                  </div>
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div className="grid flex-1 gap-3 text-xs sm:grid-cols-2">
                      <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F5E4E]">
                          Incoming Source ({accountNameById.get(sourceTransaction.accountId) ?? 'Account'})
                        </p>
                        <p className="mt-1 font-medium text-stone-900">
                          {sourceTransaction.rawDescription}
                        </p>
                        <p className="mt-1 font-mono text-stone-600 tabular-nums">
                          {formatDateShort(sourceTransaction.occurredAt)} ·{' '}
                          {sourceTransaction.direction}{' '}
                          {formatCurrency(sourceTransaction.amount, sourceTransaction.currency)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                          Candidate Canonical ({accountNameById.get(candidateCanonical.accountId) ?? 'Account'})
                        </p>
                        <p className="mt-1 font-medium text-stone-900">
                          {candidateCanonical.originalDescription}
                        </p>
                        <p className="mt-1 font-mono text-stone-600 tabular-nums">
                          {formatDateShort(candidateCanonical.transactionDate)} ·{' '}
                          {candidateCanonical.direction}{' '}
                          {formatCurrency(candidateCanonical.amount, candidateCanonical.currency)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => void handleDuplicateAction(link.id, 'CONFIRM')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F5E4E] px-3 py-2 font-semibold text-white hover:bg-[#0B4A3D]"
                      >
                        <Check className="h-3.5 w-3.5" /> Confirm Match
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicateAction(link.id, 'REJECT')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <X className="h-3.5 w-3.5" /> Keep Separate
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : tab === 'REVIEW' ? (
        needsReviewTxns.length === 0 ? (
          <EmptyState
            title="Manual review queue is clear"
            description="No transactions currently require manual classification review."
          />
        ) : (
          <Card
            title="Transactions Requiring Manual Review"
            action={
              <button
                type="button"
                onClick={() => setShowNewCatInReview((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                <Plus className="h-3.5 w-3.5" />
                New Expense Category
              </button>
            }
          >
            {showNewCatInReview && (
              <div className="mb-4">
                <QuickCategoryForm
                  categories={categories}
                  onCancel={() => setShowNewCatInReview(false)}
                  onCreated={async (created) => {
                    const updatedTree = await categoriesService.getTree();
                    setCategories(updatedTree);
                    setShowNewCatInReview(false);
                    setBanner(`Created category "${created.name}".`);
                  }}
                />
              </div>
            )}
            <div className="space-y-2.5">
              {needsReviewTxns.map((txn) => (
                <div
                  key={txn.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50/70 p-3 text-xs md:flex-row md:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={txn.status} />
                      <EventBadge eventType={txn.eventType} />
                      <span className="text-stone-500">{formatDateShort(txn.transactionDate)}</span>
                    </div>
                    <p className="mt-1.5 font-medium text-stone-900">{txn.originalDescription}</p>
                    <p className="font-mono text-stone-600 tabular-nums">
                      {txn.direction} {formatCurrency(txn.amount, txn.currency)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Select event type for ${txn.originalDescription}`}
                      value={quickEventTypeMap[txn.id] ?? txn.eventType}
                      onChange={(e) =>
                        setQuickEventTypeMap((prev) => ({
                          ...prev,
                          [txn.id]: e.target.value as EventType,
                        }))
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
                    >
                      {EVENT_TYPES.map((ev) => (
                        <option key={ev} value={ev}>
                          {ev.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`Select category for ${txn.originalDescription}`}
                      value={quickCategoryMap[txn.id] ?? txn.categoryId ?? ''}
                      onChange={(e) =>
                        setQuickCategoryMap((prev) => ({ ...prev, [txn.id]: e.target.value }))
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
                    >
                      <option value="">Uncategorized</option>
                      {flatCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleQuickConfirmReview(txn)}
                      className="rounded-lg bg-[#0F5E4E] px-3 py-1.5 font-semibold text-white hover:bg-[#0B4A3D]"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )
      ) : tab === 'RELATIONSHIPS' ? (
        <Card
          title="Reconciled Financial Relationships"
          action={
            <select
              aria-label="Filter relationship type"
              value={relTypeFilter}
              onChange={(e) =>
                setRelTypeFilter(e.target.value as 'ALL' | TransactionRelationshipType)
              }
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
            >
              <option value="ALL">All types</option>
              <option value="INTERNAL_TRANSFER">Internal Transfers</option>
              <option value="BANK_TO_UPI">Bank to UPI</option>
              <option value="CREDIT_CARD_SETTLEMENT">Card Settlements</option>
              <option value="PARTIAL_SETTLEMENT">Partial Settlements</option>
              <option value="REFUND">Refunds</option>
              <option value="REVERSAL">Reversals</option>
              <option value="SPLIT_PAYMENT">Split Payments</option>
            </select>
          }
        >
          {filteredRelationships.length === 0 ? (
            <EmptyState
              title="No relationships matched"
              description="Run controlled reconciliation or manually link transfers, refunds, reversals, or card settlements."
            />
          ) : (
            <div className="space-y-2.5">
              {filteredRelationships.map((rel) => {
                const src = txnById.get(rel.sourceCanonicalId);
                const tgt = txnById.get(rel.targetCanonicalId);
                return (
                  <div
                    key={rel.id}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50/70 p-3 text-xs md:flex-row md:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ArrowLeftRight className="h-3.5 w-3.5 text-[#0F5E4E]" />
                        <span className="font-semibold text-stone-900">
                          {rel.relationshipType.replace(/_/g, ' ')}
                        </span>
                        <StatusBadge status={rel.status} />
                        <span className="font-mono text-stone-700 tabular-nums">
                          {formatCurrency(rel.allocatedAmount, rel.currency)}
                        </span>
                      </div>
                      <p className="text-stone-700">
                        <span className="font-medium">
                          {src ? `${src.originalDescription} (${formatDateShort(src.transactionDate)})` : rel.sourceCanonicalId}
                        </span>
                        {' → '}
                        <span className="font-medium">
                          {tgt ? `${tgt.originalDescription} (${formatDateShort(tgt.transactionDate)})` : rel.targetCanonicalId}
                        </span>
                      </p>
                    </div>
                    {!rel.isUserConfirmed && rel.status !== 'VERIFIED' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRelationshipAction(rel.id, 'CONFIRM')}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRelationshipAction(rel.id, 'REJECT')}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-100"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      ) : unmatchedEventCandidates.length === 0 ? (
        <EmptyState
          title="No unmatched transfers, refunds, or settlements"
          description="All detected reconciliation candidates have an associated relationship."
        />
      ) : (
        <Card title="Unmatched Transfers, Refunds, Reversals & Settlements">
          <div className="space-y-3 text-xs">
            {unmatchedEventCandidates.map((t) => {
              const isLinkingThis = linkingTxnId === t.id;
              return (
                <div
                  key={t.id}
                  className="rounded-lg border border-stone-200 bg-stone-50/70 p-3"
                >
                  <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <EventBadge eventType={t.eventType} />
                        <span className="text-stone-500">
                          {formatDateShort(t.transactionDate)} ·{' '}
                          {accountNameById.get(t.accountId) ?? 'Account'}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-stone-900">{t.originalDescription}</p>
                      <p className="mt-0.5 font-mono text-stone-600 tabular-nums">
                        {t.direction} {formatCurrency(t.amount, t.currency)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          isLinkingThis ? setLinkingTxnId(null) : openManualLinkForm(t)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0F5E4E]/30 bg-white px-2.5 py-1.5 font-semibold text-[#0F5E4E] hover:bg-emerald-50"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        {isLinkingThis ? 'Cancel Link' : 'Link Counterpart'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleReclassifyUnmatched(
                            t,
                            t.direction === 'CREDIT' ? 'INCOME' : 'EXPENSE',
                          )
                        }
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-100"
                      >
                        Mark as {t.direction === 'CREDIT' ? 'Income' : 'Expense'}
                      </button>
                    </div>
                  </div>

                  {isLinkingThis && (
                    <form
                      onSubmit={(e) => void handleCreateManualLink(e)}
                      className="mt-3 grid gap-2.5 border-t border-stone-200 pt-3 sm:grid-cols-4"
                    >
                      <select
                        aria-label="Relationship type"
                        value={linkRelType}
                        onChange={(e) =>
                          setLinkRelType(e.target.value as TransactionRelationshipType)
                        }
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
                      >
                        {RELATIONSHIP_TYPES.map((rt) => (
                          <option key={rt.value} value={rt.value}>
                            {rt.label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Counterpart transaction"
                        required
                        value={linkTargetId}
                        onChange={(e) => setLinkTargetId(e.target.value)}
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800 focus:border-[#0F5E4E] focus:outline-none sm:col-span-2"
                      >
                        <option value="">Select counterpart transaction...</option>
                        {candidateLinkTargets.map((cand) => (
                          <option key={cand.id} value={cand.id}>
                            {formatDateShort(cand.transactionDate)} · {cand.direction}{' '}
                            {formatCurrency(cand.amount, cand.currency)} ·{' '}
                            {cand.originalDescription.slice(0, 48)}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          aria-label="Allocated amount"
                          value={linkAmount}
                          onChange={(e) => setLinkAmount(e.target.value)}
                          className="w-28 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={linkingSubmit || !linkTargetId}
                          className="rounded-lg bg-[#0F5E4E] px-3 py-1.5 font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-50"
                        >
                          {linkingSubmit ? 'Saving...' : 'Save Link'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
};
