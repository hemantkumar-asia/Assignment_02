import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { accountsService } from '../../api/services/accounts';
import { categoriesService } from '../../api/services/categoriesRules';
import { entitiesService } from '../../api/services/entitiesPreferences';
import {
  transactionsService,
  type TransactionPaginationMeta,
} from '../../api/services/transactions';
import { QuickCategoryForm } from '../../components/categories/QuickCategoryForm';
import { ProcessingLogo } from '../../components/ui/BrandLogo';
import {
  Card,
  EmptyState,
  ErrorState,
  EventBadge,
  LifecycleBadge,
  LoadingState,
  StatusBadge,
} from '../../components/ui/Primitives';
import { useNotifications } from '../../contexts/NotificationContext';
import type {
  AccountRecord,
  CategoryRecord,
  CategoryTreeNode,
  DecisionStatus,
  EntityRecord,
  EventType,
  PaymentMethod,
  SourceType,
  StandardCanonicalTransaction,
  TransactionDetailsResponse,
  TransactionDirection,
  TransactionLifecycleStatus,
} from '../../types/api';
import {
  buildCategoryFilterIds,
  inferCategoryEventType,
  isMultiEventCategory,
} from '../../utils/categories';
import { formatCurrency, formatDateShort, sumDecimals } from '../../utils/money';

const DEFAULT_PAGE_SIZE = 15;
const PAGE_SIZE_OPTIONS = [15, 25, 50, 100] as const;
const BULK_KEEP = '__KEEP__';
const BULK_CLEAR = '__CLEAR__';

type StatusFilterValue = '' | DecisionStatus | 'PENDING_REVIEW';

const EVENT_TYPES: EventType[] = [
  'EXPENSE',
  'INCOME',
  'INTERNAL_TRANSFER',
  'CREDIT_CARD_SETTLEMENT',
  'REFUND',
  'REVERSAL',
  'REIMBURSEMENT',
  'CASH_WITHDRAWAL',
  'LOAN_RECEIVED',
  'LOAN_REPAYMENT',
  'UNKNOWN',
];

const PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'CARD',
  'NEFT',
  'IMPS',
  'RTGS',
  'ATM',
  'CASH',
  'WALLET',
  'AUTO_DEBIT',
  'BANK_TRANSFER',
  'OTHER',
  'UNKNOWN',
];

function buildPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export const TransactionsPage: React.FC = () => {
  const { notify } = useNotifications();
  const [searchParams, setSearchParams] = useSearchParams();
  const [transactions, setTransactions] = useState<StandardCanonicalTransaction[]>([]);
  const [serverMeta, setServerMeta] = useState<TransactionPaginationMeta | null>(null);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [categories, setCategories] = useState<CategoryTreeNode[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [entityId, setEntityId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'' | PaymentMethod>('');
  const [direction, setDirection] = useState<'' | TransactionDirection>('');
  const [eventType, setEventType] = useState<'' | EventType>(
    () => (searchParams.get('eventType') as EventType | null) ?? '',
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>(
    () => (searchParams.get('status') as StatusFilterValue | null) ?? '',
  );
  const [sortBy, setSortBy] = useState<'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC'>(
    'DATE_DESC',
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  // Bulk selection & export state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCategoryId, setBulkCategoryId] = useState<string>(BULK_KEEP);
  const [bulkEntityId, setBulkEntityId] = useState<string>(BULK_KEEP);
  const [bulkEventType, setBulkEventType] = useState<'' | EventType>('');
  const [bulkOverrideConfirmed, setBulkOverrideConfirmed] = useState(true);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);

  // Editable transaction detail state
  const [editNormalizedDesc, setEditNormalizedDesc] = useState('');
  const [editDetailNotes, setEditDetailNotes] = useState('');

  // Detail & Correction state
  const [selectedDetails, setSelectedDetails] = useState<TransactionDetailsResponse | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [savingAction, setSavingAction] = useState<
    'details' | 'correction' | 'entity' | 'lifecycle' | 'manual' | null
  >(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [corrMode, setCorrMode] = useState<'SINGLE_TRANSACTION' | 'CREATE_REUSABLE_RULE'>(
    'SINGLE_TRANSACTION',
  );
  const [corrCategoryId, setCorrCategoryId] = useState<string>('');
  const [corrEntityId, setCorrEntityId] = useState<string>('');
  const [showNewCatForm, setShowNewCatForm] = useState(false);
  const [corrEventType, setCorrEventType] = useState<EventType>('EXPENSE');
  const [corrNotes, setCorrNotes] = useState('');
  const [nextLifecycle, setNextLifecycle] = useState<TransactionLifecycleStatus>('POSTED');
  const [lifecycleReason, setLifecycleReason] = useState('');

  // Add manual transaction modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newTxnAccountId, setNewTxnAccountId] = useState('');
  const [newTxnSource, setNewTxnSource] = useState<SourceType>('MANUAL_ENTRY');
  const [newTxnDesc, setNewTxnDesc] = useState('');
  const [newTxnDate, setNewTxnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newTxnAmount, setNewTxnAmount] = useState('');
  const [newTxnDir, setNewTxnDir] = useState<TransactionDirection>('DEBIT');

  const requestSeqRef = useRef(0);
  const detailsReqSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  // Sync URL query params (?status=..., ?eventType=...) when arriving from Dashboard or Notifications
  useEffect(() => {
    const paramStatus = (searchParams.get('status') as StatusFilterValue | null) ?? '';
    const paramEventType = (searchParams.get('eventType') as EventType | null) ?? '';
    setStatusFilter((prev) => (prev === paramStatus ? prev : paramStatus));
    setEventType((prev) => (prev === paramEventType ? prev : paramEventType));
    setPage(1);
  }, [searchParams]);

  // Debounce search text cleanly (no delay on empty mount)
  useEffect(() => {
    if (q === debouncedQ) return;
    const handle = window.setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 200);
    return () => window.clearTimeout(handle);
  }, [q, debouncedQ]);

  // Escape closes drawer or modal
  useEffect(() => {
    if (!selectedDetails && !detailsLoading && !showAddModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAddModal) setShowAddModal(false);
        else {
          detailsReqSeqRef.current++;
          setDetailsLoading(false);
          setSelectedDetails(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedDetails, detailsLoading, showAddModal]);

  const loadReferenceData = useCallback(async () => {
    try {
      const [accs, cats, ents] = await Promise.all([
        accountsService.list(),
        categoriesService.getTree(),
        entitiesService.list(),
      ]);
      setAccounts(accs);
      setCategories(cats);
      setEntities(ents);
      setNewTxnAccountId((prev) => prev || accs[0]?.id || '');
    } catch {
      // Errors on main loadTransactions handle surfacing API failures cleanly
    }
  }, []);

  const loadTransactions = useCallback(async () => {
    const reqId = ++requestSeqRef.current;
    if (!hasLoadedOnceRef.current) {
      setInitialLoading(true);
    } else {
      setRefreshing(true);
    }
    setError(null);
    try {
      const txns = await transactionsService.search({
        q: debouncedQ || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        accountId: accountId || undefined,
        categoryId: categoryId || undefined,
        entityId: entityId || undefined,
        paymentMethod: paymentMethod || undefined,
        direction: direction || undefined,
        eventType: eventType || undefined,
        status: statusFilter || undefined,
        sortBy,
        page,
        limit: pageSize,
      });
      if (reqId !== requestSeqRef.current) return;
      hasLoadedOnceRef.current = true;
      setTransactions(txns);
      const meta = transactionsService.getLastPaginationMeta?.(txns) ?? null;
      setServerMeta(meta);
    } catch (err) {
      if (reqId !== requestSeqRef.current) return;
      setError(err instanceof ApiClientError ? err.message : 'Failed to load transactions');
    } finally {
      if (reqId === requestSeqRef.current) {
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, [
    debouncedQ,
    fromDate,
    toDate,
    accountId,
    categoryId,
    entityId,
    paymentMethod,
    direction,
    eventType,
    statusFilter,
    sortBy,
    page,
    pageSize,
  ]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  const loadAll = useCallback(async () => {
    await Promise.all([loadReferenceData(), loadTransactions()]);
  }, [loadReferenceData, loadTransactions]);

  const categoryById = useMemo(() => {
    const map = new Map<string, CategoryRecord>();
    for (const p of categories) {
      map.set(p.id, p);
      for (const c of p.children) {
        map.set(c.id, c);
      }
    }
    return map;
  }, [categories]);

  const inferCategoryEventTypeById = useCallback(
    (selectedCatId: string): EventType | null =>
      inferCategoryEventType(categoryById.get(selectedCatId)),
    [categoryById],
  );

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

  const categoryLabelMap = useMemo(
    () => new Map(flatCategories.map((c) => [c.id, c.label])),
    [flatCategories],
  );
  const accountNameMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );
  const entityNameMap = useMemo(
    () => new Map(entities.map((e) => [e.id, e.canonicalName])),
    [entities],
  );

  // When serverMeta exists, backend already filtered, sorted & sliced this page efficiently!
  // Otherwise (e.g. unit test mocks returning raw arrays), fall back cleanly to client-side pagination.
  const filteredTransactions = useMemo(() => {
    if (serverMeta) return transactions;

    const categoryFilterIds =
      categoryId && categoryId !== 'UNCATEGORIZED'
        ? buildCategoryFilterIds(categories, categoryId)
        : null;

    const base = transactions.filter((t) => {
      if (direction && t.direction !== direction) return false;
      if (paymentMethod && t.paymentMethod !== paymentMethod) return false;
      if (entityId && t.entityId !== entityId) return false;
      if (categoryId === 'UNCATEGORIZED' && t.categoryId !== null) return false;
      if (categoryFilterIds && (!t.categoryId || !categoryFilterIds.has(t.categoryId))) return false;
      if (
        statusFilter === 'PENDING_REVIEW' &&
        t.status !== 'NEEDS_REVIEW' &&
        t.status !== 'SUGGESTED' &&
        t.status !== 'UNKNOWN'
      ) {
        return false;
      }
      if (statusFilter && statusFilter !== 'PENDING_REVIEW' && t.status !== statusFilter) {
        return false;
      }
      return true;
    });

    base.sort((a, b) => {
      if (sortBy === 'DATE_ASC') {
        return new Date(a.transactionDate).getTime() - new Date(b.transactionDate).getTime();
      }
      if (sortBy === 'AMOUNT_DESC') {
        return Number(b.amount) - Number(a.amount);
      }
      if (sortBy === 'AMOUNT_ASC') {
        return Number(a.amount) - Number(b.amount);
      }
      return new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime();
    });
    return base;
  }, [transactions, serverMeta, categories, direction, paymentMethod, entityId, categoryId, statusFilter, sortBy]);

  const totalCount = serverMeta ? serverMeta.total : filteredTransactions.length;
  const totalPages = serverMeta
    ? Math.max(1, serverMeta.totalPages)
    : Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  const safePage = serverMeta ? Math.min(serverMeta.page, totalPages) : Math.min(page, totalPages);

  const pagedTransactions = useMemo(() => {
    if (serverMeta) return filteredTransactions;
    const start = (safePage - 1) * pageSize;
    return filteredTransactions.slice(start, start + pageSize);
  }, [filteredTransactions, serverMeta, safePage, pageSize]);

  const summaryStats = useMemo(() => {
    if (serverMeta) {
      return {
        creditTotal: serverMeta.creditTotal ?? '0.00',
        debitTotal: serverMeta.debitTotal ?? '0.00',
        needsReviewCount: serverMeta.needsReviewCount ?? 0,
      };
    }
    const active = filteredTransactions.filter(
      (t) => t.lifecycleStatus !== 'REVERSED' && t.lifecycleStatus !== 'CANCELLED',
    );
    const credits = sumDecimals(active.filter((t) => t.direction === 'CREDIT').map((t) => t.amount));
    const debits = sumDecimals(active.filter((t) => t.direction === 'DEBIT').map((t) => t.amount));
    const needsReview = filteredTransactions.filter(
      (t) => t.status === 'NEEDS_REVIEW' || t.status === 'SUGGESTED' || t.status === 'UNKNOWN',
    ).length;
    return {
      creditTotal: credits.toFixed(2),
      debitTotal: debits.toFixed(2),
      needsReviewCount: needsReview,
    };
  }, [serverMeta, filteredTransactions]);

  const hasActiveFilters = Boolean(
    q ||
      fromDate ||
      toDate ||
      accountId ||
      categoryId ||
      entityId ||
      paymentMethod ||
      direction ||
      eventType ||
      statusFilter,
  );

  const handleResetFilters = () => {
    setQ('');
    setDebouncedQ('');
    setFromDate('');
    setToDate('');
    setAccountId('');
    setCategoryId('');
    setEntityId('');
    setPaymentMethod('');
    setDirection('');
    setEventType('');
    setStatusFilter('');
    setSortBy('DATE_DESC');
    setPage(1);
    if (searchParams.has('status') || searchParams.has('eventType')) {
      setSearchParams({}, { replace: true });
    }
  };

  const closeDetailsDrawer = () => {
    detailsReqSeqRef.current++;
    setDetailsLoading(false);
    setSelectedDetails(null);
  };

  const openDetails = async (id: string, preserveMessage = false) => {
    const reqId = ++detailsReqSeqRef.current;
    setDetailsLoading(true);
    if (!preserveMessage) {
      setActionError(null);
      setActionMsg(null);
    }
    try {
      const det = await transactionsService.getDetails(id);
      if (reqId !== detailsReqSeqRef.current) return;
      setSelectedDetails(det);
      setEditNormalizedDesc(det.canonical.normalizedDescription);
      setEditDetailNotes('');
      setCorrCategoryId(det.canonical.categoryId ?? '');
      setCorrEntityId(det.canonical.entityId ?? '');
      setCorrEventType(det.canonical.eventType);
      setCorrNotes('');
      setNextLifecycle(det.canonical.lifecycleStatus);
      setLifecycleReason('');
    } catch (err) {
      if (reqId !== detailsReqSeqRef.current) return;
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to load details');
    } finally {
      if (reqId === detailsReqSeqRef.current) {
        setDetailsLoading(false);
      }
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectPage = () => {
    const pageIds = pagedTransactions.map((t) => t.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleBulkApply = async () => {
    if (selectedIds.size === 0) return;
    if (bulkCategoryId === BULK_KEEP && bulkEntityId === BULK_KEEP && !bulkEventType) {
      setBulkError(
        'Choose at least one change (Category, Entity, or Event Type) before applying a bulk update.',
      );
      return;
    }
    setBulkRunning(true);
    setBulkError(null);
    setBulkNotice(null);
    try {
      const categoryPayload =
        bulkCategoryId === BULK_KEEP
          ? undefined
          : bulkCategoryId === BULK_CLEAR
            ? null
            : bulkCategoryId;
      const entityPayload =
        bulkEntityId === BULK_KEEP
          ? undefined
          : bulkEntityId === BULK_CLEAR
            ? null
            : bulkEntityId;

      const res = await transactionsService.bulkCorrect({
        transactionIds: Array.from(selectedIds),
        categoryId: categoryPayload,
        entityId: entityPayload,
        eventType: bulkEventType || undefined,
        overrideConfirmed: bulkOverrideConfirmed,
        notes: 'Bulk recategorization from Transactions tracker',
      });
      const msg =
        `Updated ${res.updatedCount} of ${res.requestedCount} transaction(s)` +
        (res.skippedCount > 0 ? ` (${res.skippedCount} skipped — already user-confirmed).` : '.');
      if (res.updatedCount === 0 && res.skippedCount > 0) {
        setBulkError(
          `${msg} Enable "Overwrite already confirmed rows" above if you want to modify them.`,
        );
        notify({ type: 'warning', title: 'No transactions updated', message: msg });
      } else {
        setBulkNotice(msg);
        notify({ type: 'success', title: 'Bulk update complete', message: msg });
        setSelectedIds(new Set());
        setBulkCategoryId(BULK_KEEP);
        setBulkEntityId(BULK_KEEP);
        setBulkEventType('');
        await loadTransactions();
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Bulk recategorization failed';
      setBulkError(msg);
      notify({ type: 'error', title: 'Bulk update failed', message: msg });
    } finally {
      setBulkRunning(false);
    }
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExportingFormat(format);
    setBulkError(null);
    try {
      await transactionsService.exportTransactions(format, {
        q: debouncedQ || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        accountId: accountId || undefined,
        categoryId: categoryId || undefined,
        entityId: entityId || undefined,
        paymentMethod: paymentMethod || undefined,
        direction: direction || undefined,
        eventType: eventType || undefined,
        status: statusFilter || undefined,
      });
      notify({
        type: 'success',
        title: `Exported ${format.toUpperCase()}`,
        message: `Downloaded ${totalCount} matching transaction(s).`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : `Failed to export ${format.toUpperCase()}`;
      setBulkError(msg);
      notify({ type: 'error', title: 'Export failed', message: msg });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleUpdateDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetails || savingAction) return;
    setSavingAction('details');
    setActionError(null);
    setActionMsg(null);
    try {
      await transactionsService.updateDetails(selectedDetails.canonical.id, {
        normalizedDescription: editNormalizedDesc.trim() || undefined,
        notes: editDetailNotes.trim() || null,
      });
      const msg = 'Updated normalized transaction details (source payload preserved).';
      setActionMsg(msg);
      notify({ type: 'success', title: 'Transaction details updated', message: msg });
      await Promise.all([openDetails(selectedDetails.canonical.id, true), loadTransactions()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Detail update failed';
      setActionError(msg);
      notify({ type: 'error', title: 'Detail update failed', message: msg });
    } finally {
      setSavingAction(null);
    }
  };

  const handleCorrect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetails || savingAction) return;
    setSavingAction('correction');
    setActionError(null);
    setActionMsg(null);
    try {
      await transactionsService.correctClassification(selectedDetails.canonical.id, {
        mode: corrMode,
        categoryId: corrCategoryId || null,
        entityId: corrEntityId || null,
        eventType: corrEventType,
        notes: corrNotes || undefined,
      });
      const msg =
        corrMode === 'SINGLE_TRANSACTION'
          ? 'Saved transaction-specific classification correction.'
          : 'Saved correction and created reusable rule for future transactions.';
      setActionMsg(msg);
      notify({
        type: 'success',
        title: corrMode === 'SINGLE_TRANSACTION' ? 'Classification saved' : 'Classification & rule saved',
        message: msg,
      });
      await Promise.all([openDetails(selectedDetails.canonical.id, true), loadTransactions()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Correction failed';
      setActionError(msg);
      notify({ type: 'error', title: 'Correction failed', message: msg });
    } finally {
      setSavingAction(null);
    }
  };

  const handleEntityAction = async (confirm: boolean) => {
    if (!selectedDetails || !selectedDetails.canonical.entityId || savingAction) return;
    setSavingAction('entity');
    setActionError(null);
    try {
      if (confirm) {
        await entitiesService.confirmTransactionEntity(
          selectedDetails.canonical.id,
          selectedDetails.canonical.entityId,
          true,
        );
        setActionMsg('Entity match confirmed.');
        notify({ type: 'success', title: 'Entity confirmed', message: 'Merchant/payee match verified.' });
      } else {
        await entitiesService.rejectTransactionEntity(selectedDetails.canonical.id, null);
        setActionMsg('Entity match rejected.');
        notify({ type: 'info', title: 'Entity rejected', message: 'Proposed entity match cleared.' });
      }
      await Promise.all([openDetails(selectedDetails.canonical.id, true), loadTransactions()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Entity action failed';
      setActionError(msg);
      notify({ type: 'error', title: 'Entity update failed', message: msg });
    } finally {
      setSavingAction(null);
    }
  };

  const handleLifecycleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetails || !lifecycleReason.trim() || savingAction) return;
    setSavingAction('lifecycle');
    setActionError(null);
    try {
      await transactionsService.updateLifecycle(selectedDetails.canonical.id, {
        newStatus: nextLifecycle,
        reason: lifecycleReason.trim(),
      });
      const msg = `Lifecycle updated to ${nextLifecycle}.`;
      setActionMsg(msg);
      setLifecycleReason('');
      notify({ type: 'success', title: 'Lifecycle updated', message: msg });
      await Promise.all([openDetails(selectedDetails.canonical.id, true), loadTransactions()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Lifecycle transition failed';
      setActionError(msg);
      notify({ type: 'error', title: 'Lifecycle update failed', message: msg });
    } finally {
      setSavingAction(null);
    }
  };

  const handleCreateManualTxn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTxnAccountId) {
      setActionError('Create an account in Accounts & Settings before submitting transactions.');
      return;
    }
    if (savingAction) return;
    setSavingAction('manual');
    setActionError(null);
    try {
      await transactionsService.submit({
        accountId: newTxnAccountId,
        sourceType: newTxnSource,
        description: newTxnDesc,
        date: newTxnDate,
        amount: newTxnAmount,
        direction: newTxnDir,
      });
      setShowAddModal(false);
      notify({
        type: 'success',
        title: 'Transaction recorded',
        message: `${newTxnDesc} (${newTxnDir} ${newTxnAmount}) added to ledger.`,
      });
      setNewTxnDesc('');
      setNewTxnAmount('');
      await loadTransactions();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to submit transaction';
      setActionError(msg);
      notify({ type: 'error', title: 'Submit failed', message: msg });
    } finally {
      setSavingAction(null);
    }
  };

  const displayCurrency = transactions[0]?.currency ?? accounts[0]?.currency ?? 'INR';
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Transactions</h1>
          <p className="mt-1 text-sm text-stone-600">
            Inspect canonical ledger entries, review flags, source records, and classification
            evidence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingFormat !== null || totalCount === 0}
            onClick={() => void handleExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            {exportingFormat === 'csv' ? <ProcessingLogo size="xs" /> : <Download className="h-3.5 w-3.5" />}
            {exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== null || totalCount === 0}
            onClick={() => void handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            {exportingFormat === 'xlsx' ? <ProcessingLogo size="xs" /> : <Download className="h-3.5 w-3.5" />}
            {exportingFormat === 'xlsx' ? 'Exporting...' : 'Export Excel'}
          </button>
          <button
            type="button"
            onClick={() => {
              setActionError(null);
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F5E4E] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0B4A3D]"
          >
            <Plus className="h-4 w-4" />
            Submit Transaction
          </button>
        </div>
      </div>

      {/* Filters */}
      <Card
        title="Filter & Sort Ledger"
        subtitle="Narrow down transactions by account, category, review status, payment method, or date range."
        action={
          hasActiveFilters ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Filters
            </button>
          ) : undefined
        }
      >
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="txn-filter-q" className="block text-[11px] font-semibold text-stone-800">
              Search Text / Reference
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-stone-400" />
              <input
                id="txn-filter-q"
                type="text"
                aria-label="Search description or reference"
                placeholder="Search description, merchant, or UTR..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white py-2 pl-8 pr-3 text-xs text-stone-900 placeholder-stone-400 outline-none focus:border-[#0F5E4E]"
              />
            </div>
            <p className="text-[10px] text-stone-500">Match narration, payee name, or UTR/reference</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-account" className="block text-[11px] font-semibold text-stone-800">
              Account
            </label>
            <select
              id="txn-filter-account"
              aria-label="Filter by account"
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-stone-500">Isolate a single bank, UPI wallet, or card</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-category" className="block text-[11px] font-semibold text-stone-800">
              Category
            </label>
            <select
              id="txn-filter-category"
              aria-label="Filter by category"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All categories</option>
              <option value="UNCATEGORIZED">Uncategorized only</option>
              {flatCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-stone-500">Filter by spend bucket or find uncategorized</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-entity" className="block text-[11px] font-semibold text-stone-800">
              Entity / Merchant
            </label>
            <select
              id="txn-filter-entity"
              aria-label="Filter by entity"
              value={entityId}
              onChange={(e) => {
                setEntityId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All entities / merchants</option>
              {entities.map((ent) => (
                <option key={ent.id} value={ent.id}>
                  {ent.canonicalName}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-stone-500">Show entries linked to a recognized payee</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-direction" className="block text-[11px] font-semibold text-stone-800">
              Money Flow (Direction)
            </label>
            <select
              id="txn-filter-direction"
              aria-label="Filter by direction"
              value={direction}
              onChange={(e) => {
                setDirection(e.target.value as '' | TransactionDirection);
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All directions (Debit & Credit)</option>
              <option value="DEBIT">DEBIT only</option>
              <option value="CREDIT">CREDIT only</option>
            </select>
            <p className="text-[10px] text-stone-500">Compare money paid out (Debit) vs received (Credit)</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-event" className="block text-[11px] font-semibold text-stone-800">
              Transaction Type (Event)
            </label>
            <select
              id="txn-filter-event"
              aria-label="Filter by event type"
              value={eventType}
              onChange={(e) => {
                const next = e.target.value as '' | EventType;
                setEventType(next);
                setPage(1);
                setSearchParams(
                  (prev) => {
                    const nextParams = new URLSearchParams(prev);
                    if (next) nextParams.set('eventType', next);
                    else nextParams.delete('eventType');
                    return nextParams;
                  },
                  { replace: true },
                );
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All event types</option>
              {EVENT_TYPES.map((ev) => (
                <option key={ev} value={ev}>
                  {ev.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-stone-500">Separate expenses, income, transfers, or refunds</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-status" className="block text-[11px] font-semibold text-stone-800">
              Review & Confidence Status
            </label>
            <select
              id="txn-filter-status"
              aria-label="Filter by classification status"
              value={statusFilter}
              onChange={(e) => {
                const next = e.target.value as StatusFilterValue;
                setStatusFilter(next);
                setPage(1);
                setSearchParams(
                  (prev) => {
                    const nextParams = new URLSearchParams(prev);
                    if (next) nextParams.set('status', next);
                    else nextParams.delete('status');
                    return nextParams;
                  },
                  { replace: true },
                );
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All confidence statuses</option>
              <option value="PENDING_REVIEW">All Pending Review (Review / Suggested / Unknown)</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="MATCHED">MATCHED</option>
              <option value="SUGGESTED">SUGGESTED</option>
              <option value="NEEDS_REVIEW">NEEDS REVIEW</option>
              <option value="UNKNOWN">UNKNOWN</option>
            </select>
            <p className="text-[10px] text-stone-500">Find items needing manual review or verification</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-method" className="block text-[11px] font-semibold text-stone-800">
              Payment Method
            </label>
            <select
              id="txn-filter-method"
              aria-label="Filter by payment method"
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value as '' | PaymentMethod);
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All payment methods</option>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-stone-500">Filter by rail: UPI, Card, NEFT, IMPS, ATM, etc.</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-from" className="block text-[11px] font-semibold text-stone-800">
              From Date
            </label>
            <input
              id="txn-filter-from"
              type="date"
              aria-label="Filter from date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            />
            <p className="text-[10px] text-stone-500">Include transactions on or after this date</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-to" className="block text-[11px] font-semibold text-stone-800">
              To Date
            </label>
            <input
              id="txn-filter-to"
              type="date"
              aria-label="Filter to date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            />
            <p className="text-[10px] text-stone-500">Include transactions on or before this date</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="txn-filter-sort" className="block text-[11px] font-semibold text-stone-800">
              Sort Order
            </label>
            <select
              id="txn-filter-sort"
              aria-label="Sort transactions"
              value={sortBy}
              onChange={(e) => {
                setSortBy(
                  e.target.value as 'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC',
                );
                setPage(1);
              }}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="DATE_DESC">Sort: Newest first</option>
              <option value="DATE_ASC">Sort: Oldest first</option>
              <option value="AMOUNT_DESC">Sort: Highest amount</option>
              <option value="AMOUNT_ASC">Sort: Lowest amount</option>
            </select>
            <p className="text-[10px] text-stone-500">Reorder matching ledger entries across pages</p>
          </div>
        </div>
      </Card>

      {/* Filtered Summary Strip */}
      {!initialLoading && !error && totalCount > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-stone-500">Matching Transactions</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-stone-900 tabular-nums">
              {totalCount.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-stone-500">Total Credits</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-emerald-700 tabular-nums">
              +{formatCurrency(summaryStats.creditTotal, displayCurrency)}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-stone-500">Total Debits</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-stone-900 tabular-nums">
              -{formatCurrency(summaryStats.debitTotal, displayCurrency)}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-stone-500">Awaiting Review</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-amber-700 tabular-nums">
              {summaryStats.needsReviewCount.toLocaleString()}
            </p>
          </div>
        </div>
      )}

      {bulkNotice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span>{bulkNotice}</span>
          <button type="button" onClick={() => setBulkNotice(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}
      {bulkError && <ErrorState message={bulkError} />}

      {selectedIds.size > 0 && (
        <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/90 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-teal-900">
              {selectedIds.size} transaction(s) selected for bulk edit
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-teal-900">
              <input
                type="checkbox"
                checked={bulkOverrideConfirmed}
                onChange={(e) => setBulkOverrideConfirmed(e.target.checked)}
                className="rounded border-teal-400 accent-[#0F5E4E]"
              />
              Overwrite already confirmed rows
            </label>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="bulk-target-category" className="block text-[10px] font-semibold uppercase tracking-wide text-teal-900">
                Category
              </label>
              <select
                id="bulk-target-category"
                aria-label="Bulk target category"
                value={bulkCategoryId}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setBulkCategoryId(nextCat);
                  if (nextCat !== BULK_KEEP && nextCat !== BULK_CLEAR) {
                    const inferred = inferCategoryEventTypeById(nextCat);
                    if (inferred) setBulkEventType(inferred);
                  }
                }}
                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
              >
                <option value={BULK_KEEP}>Keep existing category</option>
                <option value={BULK_CLEAR}>Uncategorized (clear)</option>
                {flatCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="bulk-event-type" className="block text-[10px] font-semibold uppercase tracking-wide text-teal-900">
                Event Type (Dashboard Bucket)
              </label>
              <select
                id="bulk-event-type"
                aria-label="Bulk event type"
                value={bulkEventType}
                onChange={(e) => setBulkEventType(e.target.value as '' | EventType)}
                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
              >
                <option value="">Keep existing event type</option>
                {EVENT_TYPES.map((ev) => (
                  <option key={ev} value={ev}>
                    {ev}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="bulk-entity" className="block text-[10px] font-semibold uppercase tracking-wide text-teal-900">
                Entity / Merchant
              </label>
              <select
                id="bulk-entity"
                aria-label="Bulk target entity"
                value={bulkEntityId}
                onChange={(e) => setBulkEntityId(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
              >
                <option value={BULK_KEEP}>Keep existing entity</option>
                <option value={BULK_CLEAR}>Unidentified (clear entity)</option>
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.canonicalName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-2">
              <button
                type="button"
                disabled={bulkRunning}
                onClick={() => void handleBulkApply()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F5E4E] px-3 py-1.5 font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-50"
              >
                {bulkRunning && <ProcessingLogo size="xs" tone="light" />}
                {bulkRunning ? 'Applying...' : 'Apply Bulk Update'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50"
              >
                Clear
              </button>
            </div>
          </div>
          {bulkCategoryId !== BULK_KEEP &&
            bulkCategoryId !== BULK_CLEAR &&
            !bulkEventType &&
            isMultiEventCategory(categoryById.get(bulkCategoryId)) && (
              <p className="text-[11px] text-amber-800">
                Note: This category spans multiple Dashboard flows. Choose an explicit{' '}
                <strong>Event Type</strong> (such as EXPENSE, INCOME, INTERNAL_TRANSFER, or
                LOAN_REPAYMENT) if you want these entries moved into a specific Dashboard bucket.
              </p>
            )}
        </div>
      )}

      {/* Transactions Table */}
      {initialLoading ? (
        <LoadingState label="Loading transactions ledger..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : totalCount === 0 ? (
        <EmptyState
          title="No matching transactions"
          description={
            hasActiveFilters
              ? 'No transactions match your current filters. Reset filters or broaden your search.'
              : 'Import bank, UPI, or card statements in the Import Center or submit a transaction.'
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                Reset Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <Card
          title={`Transactions (${totalCount.toLocaleString()})`}
          subtitle={`Page ${safePage} of ${totalPages} · ${pageSize} per page`}
          action={
            <div className="flex items-center gap-3 text-xs">
              {refreshing && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F5E4E]">
                  <ProcessingLogo size="xs" />
                  Updating...
                </span>
              )}
              <label className="flex items-center gap-1.5 text-stone-600">
                <span>Rows:</span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs text-stone-800 focus:border-[#0F5E4E] focus:outline-none"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          }
        >
          <div className={`overflow-x-auto transition-opacity ${refreshing ? 'opacity-60' : ''}`}>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="pb-2.5 pr-2">
                    <input
                      type="checkbox"
                      aria-label="Select all transactions on page"
                      checked={
                        pagedTransactions.length > 0 &&
                        pagedTransactions.every((t) => selectedIds.has(t.id))
                      }
                      onChange={handleToggleSelectPage}
                      className="rounded border-stone-300 accent-[#0F5E4E]"
                    />
                  </th>
                  <th className="pb-2.5 pr-3 font-medium">Date</th>
                  <th className="pb-2.5 pr-3 font-medium">Description</th>
                  <th className="pb-2.5 pr-3 font-medium">Account</th>
                  <th className="pb-2.5 pr-3 font-medium">Entity</th>
                  <th className="pb-2.5 pr-3 font-medium">Event</th>
                  <th className="pb-2.5 pr-3 font-medium">Category</th>
                  <th className="pb-2.5 pr-3 font-medium">Status</th>
                  <th className="pb-2.5 pr-3 font-medium">Lifecycle</th>
                  <th className="pb-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/80">
                {pagedTransactions.map((txn) => {
                  const isUncertain =
                    txn.status === 'UNKNOWN' ||
                    txn.status === 'NEEDS_REVIEW' ||
                    txn.status === 'SUGGESTED';
                  return (
                    <tr
                      key={txn.id}
                      onClick={() => void openDetails(txn.id)}
                      className="cursor-pointer transition-colors hover:bg-stone-50"
                    >
                      <td
                        className="py-3 pr-2"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select transaction ${txn.originalDescription}`}
                          checked={selectedIds.has(txn.id)}
                          onChange={() => handleToggleSelect(txn.id)}
                          className="rounded border-stone-300 accent-[#0F5E4E]"
                        />
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap text-stone-600">
                        {formatDateShort(txn.transactionDate)}
                      </td>
                      <td className="min-w-[200px] max-w-[280px] py-3 pr-3">
                        <p className="truncate font-medium text-stone-900" title={txn.originalDescription}>
                          {txn.originalDescription}
                        </p>
                        <p className="font-mono text-[10px] text-stone-500">
                          {txn.paymentMethod}
                          {txn.paymentReference ? ` · Ref: ${txn.paymentReference}` : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap text-stone-700">
                        {accountNameMap.get(txn.accountId) ?? txn.accountId.slice(0, 8)}
                      </td>
                      <td className="py-3 pr-3 text-stone-700">
                        {txn.entityId ? (
                          <span className="inline-flex items-center gap-1">
                            {entityNameMap.get(txn.entityId) ?? 'Entity'}
                            {!txn.isUserConfirmed && txn.status === 'SUGGESTED' && (
                              <span className="text-[10px] text-amber-700">(Suggested)</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-stone-400">Unidentified</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <EventBadge eventType={txn.eventType} />
                      </td>
                      <td className="py-3 pr-3">
                        {txn.categoryId ? (
                          <span className="text-stone-800">
                            {categoryLabelMap.get(txn.categoryId) ?? 'Category'}
                          </span>
                        ) : txn.status === 'SUGGESTED' ? (
                          <span className="text-[#0F5E4E]">Suggested (Review)</span>
                        ) : (
                          <span className="text-amber-700">Uncategorized</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={txn.status} />
                          {isUncertain && (
                            <AlertTriangle
                              aria-label="Requires user review"
                              className="h-3.5 w-3.5 text-amber-600"
                            />
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <LifecycleBadge lifecycle={txn.lifecycleStatus} />
                      </td>
                      <td
                        className={`py-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                          txn.direction === 'CREDIT' ? 'text-emerald-700' : 'text-stone-900'
                        }`}
                      >
                        {txn.direction === 'CREDIT' ? '+' : '-'}
                        {formatCurrency(txn.amount, txn.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3 text-xs text-stone-600">
            <span>
              Showing {((safePage - 1) * pageSize + 1).toLocaleString()}–
              {Math.min(safePage * pageSize, totalCount).toLocaleString()} of{' '}
              {totalCount.toLocaleString()}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>

              {pageNumbers.map((item, idx) =>
                item === 'ellipsis' ? (
                  <span key={`e-${idx}`} className="px-1.5 text-stone-400">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    aria-current={item === safePage ? 'page' : undefined}
                    onClick={() => setPage(item)}
                    className={`min-w-7 rounded-md border px-2 py-1 font-mono text-xs transition ${
                      item === safePage
                        ? 'border-[#0F5E4E] bg-[#0F5E4E] font-semibold text-white'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Detail & Correction Drawer */}
      {(selectedDetails || detailsLoading) && (
        <div
          onClick={closeDetailsDrawer}
          className="fixed inset-0 z-50 flex justify-end bg-stone-900/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-full w-full max-w-2xl overflow-y-auto border-l border-stone-200 bg-[#FAFAF8] p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between border-b border-stone-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-stone-900">Transaction Details</h2>
                {selectedDetails && (
                  <p className="font-mono text-xs text-stone-500">{selectedDetails.canonical.id}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close detail drawer"
                onClick={closeDetailsDrawer}
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200 hover:text-stone-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailsLoading ? (
              <LoadingState label="Loading decision evidence & source records..." />
            ) : (
              selectedDetails && (
                <div className="space-y-5 text-xs">
                  {actionMsg && (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 font-medium text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{actionMsg}</span>
                    </div>
                  )}
                  {actionError && <ErrorState message={actionError} />}

                  {!selectedDetails.canonical.isUserConfirmed &&
                    selectedDetails.canonical.status !== 'VERIFIED' && (
                      <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <div>
                          <p className="font-semibold">
                            Status: {selectedDetails.canonical.status} — Not yet user-confirmed
                          </p>
                          <p className="text-amber-800">
                            Engine suggestions are never treated as confirmed facts until verified.
                          </p>
                        </div>
                      </div>
                    )}

                  {/* Summary grid */}
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-white p-4">
                    <div>
                      <p className="text-stone-500">Amount</p>
                      <p className="font-mono text-base font-bold text-stone-900 tabular-nums">
                        {selectedDetails.canonical.direction}{' '}
                        {formatCurrency(
                          selectedDetails.canonical.amount,
                          selectedDetails.canonical.currency,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Status & Lifecycle</p>
                      <div className="mt-1 flex items-center gap-2">
                        <StatusBadge status={selectedDetails.canonical.status} />
                        <LifecycleBadge lifecycle={selectedDetails.canonical.lifecycleStatus} />
                      </div>
                    </div>
                    <div className="col-span-2">
                      <p className="text-stone-500">Original Description</p>
                      <p className="mt-0.5 font-medium text-stone-900">
                        {selectedDetails.canonical.originalDescription}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Entity</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-medium text-stone-900">
                          {selectedDetails.canonical.entityId
                            ? entityNameMap.get(selectedDetails.canonical.entityId) ??
                              selectedDetails.canonical.entityId
                            : 'Unidentified'}
                        </span>
                        {selectedDetails.canonical.entityId && (
                          <>
                            <button
                              type="button"
                              disabled={savingAction !== null}
                              onClick={() => void handleEntityAction(true)}
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={savingAction !== null}
                              onClick={() => void handleEntityAction(false)}
                              className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div>
                      <p className="text-stone-500">Payment Method / Ref</p>
                      <p className="mt-0.5 text-stone-800">
                        {selectedDetails.canonical.paymentMethod} ·{' '}
                        {selectedDetails.canonical.paymentReference ?? 'None'}
                      </p>
                    </div>
                    {(() => {
                      const currentClf =
                        selectedDetails.classifications.find((c) => c.isCurrent) ??
                        selectedDetails.classifications[0];
                      const catEv = selectedDetails.evidence.find(
                        (e) => e.stage === 'CATEGORY_CLASSIFICATION',
                      );
                      const evUsed = (catEv?.evidenceUsed ?? {}) as {
                        ruleName?: string;
                        ruleVersionNumber?: number;
                        suggestedCategory?: { id: string; name: string } | null;
                      };
                      const ruleId = currentClf?.appliedRuleId ?? catEv?.matchingRuleId ?? null;
                      const ruleVersionId =
                        currentClf?.appliedRuleVersionId ?? catEv?.matchingRuleVersionId ?? null;
                      return (
                        <>
                          <div>
                            <p className="text-stone-500">Category</p>
                            <p className="mt-0.5 font-medium text-stone-900">
                              {selectedDetails.canonical.categoryId
                                ? categoryLabelMap.get(selectedDetails.canonical.categoryId) ??
                                  selectedDetails.canonical.categoryId
                                : 'Uncategorized'}
                            </p>
                            {!selectedDetails.canonical.categoryId && evUsed.suggestedCategory && (
                              <button
                                type="button"
                                onClick={() => setCorrCategoryId(evUsed.suggestedCategory!.id)}
                                className="mt-1 inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-[#0F5E4E] hover:bg-teal-100"
                              >
                                Use suggestion: {evUsed.suggestedCategory.name}
                              </button>
                            )}
                          </div>
                          <div>
                            <p className="text-stone-500">Applied Rule & Version</p>
                            {ruleId ? (
                              <p className="mt-0.5 font-medium text-[#0F5E4E]">
                                {evUsed.ruleName ?? `Rule ${ruleId.slice(0, 8)}`}
                                {evUsed.ruleVersionNumber ? ` (v${evUsed.ruleVersionNumber})` : ''}
                                {ruleVersionId ? (
                                  <span className="block font-mono text-[10px] font-normal text-stone-500">
                                    Ver: {ruleVersionId}
                                  </span>
                                ) : null}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-stone-500">None (System / Auto)</p>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  {/* Edit Normalized Details Form */}
                  <form
                    onSubmit={handleUpdateDetails}
                    className="space-y-2.5 rounded-xl border border-stone-200 bg-white p-4"
                  >
                    <h3 className="text-sm font-semibold text-stone-900">
                      Edit Transaction Details (Source Raw Values Preserved)
                    </h3>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-medium text-stone-700">
                          Normalized Description
                        </label>
                        <input
                          type="text"
                          aria-label="Normalized Description"
                          value={editNormalizedDesc}
                          onChange={(e) => setEditNormalizedDesc(e.target.value)}
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-medium text-stone-700">Audit Note</label>
                        <input
                          type="text"
                          aria-label="Audit Note"
                          value={editDetailNotes}
                          onChange={(e) => setEditDetailNotes(e.target.value)}
                          placeholder="Optional clarification"
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={savingAction !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
                    >
                      {savingAction === 'details' && <ProcessingLogo size="xs" />}
                      {savingAction === 'details' ? 'Saving...' : 'Save Detail Changes'}
                    </button>
                  </form>

                  {/* Classification Correction Form */}
                  <form
                    onSubmit={handleCorrect}
                    className="space-y-3 rounded-xl border border-stone-200 bg-white p-4"
                  >
                    <h3 className="text-sm font-semibold text-stone-900">
                      Review & Correct Classification
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-medium text-stone-700">
                          Operation Scope
                        </label>
                        <select
                          value={corrMode}
                          onChange={(e) =>
                            setCorrMode(
                              e.target.value as 'SINGLE_TRANSACTION' | 'CREATE_REUSABLE_RULE',
                            )
                          }
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                        >
                          <option value="SINGLE_TRANSACTION">
                            Correct this transaction only
                          </option>
                          <option value="CREATE_REUSABLE_RULE">
                            Correct & create reusable rule
                          </option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block font-medium text-stone-700">Event Type</label>
                        <select
                          value={corrEventType}
                          onChange={(e) => setCorrEventType(e.target.value as EventType)}
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                        >
                          {EVENT_TYPES.map((ev) => (
                            <option key={ev} value={ev}>
                              {ev}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="block font-medium text-stone-700">Category</label>
                          <button
                            type="button"
                            onClick={() => setShowNewCatForm((v) => !v)}
                            className="text-[11px] font-medium text-[#0F5E4E] hover:underline"
                          >
                            {showNewCatForm ? 'Hide' : '+ New Expense Category'}
                          </button>
                        </div>
                        <select
                          aria-label="Correction category"
                          value={corrCategoryId}
                          onChange={(e) => {
                            const nextCat = e.target.value;
                            setCorrCategoryId(nextCat);
                            if (nextCat) {
                              const inferred = inferCategoryEventTypeById(nextCat);
                              if (inferred) setCorrEventType(inferred);
                            }
                          }}
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                        >
                          <option value="">Uncategorized</option>
                          {flatCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block font-medium text-stone-700">
                          Entity / Merchant
                        </label>
                        <select
                          aria-label="Correction entity"
                          value={corrEntityId}
                          onChange={(e) => setCorrEntityId(e.target.value)}
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                        >
                          <option value="">Unidentified</option>
                          {entities.map((ent) => (
                            <option key={ent.id} value={ent.id}>
                              {ent.canonicalName}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block font-medium text-stone-700">Notes</label>
                        <input
                          type="text"
                          value={corrNotes}
                          onChange={(e) => setCorrNotes(e.target.value)}
                          placeholder="Reason for correction"
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                        />
                      </div>
                    </div>
                    {showNewCatForm && (
                      <QuickCategoryForm
                        categories={categories}
                        onCancel={() => setShowNewCatForm(false)}
                        onCreated={async (created) => {
                          const updatedTree = await categoriesService.getTree();
                          setCategories(updatedTree);
                          setCorrCategoryId(created.id);
                          const inferred = inferCategoryEventType(created);
                          if (inferred) setCorrEventType(inferred);
                          setShowNewCatForm(false);
                          setActionMsg(`Created category "${created.name}".`);
                        }}
                      />
                    )}
                    <button
                      type="submit"
                      disabled={savingAction !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-3.5 py-2 font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-50"
                    >
                      {savingAction === 'correction' && <ProcessingLogo size="xs" tone="light" />}
                      {savingAction === 'correction' ? 'Saving...' : 'Save Confirmed Correction'}
                    </button>
                  </form>

                  {/* Lifecycle transition */}
                  <form
                    onSubmit={handleLifecycleUpdate}
                    className="space-y-3 rounded-xl border border-stone-200 bg-white p-4"
                  >
                    <h3 className="text-sm font-semibold text-stone-900">Lifecycle Transition</h3>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <select
                        aria-label="Next lifecycle status"
                        value={nextLifecycle}
                        onChange={(e) =>
                          setNextLifecycle(e.target.value as TransactionLifecycleStatus)
                        }
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                      >
                        <option value="PENDING">PENDING</option>
                        <option value="POSTED">POSTED</option>
                        <option value="REVERSED">REVERSED</option>
                        <option value="CANCELLED">CANCELLED</option>
                      </select>
                      <input
                        type="text"
                        required
                        placeholder="Transition reason"
                        value={lifecycleReason}
                        onChange={(e) => setLifecycleReason(e.target.value)}
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none sm:col-span-2"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingAction !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
                    >
                      {savingAction === 'lifecycle' && <ProcessingLogo size="xs" />}
                      {savingAction === 'lifecycle' ? 'Applying...' : 'Apply Lifecycle Update'}
                    </button>
                  </form>

                  {/* Decision Evidence */}
                  <div className="rounded-xl border border-stone-200 bg-white p-4">
                    <h3 className="mb-2 text-sm font-semibold text-stone-900">
                      Decision Evidence Trail ({selectedDetails.evidence.length})
                    </h3>
                    <ul className="space-y-2">
                      {selectedDetails.evidence.map((ev) => (
                        <li
                          key={ev.id}
                          className="rounded-lg border border-stone-200 bg-stone-50 p-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#0F5E4E]">{ev.stage}</span>
                            <StatusBadge status={ev.status} />
                          </div>
                          <p className="mt-1 text-stone-800">{ev.decisionMade}</p>
                          {(ev.matchingRuleId || ev.matchingRuleVersionId) && (
                            <p className="mt-0.5 text-[11px] text-stone-600">
                              Rule: {ev.matchingRuleId ?? '—'} · Version ID:{' '}
                              {ev.matchingRuleVersionId ?? '—'}
                            </p>
                          )}
                          <pre className="mt-1.5 overflow-x-auto rounded border border-stone-200 bg-white p-2 text-[11px] text-stone-700">
                            {JSON.stringify(ev.evidenceUsed, null, 2)}
                          </pre>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Original Source Records */}
                  <div className="rounded-xl border border-stone-200 bg-white p-4">
                    <h3 className="mb-2 text-sm font-semibold text-stone-900">
                      Preserved Source Records ({selectedDetails.sources.length})
                    </h3>
                    <ul className="space-y-2">
                      {selectedDetails.sources.map((src) => (
                        <li
                          key={src.id}
                          className="rounded-lg border border-stone-200 bg-stone-50 p-2.5"
                        >
                          <p className="font-medium text-stone-900">
                            {src.sourceType} · {src.sourceRowRef}
                          </p>
                          <p className="text-stone-600">{src.rawDescription}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Submit Manual Transaction Modal */}
      {showAddModal && (
        <div
          onClick={() => setShowAddModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between border-b border-stone-200 pb-3">
              <h2 className="text-base font-bold text-stone-900">Submit Transaction</h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowAddModal(false)}
                className="text-stone-400 hover:text-stone-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {actionError && <ErrorState message={actionError} />}
            {accounts.length === 0 ? (
              <div className="space-y-3 py-2 text-xs text-stone-600">
                <p>You need at least one financial account before adding a manual transaction.</p>
                <Link
                  to="/accounts-settings"
                  className="inline-block rounded-lg bg-[#0F5E4E] px-3.5 py-2 font-semibold text-white hover:bg-[#0B4A3D]"
                >
                  Create Account in Settings →
                </Link>
              </div>
            ) : (
              <form onSubmit={handleCreateManualTxn} className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Account</label>
                  <select
                    required
                    value={newTxnAccountId}
                    onChange={(e) => setNewTxnAccountId(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">Source Type</label>
                    <select
                      value={newTxnSource}
                      onChange={(e) => setNewTxnSource(e.target.value as SourceType)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                    >
                      <option value="MANUAL_ENTRY">MANUAL_ENTRY</option>
                      <option value="BANK_CSV">BANK_CSV</option>
                      <option value="UPI_EXPORT">UPI_EXPORT</option>
                      <option value="CREDIT_CARD_STATEMENT">CREDIT_CARD_STATEMENT</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">Direction</label>
                    <select
                      value={newTxnDir}
                      onChange={(e) => setNewTxnDir(e.target.value as TransactionDirection)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                    >
                      <option value="DEBIT">DEBIT</option>
                      <option value="CREDIT">CREDIT</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Description</label>
                  <input
                    type="text"
                    required
                    value={newTxnDesc}
                    onChange={(e) => setNewTxnDesc(e.target.value)}
                    placeholder="UPI/DR/604412345678/SWIGGY"
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">Date</label>
                    <input
                      type="date"
                      required
                      value={newTxnDate}
                      onChange={(e) => setNewTxnDate(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">Amount</label>
                    <input
                      type="text"
                      required
                      value={newTxnAmount}
                      onChange={(e) => setNewTxnAmount(e.target.value)}
                      placeholder="540.00"
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingAction !== null}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F5E4E] py-2 font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-50"
                >
                  {savingAction === 'manual' && <ProcessingLogo size="xs" tone="light" />}
                  {savingAction === 'manual' ? 'Submitting...' : 'Submit Transaction'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
