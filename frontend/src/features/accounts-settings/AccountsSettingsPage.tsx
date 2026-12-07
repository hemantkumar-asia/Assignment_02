import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Landmark, Link2, Monitor, Moon, Palette, Plus, RotateCcw, Save, Sparkles, Sun, UserCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { accountsService } from '../../api/services/accounts';
import { preferencesService } from '../../api/services/entitiesPreferences';
import { transactionsService } from '../../api/services/transactions';
import { FinancialContextFields, SEGMENT_LABELS } from '../../components/onboarding/FinancialContextFields';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import {
  THEME_PRESETS,
  type ThemeMode,
  normalizeHex,
  useTheme,
} from '../../contexts/ThemeContext';
import type {
  AccountRecord,
  AccountRelationshipType,
  AccountType,
  FinancialContextValues,
  FinancialProfileSegment,
  StandardCanonicalTransaction,
  UserPreferenceRecord,
} from '../../types/api';
import { formatCurrency, sumDecimals } from '../../utils/money';

export const AccountsSettingsPage: React.FC = () => {
  const { user } = useAuth();
  const { notify } = useNotifications();
  const {
    mode: themeMode,
    resolvedMode,
    accentColor,
    setMode: setThemeMode,
    setAccentColor,
    saveThemePreferences,
    resetTheme,
  } = useTheme();
  const [hexDraft, setHexDraft] = useState(accentColor);
  const [savingTheme, setSavingTheme] = useState(false);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [transactions, setTransactions] = useState<StandardCanonicalTransaction[]>([]);
  const [preferences, setPreferences] = useState<UserPreferenceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Account form
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('BANK_SAVINGS');
  const [providerCode, setProviderCode] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [maskedNumber, setMaskedNumber] = useState('');
  const [accCurrency, setAccCurrency] = useState('INR');

  // Link Accounts form
  const [sourceAccId, setSourceAccId] = useState('');
  const [targetAccId, setTargetAccId] = useState('');
  const [relType, setRelType] = useState<AccountRelationshipType>('UPI_LINKED_BANK');

  // User & Account Preferences
  const [prefCurrency, setPrefCurrency] = useState('INR');
  const [crossSourceDays, setCrossSourceDays] = useState(2);
  const [sameAccountDays, setSameAccountDays] = useState(1);

  // Workspace Profile & Financial Context
  const [profileSegment, setProfileSegment] = useState<FinancialProfileSegment>('PERSONAL');
  const [financialContext, setFinancialContext] = useState<FinancialContextValues>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accs, txns, prefs] = await Promise.all([
        accountsService.list(),
        transactionsService.search(),
        preferencesService.list(),
      ]);
      setAccounts(accs);
      setTransactions(txns);
      setPreferences(prefs);

      if (accs[0] && !sourceAccId) setSourceAccId(accs[0].id);
      if (accs[1] && !targetAccId) setTargetAccId(accs[1].id);

      const enginePref = prefs.find((p) => p.preferenceKey === 'enginePreferences');
      if (enginePref) {
        const val = enginePref.preferenceValue;
        if (typeof val.defaultCurrency === 'string') setPrefCurrency(val.defaultCurrency);
        if (typeof val.crossSourceDateWindowDays === 'number')
          setCrossSourceDays(val.crossSourceDateWindowDays);
        if (typeof val.sameAccountDateWindowDays === 'number')
          setSameAccountDays(val.sameAccountDateWindowDays);
      }

      const catPref = prefs.find((p) => p.preferenceKey === 'categoryProfile');
      if (catPref) {
        const val = catPref.preferenceValue;
        if (typeof val.defaultSegment === 'string') {
          setProfileSegment(val.defaultSegment as FinancialProfileSegment);
        }
        if (val.financialContext && typeof val.financialContext === 'object' && !Array.isArray(val.financialContext)) {
          setFinancialContext(val.financialContext as FinancialContextValues);
        }
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load accounts & settings');
    } finally {
      setLoading(false);
    }
  }, [sourceAccId, targetAccId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setHexDraft(accentColor);
  }, [accentColor]);

  const handleSaveTheme = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTheme(true);
    setError(null);
    try {
      const normalized = normalizeHex(hexDraft, accentColor);
      setHexDraft(normalized);
      await saveThemePreferences(themeMode, normalized);
      setNotice(`Saved ${themeMode} mode and theme color ${normalized}.`);
      notify({
        type: 'success',
        title: 'Appearance updated',
        message: `Applied ${themeMode} mode with accent ${normalized}.`,
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to save appearance theme';
      setError(msg);
      notify({ type: 'error', title: 'Appearance update failed', message: msg });
    } finally {
      setSavingTheme(false);
    }
  };

  const handleResetTheme = async () => {
    setSavingTheme(true);
    setError(null);
    try {
      await resetTheme();
      setNotice('Reset appearance to default Light mode & Forest Emerald.');
      notify({
        type: 'info',
        title: 'Theme reset',
        message: 'Restored default Light mode and Forest Emerald accent.',
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to reset theme';
      setError(msg);
    } finally {
      setSavingTheme(false);
    }
  };

  const accountBalances = useMemo(() => {
    return accounts.map((acc) => {
      const active = transactions.filter(
        (t) =>
          t.accountId === acc.id &&
          t.lifecycleStatus !== 'REVERSED' &&
          t.lifecycleStatus !== 'CANCELLED',
      );
      const credits = sumDecimals(active.filter((t) => t.direction === 'CREDIT').map((t) => t.amount));
      const debits = sumDecimals(active.filter((t) => t.direction === 'DEBIT').map((t) => t.amount));
      return {
        account: acc,
        credits,
        debits,
        netFlow: credits.minus(debits),
        txnCount: active.length,
      };
    });
  }, [accounts, transactions]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const created = await accountsService.create({
        name: accName.trim(),
        accountType: accType,
        providerCode: providerCode.trim(),
        externalAccountRef: externalRef.trim(),
        maskedNumber: maskedNumber.trim() || null,
        currency: accCurrency,
      });
      setAccName('');
      setProviderCode('');
      setExternalRef('');
      setMaskedNumber('');
      setNotice('Account created.');
      notify({
        type: 'success',
        title: 'Account created',
        message: `Added "${created.name}" (${created.providerCode}).`,
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to create account';
      setError(msg);
      notify({ type: 'error', title: 'Failed to create account', message: msg });
    }
  };

  const handleLinkAccounts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceAccId || !targetAccId || sourceAccId === targetAccId) {
      setError('Select two distinct accounts to link.');
      return;
    }
    setError(null);
    try {
      await accountsService.linkAccounts({
        sourceAccountId: sourceAccId,
        targetAccountId: targetAccId,
        relationshipType: relType,
      });
      setNotice('Account relationship saved.');
      notify({
        type: 'success',
        title: 'Accounts linked',
        message: `Saved ${relType.replace(/_/g, ' ')} link for reconciliation.`,
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to link accounts';
      setError(msg);
      notify({ type: 'error', title: 'Account link failed', message: msg });
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await preferencesService.upsert('enginePreferences', {
        defaultCurrency: prefCurrency,
        crossSourceDateWindowDays: Number(crossSourceDays),
        sameAccountDateWindowDays: Number(sameAccountDays),
      });
      setNotice('Preferences saved.');
      notify({
        type: 'success',
        title: 'Preferences updated',
        message: `Default currency ${prefCurrency}, matching windows ${sameAccountDays}d / ${crossSourceDays}d.`,
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to save preferences';
      setError(msg);
      notify({ type: 'error', title: 'Failed to save preferences', message: msg });
    }
  };

  const handleSaveProfileContext = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await preferencesService.upsert('categoryProfile', {
        defaultSegment: profileSegment,
        financialContext,
        financialContextSkipped: false,
      });
      setNotice('Workspace profile & financial context saved.');
      notify({
        type: 'success',
        title: 'Workspace context saved',
        message: `Updated financial profile to ${SEGMENT_LABELS[profileSegment]}.`,
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to save financial context';
      setError(msg);
      notify({ type: 'error', title: 'Failed to save financial context', message: msg });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Accounts & Settings</h1>
          <p className="mt-1 text-sm text-stone-600">
            Manage owned financial accounts, account relationships, preferences, and profile info.
          </p>
        </div>
        <Link
          to="/onboarding"
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#0F5E4E]" />
          Run Setup Wizard
        </Link>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Account Listing & Derived Net Flow */}
            <Card
              title={`Accounts (${accounts.length})`}
              subtitle="Net activity computed from canonical credits minus debits"
              className="lg:col-span-2"
            >
              {accountBalances.length === 0 ? (
                <EmptyState
                  title="No accounts configured"
                  description="Create your first bank, card, or UPI account using the form."
                />
              ) : (
                <div className="space-y-3 text-xs">
                  {accountBalances.map(({ account, credits, debits, netFlow, txnCount }) => (
                    <div
                      key={account.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-white text-[#0F5E4E]">
                          <Landmark className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-stone-900">{account.name}</p>
                          <p className="text-stone-600">
                            {account.providerCode} · {account.accountType.replace(/_/g, ' ')} · Ref:{' '}
                            {account.externalAccountRef}
                            {account.maskedNumber ? ` (•••• ${account.maskedNumber})` : ''}
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-stone-500 tabular-nums">
                            {txnCount} txns · In:{' '}
                            {formatCurrency(credits, account.currency)} · Out:{' '}
                            {formatCurrency(debits, account.currency)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                          Net Activity
                        </p>
                        <p className="font-mono text-base font-bold text-stone-900 tabular-nums">
                          {formatCurrency(netFlow, account.currency)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Add Account */}
            <Card title="Add Financial Account">
              <form onSubmit={handleCreateAccount} className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Account Name</label>
                  <input
                    type="text"
                    required
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder="HDFC Savings"
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Account Type</label>
                  <select
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as AccountType)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                  >
                    <option value="BANK_SAVINGS">BANK_SAVINGS</option>
                    <option value="BANK_CURRENT">BANK_CURRENT</option>
                    <option value="CREDIT_CARD">CREDIT_CARD</option>
                    <option value="UPI_WALLET">UPI_WALLET</option>
                    <option value="CASH">CASH</option>
                    <option value="LOAN">LOAN</option>
                    <option value="INVESTMENT">INVESTMENT</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">Provider Code</label>
                    <input
                      type="text"
                      required
                      value={providerCode}
                      onChange={(e) => setProviderCode(e.target.value)}
                      placeholder="HDFC"
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">Currency</label>
                    <input
                      type="text"
                      required
                      maxLength={3}
                      value={accCurrency}
                      onChange={(e) => setAccCurrency(e.target.value.toUpperCase())}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">External Ref</label>
                    <input
                      type="text"
                      required
                      value={externalRef}
                      onChange={(e) => setExternalRef(e.target.value)}
                      placeholder="SAV0628"
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">Last 4 (Optional)</label>
                    <input
                      type="text"
                      value={maskedNumber}
                      onChange={(e) => setMaskedNumber(e.target.value)}
                      placeholder="0628"
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder-stone-400 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F5E4E] py-2 font-semibold text-white hover:bg-[#0B4A3D]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Account
                </button>
              </form>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Link Owned Accounts */}
            <Card
              title="Account Relationships"
              subtitle="Link UPI wallets or cards to servicing bank accounts"
            >
              <form onSubmit={handleLinkAccounts} className="space-y-3 text-xs">
                <select
                  aria-label="Source account"
                  value={sourceAccId}
                  onChange={(e) => setSourceAccId(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Target account"
                  value={targetAccId}
                  onChange={(e) => setTargetAccId(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Relationship type"
                  value={relType}
                  onChange={(e) => setRelType(e.target.value as AccountRelationshipType)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                >
                  <option value="UPI_LINKED_BANK">UPI_LINKED_BANK</option>
                  <option value="CREDIT_CARD_AUTOPAY_BANK">CREDIT_CARD_AUTOPAY_BANK</option>
                  <option value="LOAN_SERVICING_BANK">LOAN_SERVICING_BANK</option>
                  <option value="SWEEP_LINKED">SWEEP_LINKED</option>
                  <option value="JOINT_OR_SAME_OWNER">JOINT_OR_SAME_OWNER</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-stone-50 py-2 font-semibold text-stone-800 hover:bg-stone-100"
                >
                  <Link2 className="h-3.5 w-3.5" /> Link Accounts
                </button>
              </form>
            </Card>

            {/* User & Engine Preferences */}
            <Card
              title="User & Matching Preferences"
              subtitle="Persisted currency and date matching windows"
            >
              <form onSubmit={handleSavePreferences} className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-medium text-stone-700">
                    Default Display Currency
                  </label>
                  <select
                    value={prefCurrency}
                    onChange={(e) => setPrefCurrency(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                  >
                    <option value="INR">INR</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">
                      Same-Account Window (days)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={sameAccountDays}
                      onChange={(e) => setSameAccountDays(Number(e.target.value))}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-stone-700">
                      Cross-Source Window (days)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={14}
                      value={crossSourceDays}
                      onChange={(e) => setCrossSourceDays(Number(e.target.value))}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F5E4E] py-2 font-semibold text-white hover:bg-[#0B4A3D]"
                >
                  <Save className="h-3.5 w-3.5" /> Save Preferences
                </button>
              </form>
              {preferences.length > 0 && (
                <p className="mt-3 text-[11px] text-stone-500">
                  Stored keys: {preferences.map((p) => p.preferenceKey).join(', ')}
                </p>
              )}
            </Card>

            {/* Profile Info */}
            <Card title="Profile" subtitle="Active workspace session">
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-3 rounded-lg border border-stone-200 bg-stone-50 p-3">
                  <UserCheck className="h-5 w-5 text-[#0F5E4E]" />
                  <div>
                    <p className="font-semibold text-stone-900">{user?.displayName}</p>
                    <p className="text-stone-600">{user?.email}</p>
                  </div>
                </div>
                <p className="text-[11px] text-stone-500">
                  User ID: <span className="font-mono">{user?.id}</span>
                </p>
                <p className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-[11px] text-stone-600">
                  Profile display-name editing and password reset endpoints are not currently
                  exposed by the backend API.
                </p>
              </div>
            </Card>
          </div>

          {/* Editable Workspace Financial Context */}
          <Card
            title="Workspace Profile & Financial Context"
            subtitle="Edit your onboarding profile segment and optional financial context preferences at any time"
          >
            <form onSubmit={handleSaveProfileContext} className="space-y-4 text-xs">
              <div>
                <label
                  htmlFor="settings-profile-segment"
                  className="mb-1 block font-medium text-stone-700"
                >
                  Workspace Profile
                </label>
                <select
                  id="settings-profile-segment"
                  value={profileSegment}
                  onChange={(e) => {
                    const next = e.target.value as FinancialProfileSegment;
                    setProfileSegment(next);
                    setFinancialContext({});
                  }}
                  className="w-full max-w-md rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                >
                  {(Object.keys(SEGMENT_LABELS) as FinancialProfileSegment[]).map((seg) => (
                    <option key={seg} value={seg}>
                      {SEGMENT_LABELS[seg]}
                    </option>
                  ))}
                </select>
              </div>

              <FinancialContextFields
                segment={profileSegment}
                currency={prefCurrency}
                value={financialContext}
                onChange={setFinancialContext}
              />

              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-4 py-2 font-semibold text-white hover:bg-[#0B4A3D]"
              >
                <Save className="h-3.5 w-3.5" /> Save Financial Context
              </button>
            </form>
          </Card>

          {/* Appearance: Dark Mode & Custom Theme Color */}
          <Card
            title="Appearance & Custom Theme"
            subtitle={`Switch between Light / Dark mode (${resolvedMode} active) and pick your own accent color`}
          >
            <form onSubmit={handleSaveTheme} className="space-y-5 text-xs">
              <div>
                <p className="mb-2 font-medium text-stone-700">Color Mode</p>
                <div className="inline-flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Monitor },
                    ] as Array<{ id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }>
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = themeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setThemeMode(opt.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 font-medium transition ${
                          active
                            ? 'border-[#0F5E4E] bg-[#0F5E4E]/10 text-[#0F5E4E] font-semibold'
                            : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <p className="mb-2 font-medium text-stone-700">Preset Accent Colors</p>
                  <div className="flex flex-wrap gap-2">
                    {THEME_PRESETS.map((preset) => {
                      const active = accentColor.toUpperCase() === preset.hex.toUpperCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          title={preset.name}
                          aria-label={`Select ${preset.name} theme (${preset.hex})`}
                          aria-pressed={active}
                          onClick={() => {
                            setAccentColor(preset.hex);
                            setHexDraft(preset.hex);
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition ${
                            active
                              ? 'border-[#0F5E4E] bg-[#0F5E4E]/10 text-[#0F5E4E] font-semibold'
                              : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-black/15"
                            style={{ backgroundColor: preset.hex }}
                          />
                          <span>{preset.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="custom-theme-color-picker" className="mb-2 block font-medium text-stone-700">
                    Custom Theme Color
                  </label>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      id="custom-theme-color-picker"
                      type="color"
                      aria-label="Custom theme color picker"
                      value={accentColor}
                      onChange={(e) => {
                        setAccentColor(e.target.value);
                        setHexDraft(e.target.value.toUpperCase());
                      }}
                      className="h-10 w-14 cursor-pointer rounded-lg border border-stone-300 bg-white p-1"
                    />
                    <div className="relative flex-1 min-w-[140px]">
                      <Palette className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400" />
                      <input
                        type="text"
                        aria-label="Custom theme hex code"
                        value={hexDraft}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setHexDraft(raw);
                          if (/^#?[0-9a-fA-F]{6}$/.test(raw.trim())) {
                            setAccentColor(raw);
                          }
                        }}
                        placeholder="#0F5E4E"
                        className="w-full rounded-lg border border-stone-300 bg-white py-2 pl-8 pr-3 font-mono text-xs uppercase text-stone-900 focus:border-[#0F5E4E] focus:outline-none"
                      />
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-3 py-2 font-semibold shadow-xs">
                      Live Button Preview
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={savingTheme}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-4 py-2 font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingTheme ? 'Saving Appearance...' : 'Save Appearance'}
                </button>
                <button
                  type="button"
                  disabled={savingTheme}
                  onClick={() => void handleResetTheme()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Default
                </button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
};
