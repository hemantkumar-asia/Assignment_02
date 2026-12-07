import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Decimal from 'decimal.js';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Landmark,
  Scale,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { accountsService } from '../../api/services/accounts';
import { categoriesService } from '../../api/services/categoriesRules';
import { entitiesService, preferencesService } from '../../api/services/entitiesPreferences';
import { transactionsService } from '../../api/services/transactions';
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
  EntityRecord,
  FinancialContextValues,
  FinancialProfileSegment,
  PaymentMethod,
  StandardCanonicalTransaction,
  UserPreferenceRecord,
} from '../../types/api';
import { buildCategoryFilterIds } from '../../utils/categories';
import { formatCurrency, formatDateShort, sumDecimals, toDecimal } from '../../utils/money';

const PIE_COLORS = ['#0F5E4E', '#2563EB', '#D97706', '#0D9488', '#4F46E5', '#DC2626', '#78716C'];

export const DashboardPage: React.FC = () => {
  const { syncWorkspaceAlerts } = useNotifications();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [accountFilter, setAccountFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState<'' | PaymentMethod>('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [hideUncategorizedInPie, setHideUncategorizedInPie] = useState(false);

  const [transactions, setTransactions] = useState<StandardCanonicalTransaction[]>([]);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [categories, setCategories] = useState<CategoryTreeNode[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [preferences, setPreferences] = useState<UserPreferenceRecord[]>([]);
  const [backendNetSpend, setBackendNetSpend] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const currencyInitializedRef = useRef(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [txns, accs, catTree, netSpend, prefs] = await Promise.all([
        transactionsService.search({
          currency,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
        accountsService.list(),
        categoriesService.getTree(),
        transactionsService.getNetSpendSummary(),
        preferencesService.list().catch(() => []),
      ]);
      if (!currencyInitializedRef.current) {
        currencyInitializedRef.current = true;
        const enginePref = prefs.find((p) => p.preferenceKey === 'enginePreferences');
        const prefCcy =
          enginePref && typeof enginePref.preferenceValue.defaultCurrency === 'string'
            ? enginePref.preferenceValue.defaultCurrency
            : null;
        if (prefCcy && prefCcy !== currency) {
          setCurrency(prefCcy);
          return;
        }
      }
      setTransactions(txns);
      setAccounts(accs);
      setCategories(catTree);
      setPreferences(prefs);
      setBackendNetSpend(netSpend);
      syncWorkspaceAlerts({
        needsReviewCount: txns.filter(
          (t) =>
            t.lifecycleStatus !== 'REVERSED' &&
            t.lifecycleStatus !== 'CANCELLED' &&
            (t.status === 'NEEDS_REVIEW' || t.status === 'SUGGESTED' || t.status === 'UNKNOWN'),
        ).length,
      });
      void entitiesService
        .list?.()
        .then(setEntities)
        .catch(() => {});
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [currency, fromDate, toDate, syncWorkspaceAlerts]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const parent of categories) {
      map.set(parent.id, parent.name);
      for (const child of parent.children) {
        map.set(child.id, `${parent.name} · ${child.name}`);
      }
    }
    return map;
  }, [categories]);

  const categoryFilterIds = useMemo(
    () => buildCategoryFilterIds(categories, categoryFilter),
    [categories, categoryFilter],
  );

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (accountFilter && t.accountId !== accountFilter) return false;
      if (methodFilter && t.paymentMethod !== methodFilter) return false;
      if (categoryFilterIds && (!t.categoryId || !categoryFilterIds.has(t.categoryId))) return false;
      return true;
    });
  }, [transactions, accountFilter, methodFilter, categoryFilterIds]);

  const entityNameById = useMemo(
    () => new Map(entities.map((e) => [e.id, e.canonicalName])),
    [entities],
  );

  const metrics = useMemo(() => {
    const active = filteredTransactions.filter(
      (t) => t.lifecycleStatus !== 'REVERSED' && t.lifecycleStatus !== 'CANCELLED',
    );
    const credits = sumDecimals(active.filter((t) => t.direction === 'CREDIT').map((t) => t.amount));
    const debits = sumDecimals(active.filter((t) => t.direction === 'DEBIT').map((t) => t.amount));
    const netActivityBalance = credits.minus(debits);

    const incomeTxns = active.filter((t) => t.eventType === 'INCOME');
    const totalIncome = sumDecimals(incomeTxns.map((t) => t.amount));
    const totalExpenses = sumDecimals(
      active.filter((t) => t.eventType === 'EXPENSE' && !t.isExcludedFromSpend).map((t) => t.amount),
    );
    const totalRefunds = sumDecimals(
      active.filter((t) => t.eventType === 'REFUND').map((t) => t.amount),
    );

    const awaitingReview = active.filter(
      (t) => t.status === 'NEEDS_REVIEW' || t.status === 'SUGGESTED' || t.status === 'UNKNOWN',
    );
    const awaitingReviewTotal = sumDecimals(awaitingReview.map((t) => t.amount));

    const hasSubFilter = Boolean(fromDate || toDate || accountFilter || methodFilter || categoryFilter);
    const netSpending = hasSubFilter
      ? Decimal.max(new Decimal(0), totalExpenses.minus(totalRefunds))
      : toDecimal(backendNetSpend[currency] ?? '0');

    return {
      netActivityBalance,
      totalIncome,
      incomeCount: incomeTxns.length,
      totalExpenses,
      netSpending,
      totalCount: active.length,
      awaitingReviewCount: awaitingReview.length,
      awaitingReviewTotal,
    };
  }, [
    filteredTransactions,
    fromDate,
    toDate,
    accountFilter,
    methodFilter,
    categoryFilter,
    backendNetSpend,
    currency,
  ]);

  const monthlySeries = useMemo(() => {
    const buckets = new Map<string, { month: string; income: Decimal; expense: Decimal }>();
    for (const t of filteredTransactions) {
      if (t.lifecycleStatus === 'REVERSED' || t.lifecycleStatus === 'CANCELLED') continue;
      const monthKey = t.transactionDate.slice(0, 7); // YYYY-MM
      const entry = buckets.get(monthKey) ?? {
        month: monthKey,
        income: new Decimal(0),
        expense: new Decimal(0),
      };
      if (t.eventType === 'INCOME') entry.income = entry.income.plus(toDecimal(t.amount));
      if (t.eventType === 'EXPENSE' && !t.isExcludedFromSpend) {
        entry.expense = entry.expense.plus(toDecimal(t.amount));
      }
      buckets.set(monthKey, entry);
    }
    return Array.from(buckets.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((b) => ({
        month: b.month,
        income: Number(b.income.toFixed(2)),
        expense: Number(b.expense.toFixed(2)),
      }));
  }, [filteredTransactions]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, Decimal>();
    for (const t of filteredTransactions) {
      if (t.lifecycleStatus === 'REVERSED' || t.lifecycleStatus === 'CANCELLED') continue;
      if (t.eventType !== 'EXPENSE' || t.isExcludedFromSpend) continue;
      if (hideUncategorizedInPie && !t.categoryId) continue;
      const label = t.categoryId
        ? categoryNameById.get(t.categoryId) ?? 'Unknown Category'
        : 'Uncategorized / Needs Review';
      totals.set(label, (totals.get(label) ?? new Decimal(0)).plus(toDecimal(t.amount)));
    }
    return Array.from(totals.entries())
      .map(([name, val]) => ({ name, value: Number(val.toFixed(2)), raw: val.toFixed(2) }))
      .sort((a, b) => b.value - a.value);
  }, [filteredTransactions, categoryNameById, hideUncategorizedInPie]);

  const paymentMethodBreakdown = useMemo(() => {
    const totals = new Map<string, { amount: Decimal; count: number }>();
    for (const t of filteredTransactions) {
      if (t.lifecycleStatus === 'REVERSED' || t.lifecycleStatus === 'CANCELLED') continue;
      if (t.eventType !== 'EXPENSE' || t.isExcludedFromSpend) continue;
      const cur = totals.get(t.paymentMethod) ?? { amount: new Decimal(0), count: 0 };
      cur.amount = cur.amount.plus(toDecimal(t.amount));
      cur.count += 1;
      totals.set(t.paymentMethod, cur);
    }
    return Array.from(totals.entries())
      .map(([method, info]) => ({
        method,
        count: info.count,
        amount: info.amount.toFixed(2),
        numeric: Number(info.amount.toFixed(2)),
      }))
      .sort((a, b) => b.numeric - a.numeric);
  }, [filteredTransactions]);

  const topMerchants = useMemo(() => {
    const totals = new Map<string, { amount: Decimal; count: number }>();
    for (const t of filteredTransactions) {
      if (t.lifecycleStatus === 'REVERSED' || t.lifecycleStatus === 'CANCELLED') continue;
      if (t.eventType !== 'EXPENSE' || t.isExcludedFromSpend) continue;
      const rawFallback = t.originalDescription
        .split('|')[0]
        .replace(/^UPI\/(?:DR|CR)\/\d+\//i, '')
        .replace(/\/[A-Z0-9._-]+@.*$/i, '')
        .replace(/^Paid\s+(?:to|by)\s+/i, '')
        .replace(/^Received\s+from\s+/i, '')
        .replace(/\bUPI\s+TRANSACTION\s+ID.*$/i, '')
        .trim();
      const label =
        (t.entityId ? entityNameById.get(t.entityId) : null) ??
        (rawFallback || t.normalizedDescription)
          .trim()
          .slice(0, 36);
      const key = label || 'Unknown Payee';
      const cur = totals.get(key) ?? { amount: new Decimal(0), count: 0 };
      cur.amount = cur.amount.plus(toDecimal(t.amount));
      cur.count += 1;
      totals.set(key, cur);
    }
    return Array.from(totals.entries())
      .map(([merchant, info]) => ({
        merchant,
        count: info.count,
        amount: info.amount.toFixed(2),
        numeric: Number(info.amount.toFixed(2)),
      }))
      .sort((a, b) => b.numeric - a.numeric)
      .slice(0, 8);
  }, [filteredTransactions, entityNameById]);

  const incomeCategoryBreakdown = useMemo(() => {
    const totals = new Map<string, { amount: Decimal; count: number }>();
    for (const t of filteredTransactions) {
      if (t.lifecycleStatus === 'REVERSED' || t.lifecycleStatus === 'CANCELLED') continue;
      if (t.eventType !== 'INCOME') continue;
      const label = t.categoryId
        ? categoryNameById.get(t.categoryId) ?? 'Income'
        : 'Uncategorized Income';
      const cur = totals.get(label) ?? { amount: new Decimal(0), count: 0 };
      cur.amount = cur.amount.plus(toDecimal(t.amount));
      cur.count += 1;
      totals.set(label, cur);
    }
    return Array.from(totals.entries())
      .map(([name, info]) => ({
        name,
        count: info.count,
        amount: info.amount.toFixed(2),
        numeric: Number(info.amount.toFixed(2)),
      }))
      .sort((a, b) => b.numeric - a.numeric);
  }, [filteredTransactions, categoryNameById]);

  const topIncomeSources = useMemo(() => {
    const totals = new Map<string, { amount: Decimal; count: number }>();
    for (const t of filteredTransactions) {
      if (t.lifecycleStatus === 'REVERSED' || t.lifecycleStatus === 'CANCELLED') continue;
      if (t.eventType !== 'INCOME') continue;
      const rawFallback = t.originalDescription
        .split('|')[0]
        .replace(/^UPI\/(?:DR|CR)\/\d+\//i, '')
        .replace(/\/[A-Z0-9._-]+@.*$/i, '')
        .replace(/^Received\s+from\s+/i, '')
        .replace(/\bUPI\s+TRANSACTION\s+ID.*$/i, '')
        .trim();
      const label =
        (t.entityId ? entityNameById.get(t.entityId) : null) ??
        (rawFallback || t.normalizedDescription)
          .trim()
          .slice(0, 36);
      const key = label || 'Unknown Income Source';
      const cur = totals.get(key) ?? { amount: new Decimal(0), count: 0 };
      cur.amount = cur.amount.plus(toDecimal(t.amount));
      cur.count += 1;
      totals.set(key, cur);
    }
    return Array.from(totals.entries())
      .map(([source, info]) => ({
        source,
        count: info.count,
        amount: info.amount.toFixed(2),
        numeric: Number(info.amount.toFixed(2)),
      }))
      .sort((a, b) => b.numeric - a.numeric)
      .slice(0, 8);
  }, [filteredTransactions, entityNameById]);

  const nonSpendFlowsBreakdown = useMemo(() => {
    const totals = new Map<
      string,
      { eventType: string; label: string; amount: Decimal; count: number }
    >();
    const flowLabels: Record<string, string> = {
      INTERNAL_TRANSFER: 'Internal Transfers',
      CREDIT_CARD_SETTLEMENT: 'Credit Card Settlements',
      LOAN_REPAYMENT: 'Loan Repayments',
      LOAN_RECEIVED: 'Loans Received',
      CASH_WITHDRAWAL: 'Cash Withdrawals',
      REFUND: 'Refunds',
      REIMBURSEMENT: 'Reimbursements',
      REVERSAL: 'Reversals',
      UNKNOWN: 'Unclassified (Pending Review)',
    };
    for (const t of filteredTransactions) {
      if (t.lifecycleStatus === 'REVERSED' || t.lifecycleStatus === 'CANCELLED') continue;
      if (t.eventType === 'EXPENSE' || t.eventType === 'INCOME') continue;
      const label = flowLabels[t.eventType] ?? t.eventType;
      const cur = totals.get(t.eventType) ?? {
        eventType: t.eventType,
        label,
        amount: new Decimal(0),
        count: 0,
      };
      cur.amount = cur.amount.plus(toDecimal(t.amount));
      cur.count += 1;
      totals.set(t.eventType, cur);
    }
    return Array.from(totals.values())
      .map((item) => ({
        eventType: item.eventType,
        label: item.label,
        count: item.count,
        amount: item.amount.toFixed(2),
        numeric: Number(item.amount.toFixed(2)),
      }))
      .sort((a, b) => b.numeric - a.numeric);
  }, [filteredTransactions]);

  const accountSummaries = useMemo(() => {
    return accounts.map((acc) => {
      const accTxns = filteredTransactions.filter(
        (t) =>
          t.accountId === acc.id &&
          t.lifecycleStatus !== 'REVERSED' &&
          t.lifecycleStatus !== 'CANCELLED',
      );
      const cr = sumDecimals(accTxns.filter((t) => t.direction === 'CREDIT').map((t) => t.amount));
      const dr = sumDecimals(accTxns.filter((t) => t.direction === 'DEBIT').map((t) => t.amount));
      return {
        account: acc,
        netFlow: cr.minus(dr),
        count: accTxns.length,
      };
    });
  }, [accounts, filteredTransactions]);

  const workspaceInsight = useMemo(() => {
    const catPref = preferences.find((p) => p.preferenceKey === 'categoryProfile');
    if (!catPref || typeof catPref.preferenceValue.defaultSegment !== 'string') return null;
    if (catPref.preferenceValue.financialContextSkipped === true) return null;

    const rawFinCtx = catPref.preferenceValue.financialContext;
    if (!rawFinCtx || typeof rawFinCtx !== 'object' || Array.isArray(rawFinCtx)) return null;

    const seg = catPref.preferenceValue.defaultSegment as FinancialProfileSegment;
    const finCtx = rawFinCtx as FinancialContextValues;
    const enginePref = preferences.find((p) => p.preferenceKey === 'enginePreferences');
    const configuredCurrency =
      enginePref && typeof enginePref.preferenceValue.defaultCurrency === 'string'
        ? enginePref.preferenceValue.defaultCurrency
        : 'INR';

    const active = transactions.filter(
      (t) => t.lifecycleStatus !== 'REVERSED' && t.lifecycleStatus !== 'CANCELLED',
    );

    if (
      seg === 'STUDENT' &&
      typeof finCtx.monthlyBudget === 'number' &&
      Number.isFinite(finCtx.monthlyBudget) &&
      finCtx.monthlyBudget > 0
    ) {
      const budgetDec = new Decimal(finCtx.monthlyBudget);
      if (currency !== configuredCurrency) {
        return {
          title: 'Student Monthly Budget Insight',
          detail: `Monthly budget is configured as ${formatCurrency(budgetDec, configuredCurrency)}. Switch the currency filter to ${configuredCurrency} to compare monthly spending.`,
        };
      }

      // Scope budget strictly to a single calendar month (selected month if filter falls inside one month, otherwise current UTC month)
      const targetMonth =
        fromDate && toDate && fromDate.slice(0, 7) === toDate.slice(0, 7)
          ? fromDate.slice(0, 7)
          : new Date().toISOString().slice(0, 7);
      const monthlyTxns = active.filter((t) => t.transactionDate.slice(0, 7) === targetMonth);
      const monthlyExpenses = sumDecimals(
        monthlyTxns.filter((t) => t.eventType === 'EXPENSE' && !t.isExcludedFromSpend).map((t) => t.amount),
      );
      const monthlyRefunds = sumDecimals(
        monthlyTxns.filter((t) => t.eventType === 'REFUND').map((t) => t.amount),
      );
      const monthlyNetSpend = Decimal.max(new Decimal(0), monthlyExpenses.minus(monthlyRefunds));
      const remaining = budgetDec.minus(monthlyNetSpend);

      return {
        title: `Student Monthly Budget (${targetMonth})`,
        detail: `${formatCurrency(monthlyNetSpend, configuredCurrency)} spent of ${formatCurrency(budgetDec, configuredCurrency)} budget (${remaining.gte(0) ? `${formatCurrency(remaining, configuredCurrency)} remaining` : `${formatCurrency(remaining.abs(), configuredCurrency)} over budget`}).`,
      };
    }
    if (seg === 'SALARIED' && finCtx.tracksReimbursements) {
      const reimbTotal = sumDecimals(
        active.filter((t) => t.eventType === 'REIMBURSEMENT').map((t) => t.amount),
      );
      return {
        title: 'Salaried Reimbursement Insight',
        detail: `${formatCurrency(reimbTotal, currency)} tracked in separate REIMBURSEMENT credits (excluded from personal spend).`,
      };
    }
    if (seg === 'BUSINESS' && finCtx.tracksSoftwareSubscriptions) {
      const saasCatId = categories
        .flatMap((c) => [c, ...c.children])
        .find((c) => c.slug === 'business-software')?.id;
      const saasTotal = saasCatId
        ? sumDecimals(
            active
              .filter((t) => t.eventType === 'EXPENSE' && t.categoryId === saasCatId)
              .map((t) => t.amount),
          )
        : new Decimal(0);
      return {
        title: 'Business Software & SaaS Insight',
        detail: `${formatCurrency(saasTotal, currency)} categorized under Software & Cloud.`,
      };
    }
    if (seg === 'FREELANCE' && finCtx.tracksClientPayments) {
      const freelanceCatId = categories
        .flatMap((c) => [c, ...c.children])
        .find((c) => c.slug === 'income-freelance')?.id;
      const freelanceIncome = freelanceCatId
        ? sumDecimals(
            active
              .filter((t) => t.eventType === 'INCOME' && t.categoryId === freelanceCatId)
              .map((t) => t.amount),
          )
        : new Decimal(0);
      return {
        title: 'Freelance Client Income Insight',
        detail: `${formatCurrency(freelanceIncome, currency)} categorized under Freelance income.`,
      };
    }
    if (seg === 'PERSONAL' && finCtx.tracksUtilityBills) {
      const utilIds = new Set(
        categories
          .flatMap((c) => [c, ...c.children])
          .filter((c) => c.slug.startsWith('utilities-') || c.slug.startsWith('housing-'))
          .map((c) => c.id),
      );
      const utilTotal = sumDecimals(
        active
          .filter((t) => t.eventType === 'EXPENSE' && t.categoryId && utilIds.has(t.categoryId))
          .map((t) => t.amount),
      );
      return {
        title: 'Household Bills & Housing Insight',
        detail: `${formatCurrency(utilTotal, currency)} categorized across utilities & housing.`,
      };
    }
    return null;
  }, [preferences, transactions, fromDate, toDate, currency, categories]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Financial Overview</h1>
          <p className="mt-1 text-sm text-stone-500">
            Consolidated cashflow and spend analytics across connected accounts
          </p>
        </div>

        {/* Date Range & Currency Filters */}
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label htmlFor="dash-from" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              From Date
            </label>
            <input
              id="dash-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            />
          </div>
          <div>
            <label htmlFor="dash-to" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              To Date
            </label>
            <input
              id="dash-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            />
          </div>
          <div>
            <label htmlFor="dash-account" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Account
            </label>
            <select
              id="dash-account"
              aria-label="Filter by account"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dash-method" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Payment Method
            </label>
            <select
              id="dash-method"
              aria-label="Filter by payment method"
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as '' | PaymentMethod)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All methods</option>
              {(['UPI', 'CARD', 'NEFT', 'IMPS', 'RTGS', 'ATM', 'AUTO_DEBIT', 'BANK_TRANSFER'] as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dash-category" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Category
            </label>
            <select
              id="dash-category"
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="">All categories</option>
              {Array.from(categoryNameById.entries()).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dash-currency" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Currency
            </label>
            <select
              id="dash-currency"
              aria-label="Currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 outline-none focus:border-[#0F5E4E]"
            >
              <option value="INR">INR</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
          {(fromDate || toDate || accountFilter || methodFilter || categoryFilter) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setAccountFilter('');
                setMethodFilter('');
                setCategoryFilter('');
              }}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-100"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          {accounts.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs text-stone-700 shadow-[0_1px_2px_rgba(20,20,19,0.03)]">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 shrink-0 text-[#0F5E4E]" />
                <span>
                  Welcome to SmartSpend! Complete workspace setup to configure your currency and first account.
                </span>
              </div>
              <Link
                to="/onboarding"
                className="rounded-lg bg-[#0F5E4E] px-3 py-1.5 font-semibold text-white hover:bg-[#0B4A3D]"
              >
                Finish Setup
              </Link>
            </div>
          )}

          {workspaceInsight && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-700">
              <div>
                <span className="font-semibold text-[#0F5E4E]">{workspaceInsight.title}:</span>{' '}
                <span>{workspaceInsight.detail}</span>
              </div>
              <Link
                to="/accounts-settings"
                className="text-[11px] font-semibold text-[#0F5E4E] hover:text-[#0B4A3D]"
              >
                Edit Preferences
              </Link>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500">
                  Total Balance (Net Cashflow)
                </span>
                <Wallet className="h-4 w-4 text-stone-400" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-stone-900">
                {formatCurrency(metrics.netActivityBalance, currency)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                Credits minus debits across {accounts.length} account(s)
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500">Total Income</span>
                <ArrowUpRight className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-emerald-700">
                {formatCurrency(metrics.totalIncome, currency)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                {metrics.incomeCount} classified INCOME event(s) (transfers excluded)
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500">Total Expenses</span>
                <ArrowDownRight className="h-4 w-4 text-rose-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-stone-900">
                {formatCurrency(metrics.totalExpenses, currency)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                Gross EXPENSE debits (settlements excluded)
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500">Net Spending</span>
                <Scale className="h-4 w-4 text-[#0F5E4E]" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#0F5E4E]">
                {formatCurrency(metrics.netSpending, currency)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                Expenses minus matched refunds & reversals ({metrics.totalCount} active)
              </p>
            </Card>
          </div>

          {/* Awaiting Review Banner (Count & Total Value) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <span className="font-semibold text-amber-950">
                  Awaiting Review: {metrics.awaitingReviewCount} transaction(s) (
                  {formatCurrency(metrics.awaitingReviewTotal, currency)})
                </span>
                <p className="text-[11px] text-amber-800">
                  Includes NEEDS_REVIEW, SUGGESTED, and UNKNOWN items across {metrics.totalCount} active ledger events.
                </p>
              </div>
            </div>
            <Link
              to="/transactions?status=PENDING_REVIEW"
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100/70"
            >
              Inspect Review Queue →
            </Link>
          </div>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card
              title="Monthly Income vs Expense"
              subtitle="Excludes internal transfers, settlements, and reversed events"
              className="lg:col-span-2"
            >
              {monthlySeries.length === 0 ? (
                <EmptyState
                  title="No chart data in selected range"
                  description="Submit or import transactions to visualize monthly income and expenses."
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
                      <XAxis dataKey="month" stroke="#78716C" fontSize={12} tickLine={false} />
                      <YAxis stroke="#78716C" fontSize={12} tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E7E5E4',
                          borderRadius: '0.5rem',
                          fontSize: '12px',
                          color: '#1C1917',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                        }}
                      />
                      <Bar dataKey="income" name="Income" fill="#0F5E4E" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expense" name="Expense" fill="#D97706" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card
              title="Spending by Category"
              subtitle={
                hideUncategorizedInPie
                  ? 'Categorized EXPENSE breakdown only'
                  : 'Uncategorized items stay explicit until confirmed'
              }
              action={
                <button
                  type="button"
                  onClick={() => setHideUncategorizedInPie((prev) => !prev)}
                  className="rounded-md border border-stone-200 bg-stone-50 px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                >
                  {hideUncategorizedInPie ? 'Show Uncategorized' : 'Categorized Only'}
                </button>
              }
            >
              {categoryBreakdown.length === 0 ? (
                <EmptyState
                  title="No expenses categorized"
                  description={
                    hideUncategorizedInPie
                      ? 'Assign expense categories in Transactions or switch back to show uncategorized spend.'
                      : 'Expenses will appear here once ingested.'
                  }
                />
              ) : (
                <div className="space-y-4">
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryBreakdown}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={45}
                          outerRadius={78}
                          paddingAngle={2}
                          minAngle={4}
                        >
                          {categoryBreakdown.map((entry, idx) => (
                            <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#FFFFFF',
                            borderColor: '#E7E5E4',
                            borderRadius: '0.5rem',
                            fontSize: '12px',
                            color: '#1C1917',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="space-y-1.5 text-xs">
                    {categoryBreakdown.slice(0, 8).map((item, idx) => (
                      <li key={item.name} className="flex items-center justify-between">
                        <span className="flex items-center gap-2 truncate text-stone-700">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                          />
                          <span className="truncate">{item.name}</span>
                        </span>
                        <span className="font-mono text-stone-900">
                          {formatCurrency(item.raw, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          </div>

          {/* Income by Category & Top Income Sources */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card
              title="Income by Category"
              subtitle="Verified or matched INCOME transactions grouped by category"
            >
              {incomeCategoryBreakdown.length === 0 ? (
                <EmptyState
                  title="No income classified yet"
                  description="Mark incoming credits with Event Type = INCOME (or select an Income category in bulk update) to see them here."
                />
              ) : (
                <ul className="space-y-2 text-xs">
                  {incomeCategoryBreakdown.map((item) => (
                    <li
                      key={item.name}
                      className="flex items-center justify-between rounded-lg border border-emerald-200/70 bg-emerald-50/50 px-3 py-2"
                    >
                      <span className="truncate pr-3 font-medium text-stone-800">
                        {item.name} · <span className="text-stone-500">{item.count} txns</span>
                      </span>
                      <span className="font-mono font-semibold text-emerald-700">
                        +{formatCurrency(item.amount, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card
              title="Top Income Sources & Entities"
              subtitle="Counterparties and entities contributing INCOME events"
            >
              {topIncomeSources.length === 0 ? (
                <EmptyState
                  title="No income sources yet"
                  description="Transactions classified as INCOME appear grouped by entity/source here."
                />
              ) : (
                <ul className="space-y-2 text-xs">
                  {topIncomeSources.map((src) => (
                    <li
                      key={src.source}
                      className="flex items-center justify-between rounded-lg border border-emerald-200/70 bg-emerald-50/50 px-3 py-2"
                    >
                      <span className="truncate pr-3 font-medium text-stone-800">
                        {src.source} · <span className="text-stone-500">{src.count} txns</span>
                      </span>
                      <span className="font-mono font-semibold text-emerald-700">
                        +{formatCurrency(src.amount, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* Spend by Payment Method & Top Merchants */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card
              title="Spend by Payment Method"
              subtitle="Verified EXPENSE volume grouped by payment rail"
            >
              {paymentMethodBreakdown.length === 0 ? (
                <EmptyState
                  title="No payment method activity"
                  description="Expense transactions in this filter window appear here."
                />
              ) : (
                <ul className="space-y-2 text-xs">
                  {paymentMethodBreakdown.map((item) => (
                    <li
                      key={item.method}
                      className="flex items-center justify-between rounded-lg border border-stone-200/80 bg-stone-50/70 px-3 py-2"
                    >
                      <span className="font-medium text-stone-800">
                        {item.method} · <span className="text-stone-500">{item.count} txns</span>
                      </span>
                      <span className="font-mono font-semibold text-stone-900">
                        {formatCurrency(item.amount, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card
              title="Top Merchants & Counterparties"
              subtitle="Highest spend merchants (entities and cleaned narrations)"
            >
              {topMerchants.length === 0 ? (
                <EmptyState
                  title="No merchant spend yet"
                  description="Top merchants appear once expense transactions are imported."
                />
              ) : (
                <ul className="space-y-2 text-xs">
                  {topMerchants.map((m) => (
                    <li
                      key={m.merchant}
                      className="flex items-center justify-between rounded-lg border border-stone-200/80 bg-stone-50/70 px-3 py-2"
                    >
                      <span className="truncate pr-3 font-medium text-stone-800">
                        {m.merchant} · <span className="text-stone-500">{m.count} txns</span>
                      </span>
                      <span className="font-mono font-semibold text-stone-900">
                        {formatCurrency(m.amount, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {nonSpendFlowsBreakdown.length > 0 && (
            <Card
              title="Transfers, Loans & Non-Spend Flows"
              subtitle="Excluded from Expenses & Income so internal movements, repayments, and unclassified entries stay visible"
            >
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {nonSpendFlowsBreakdown.map((flow) => (
                  <Link
                    key={flow.eventType}
                    to={`/transactions?eventType=${encodeURIComponent(flow.eventType)}`}
                    className="flex items-center justify-between rounded-lg border border-stone-200/80 bg-stone-50/70 px-3 py-2.5 text-xs transition hover:border-[#0F5E4E]/50 hover:bg-stone-100/70"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-medium text-stone-900">{flow.label}</p>
                      <p className="text-[11px] text-stone-500">
                        {flow.eventType} · {flow.count} txn(s)
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-stone-800">
                      {formatCurrency(flow.amount, currency)}
                    </span>
                  </Link>
                ))}
              </div>
            </Card>
          )}

          {/* Account Summaries & Recent Transactions */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card
              title="Account Summaries"
              subtitle="Connected bank, card, and UPI ledgers"
              action={
                <Link
                  to="/accounts-settings"
                  className="text-xs font-semibold text-[#0F5E4E] hover:text-[#0B4A3D]"
                >
                  Manage →
                </Link>
              }
            >
              {accountSummaries.length === 0 ? (
                <EmptyState
                  title="No accounts yet"
                  description="Add a bank account, credit card, or UPI wallet in Accounts & Settings."
                />
              ) : (
                <ul className="space-y-2.5">
                  {accountSummaries.map(({ account, netFlow, count }) => (
                    <li
                      key={account.id}
                      className="flex items-center justify-between rounded-lg border border-stone-200/80 bg-stone-50/70 p-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white border border-stone-200 text-[#0F5E4E]">
                          <Landmark className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-stone-900">
                            {account.name}
                          </p>
                          <p className="text-[11px] text-stone-500">
                            {account.providerCode} · {account.accountType.replace(/_/g, ' ')} ·{' '}
                            {count} txns
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-stone-800">
                        {formatCurrency(netFlow, account.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card
              title="Recent Transactions"
              subtitle="Most recent canonical financial events"
              className="lg:col-span-2"
              action={
                <Link
                  to="/transactions"
                  className="text-xs font-semibold text-[#0F5E4E] hover:text-[#0B4A3D]"
                >
                  View all →
                </Link>
              }
            >
              {filteredTransactions.length === 0 ? (
                <EmptyState
                  title="No transactions found"
                  description="Import statements or submit transactions to inspect them here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500">
                      <tr>
                        <th className="pb-2.5 font-medium">Date</th>
                        <th className="pb-2.5 font-medium">Description</th>
                        <th className="pb-2.5 font-medium">Event</th>
                        <th className="pb-2.5 font-medium">Status</th>
                        <th className="pb-2.5 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredTransactions.slice(0, 8).map((txn) => (
                        <tr key={txn.id} className="hover:bg-stone-50">
                          <td className="py-2.5 whitespace-nowrap text-stone-500">
                            {formatDateShort(txn.transactionDate)}
                          </td>
                          <td className="max-w-[220px] truncate py-2.5 pr-3 font-medium text-stone-900">
                            {txn.originalDescription}
                          </td>
                          <td className="py-2.5">
                            <EventBadge eventType={txn.eventType} />
                          </td>
                          <td className="py-2.5">
                            <StatusBadge status={txn.status} />
                          </td>
                          <td
                            className={`py-2.5 text-right font-mono font-medium whitespace-nowrap ${
                              txn.direction === 'CREDIT' ? 'text-emerald-700' : 'text-stone-900'
                            }`}
                          >
                            {txn.direction === 'CREDIT' ? '+' : '-'}
                            {formatCurrency(txn.amount, txn.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
