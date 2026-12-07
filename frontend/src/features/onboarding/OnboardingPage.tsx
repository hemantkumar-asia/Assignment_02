import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  GraduationCap,
  Home,
  Landmark,
  Laptop,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { onboardingService } from '../../api/services/entitiesPreferences';
import { FinancialContextFields, SEGMENT_LABELS } from '../../components/onboarding/FinancialContextFields';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { Card, LoadingState } from '../../components/ui/Primitives';
import type { AccountType, FinancialContextValues, FinancialProfileSegment } from '../../types/api';

const SEGMENTS: Array<{
  value: FinancialProfileSegment;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    value: 'PERSONAL',
    label: 'Personal Household',
    hint: 'Household bills, groceries, utilities & shared spending',
    icon: Home,
  },
  {
    value: 'SALARIED',
    label: 'Salaried Individual',
    hint: 'Monthly payroll, reimbursements & regular expenses',
    icon: Briefcase,
  },
  {
    value: 'FREELANCE',
    label: 'Freelancer / Consultant',
    hint: 'Client invoices, project payouts & work tools',
    icon: Laptop,
  },
  {
    value: 'BUSINESS',
    label: 'Small Business / SaaS',
    hint: 'Vendor disbursements, operating costs & software',
    icon: Building2,
  },
  {
    value: 'STUDENT',
    label: 'Student',
    hint: 'Allowance, stipend, tuition & monthly spending cap',
    icon: GraduationCap,
  },
];

const ACCOUNT_TYPE_OPTIONS: Array<{ value: AccountType; label: string }> = [
  { value: 'UPI_WALLET', label: 'UPI Wallet' },
  { value: 'BANK_SAVINGS', label: 'Savings Bank Account' },
  { value: 'BANK_CURRENT', label: 'Current / Checking Account' },
  { value: 'CREDIT_CARD', label: 'Credit Card' },
  { value: 'CASH', label: 'Cash Wallet' },
];

const CURRENCY_LABELS: Record<string, string> = {
  INR: 'INR · Indian Rupee (₹)',
  USD: 'USD · US Dollar ($)',
  EUR: 'EUR · Euro (€)',
  GBP: 'GBP · British Pound (£)',
};

const QUICK_PROVIDERS = ['GPAY', 'PHONEPE', 'HDFC', 'ICICI', 'SBI', 'AXIS'];

const INPUT_CLASS =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 transition focus:border-[#0F5E4E] focus:outline-none focus:ring-2 focus:ring-[#0F5E4E]/15';

export const OnboardingPage: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [defaultCurrency, setDefaultCurrency] = useState('INR');
  const [defaultSegment, setDefaultSegment] = useState<FinancialProfileSegment>('PERSONAL');
  const [crossSourceDays, setCrossSourceDays] = useState(2);
  const [sameAccountDays, setSameAccountDays] = useState(1);

  // Step 3: Optional primary account setup
  const [addAccountNow, setAddAccountNow] = useState(true);
  const [accName, setAccName] = useState('Primary Bank / UPI');
  const [accType, setAccType] = useState<AccountType>('UPI_WALLET');
  const [providerCode, setProviderCode] = useState('GPAY');
  const [externalRef, setExternalRef] = useState('');
  const [maskedNumber, setMaskedNumber] = useState('');
  const [existingAccountsCount, setExistingAccountsCount] = useState(0);

  // Step 4: Optional profile-dependent financial context
  const [financialContext, setFinancialContext] = useState<FinancialContextValues>({});

  useEffect(() => {
    onboardingService
      .getStatus()
      .then((state) => {
        setDefaultCurrency(state.profile.defaultCurrency);
        setDefaultSegment(state.profile.defaultSegment);
        setCrossSourceDays(state.profile.crossSourceDateWindowDays);
        setSameAccountDays(state.profile.sameAccountDateWindowDays);
        setFinancialContext(state.profile.financialContext ?? {});
        const count = state.accountsCount ?? 0;
        setExistingAccountsCount(count);
        if (count > 0) setAddAccountNow(false);
      })
      .catch(() => {
        // Proceed cleanly with defaults if initial load fails
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSegmentChange = (nextSegment: FinancialProfileSegment) => {
    if (nextSegment !== defaultSegment) {
      setDefaultSegment(nextSegment);
      setFinancialContext({});
    }
  };

  const validatePrimaryAccountStep = (): boolean => {
    if (addAccountNow && (!accName.trim() || !providerCode.trim() || !externalRef.trim())) {
      setError('Please enter Account Name, Provider Code, and Account Reference, or uncheck account creation.');
      return false;
    }
    return true;
  };

  const submitOnboarding = async (opts: { skipped?: boolean; financialContextSkipped?: boolean } = {}) => {
    setError(null);
    const fullSkip = Boolean(opts.skipped);
    const contextSkipped = Boolean(opts.financialContextSkipped || fullSkip);

    if (!fullSkip && !validatePrimaryAccountStep()) {
      setStep(3);
      return;
    }

    setSubmitting(true);
    try {
      await onboardingService.complete({
        defaultCurrency,
        defaultSegment,
        sameAccountDateWindowDays: sameAccountDays,
        crossSourceDateWindowDays: crossSourceDays,
        skipped: fullSkip,
        financialContextSkipped: contextSkipped,
        ...(contextSkipped ? {} : { financialContext }),
        ...(addAccountNow && !fullSkip
          ? {
              primaryAccount: {
                name: accName.trim(),
                accountType: accType,
                providerCode: providerCode.trim().toUpperCase(),
                externalAccountRef: externalRef.trim(),
                maskedNumber: maskedNumber.trim() || null,
                currency: defaultCurrency,
              },
            }
          : {}),
      });
      navigate(addAccountNow && !fullSkip ? '/imports' : '/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save workspace preferences');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState label="Loading workspace setup..." />;

  const stepsMeta = [
    { num: 1 as const, label: 'Profile & Currency', icon: ShieldCheck },
    { num: 2 as const, label: 'Matching Windows', icon: SlidersHorizontal },
    { num: 3 as const, label: 'Primary Account', icon: Landmark },
    { num: 4 as const, label: 'Financial Context', icon: Layers },
  ];

  const activeAccountTypeLabel =
    ACCOUNT_TYPE_OPTIONS.find((opt) => opt.value === accType)?.label ?? accType;

  const selectedContextLabels: string[] = Object.entries(financialContext)
    .filter(([, v]) => v === true || (typeof v === 'string' && v.length > 0) || typeof v === 'number')
    .map(([k, v]) => (typeof v === 'boolean' ? k.replace(/^tracks|^has|^receives/, '').replace(/([A-Z])/g, ' $1').trim() : String(v)));

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
        <div className="flex items-center gap-3.5">
          <BrandLogo size="md" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0F5E4E]">
              Initial Workspace Setup
            </p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-stone-900">
              Workspace Onboarding
            </h1>
            <p className="mt-0.5 text-sm text-stone-500">
              Tailor your reporting currency, reconciliation tolerances, and first ledger account.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={() => void submitOnboarding({ skipped: true })}
          className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
        >
          Skip for now
        </button>
      </div>

      {/* Step Navigation Bar */}
      <nav aria-label="Onboarding steps" className="rounded-xl border border-stone-200 bg-white p-2 shadow-[0_1px_2px_rgba(20,20,19,0.03)]">
        <div className="grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4">
          {stepsMeta.map((item) => {
            const Icon = item.icon;
            const active = step === item.num;
            const completed = step > item.num;
            return (
              <button
                key={item.num}
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => {
                  setError(null);
                  setStep(item.num);
                }}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition ${
                  active
                    ? 'bg-[#0F5E4E] text-white shadow-sm'
                    : completed
                      ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    active
                      ? 'bg-white/20 text-white'
                      : completed
                        ? 'bg-emerald-600 text-white'
                        : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  {completed ? <Check className="h-3 w-3" /> : <Icon className="h-3 w-3" />}
                </span>
                <span className="truncate font-medium">
                  {item.num}. {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_290px] lg:items-start">
        {/* Main Step Surface */}
        <div>
          {step === 1 && (
            <Card
              title="1. Default Currency & Spending Context"
              subtitle="Sets the primary currency for net-spend totals and selects category tie-breakers."
            >
              <div className="space-y-5 text-xs">
                <div>
                  <label htmlFor="onboard-currency" className="mb-1.5 block font-medium text-stone-700">
                    Primary Reporting Currency
                  </label>
                  <select
                    id="onboard-currency"
                    value={defaultCurrency}
                    onChange={(e) => setDefaultCurrency(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="INR">INR (Indian Rupee)</option>
                    <option value="USD">USD (US Dollar)</option>
                    <option value="EUR">EUR (Euro)</option>
                    <option value="GBP">GBP (British Pound)</option>
                  </select>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="font-medium text-stone-700">Financial Workspace Profile</p>
                    <span className="text-[11px] text-stone-500">Pick the closest fit</span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {SEGMENTS.map((seg) => {
                      const SegIcon = seg.icon;
                      const selected = defaultSegment === seg.value;
                      return (
                        <label
                          key={seg.value}
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                            selected
                              ? 'border-[#0F5E4E] bg-[#0F5E4E]/10'
                              : 'border-stone-200 bg-stone-50/70 hover:border-stone-300'
                          }`}
                        >
                          <input
                            type="radio"
                            name="defaultSegment"
                            value={seg.value}
                            checked={selected}
                            onChange={() => handleSegmentChange(seg.value)}
                            className="mt-1 h-3.5 w-3.5 shrink-0 accent-[#0F5E4E]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <SegIcon
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  selected ? 'text-[#0F5E4E]' : 'text-stone-500'
                                }`}
                              />
                              <span className="font-semibold text-stone-900">{seg.label}</span>
                            </div>
                            <span className="mt-1 block text-[11px] leading-relaxed text-stone-500">
                              {seg.hint}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-stone-100 pt-4">
                  <span className="text-[11px] text-stone-500">Step 1 of 4</span>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-4 py-2 font-semibold text-white transition hover:bg-[#0B4A3D]"
                  >
                    Continue <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </Card>
          )}

          {step === 2 && (
            <Card
              title="2. Reconciliation & Duplicate Matching Windows"
              subtitle="Defines how many days apart two entries can appear across statements (for example, a UPI export and a bank CSV) and still link accurately."
            >
              <div className="space-y-5 text-xs">
                <div>
                  <p className="mb-2 font-medium text-stone-700">Quick Tolerance Presets</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      { label: 'Strict', desc: '1d cross · 0d same', cross: 1, same: 0 },
                      { label: 'Balanced', desc: '2d cross · 1d same', cross: 2, same: 1 },
                      { label: 'Flexible', desc: '5d cross · 3d same', cross: 5, same: 3 },
                    ].map((preset) => {
                      const active =
                        crossSourceDays === preset.cross && sameAccountDays === preset.same;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setCrossSourceDays(preset.cross);
                            setSameAccountDays(preset.same);
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-left transition ${
                            active
                              ? 'border-[#0F5E4E] bg-[#0F5E4E]/10 text-[#0F5E4E]'
                              : 'border-stone-200 bg-stone-50/70 text-stone-700 hover:border-stone-300'
                          }`}
                        >
                          <span className="block font-semibold">{preset.label}</span>
                          <span className="mt-0.5 block font-mono text-[11px] opacity-80">
                            {preset.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                    <label htmlFor="onboard-cross" className="mb-1.5 block font-medium text-stone-700">
                      Cross-Source Date Window (days)
                    </label>
                    <input
                      id="onboard-cross"
                      type="number"
                      min={0}
                      max={14}
                      value={crossSourceDays}
                      onChange={(e) =>
                        setCrossSourceDays(Math.max(0, Math.min(14, Number(e.target.value) || 0)))
                      }
                      className={`${INPUT_CLASS} font-mono`}
                    />
                    <p className="mt-2 text-[11px] leading-relaxed text-stone-500">
                      Allows UPI exports and bank statements posted up to {crossSourceDays} day
                      {crossSourceDays === 1 ? '' : 's'} apart to match safely.
                    </p>
                  </div>

                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                    <label htmlFor="onboard-same" className="mb-1.5 block font-medium text-stone-700">
                      Same-Account Date Window (days)
                    </label>
                    <input
                      id="onboard-same"
                      type="number"
                      min={0}
                      max={14}
                      value={sameAccountDays}
                      onChange={(e) =>
                        setSameAccountDays(Math.max(0, Math.min(14, Number(e.target.value) || 0)))
                      }
                      className={`${INPUT_CLASS} font-mono`}
                    />
                    <p className="mt-2 text-[11px] leading-relaxed text-stone-500">
                      Used when flagging potential duplicate entries within the same account.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-stone-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 font-medium text-stone-700 transition hover:bg-stone-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-4 py-2 font-semibold text-white transition hover:bg-[#0B4A3D]"
                  >
                    Continue <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </Card>
          )}

          {step === 3 && (
            <Card
              title="3. Primary Financial Account (Optional)"
              subtitle={
                existingAccountsCount > 0
                  ? `You already have ${existingAccountsCount} configured account(s).`
                  : 'Set up your first bank, UPI, or credit card account before uploading statements.'
              }
            >
              <div className="space-y-4 text-xs">
                <label
                  className={`flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-3 transition ${
                    addAccountNow
                      ? 'border-[#0F5E4E] bg-[#0F5E4E]/10'
                      : 'border-stone-200 bg-stone-50/70'
                  }`}
                >
                  <span className="flex items-center gap-2.5 font-medium text-stone-900">
                    <input
                      type="checkbox"
                      checked={addAccountNow}
                      onChange={(e) => setAddAccountNow(e.target.checked)}
                      className="h-4 w-4 rounded border-stone-300 accent-[#0F5E4E]"
                    />
                    Create a new account now
                  </span>
                  <span className="text-[11px] text-stone-500">
                    {addAccountNow ? 'Enabled' : 'Add later'}
                  </span>
                </label>

                {addAccountNow && (
                  <div className="space-y-4">
                    <div className="grid gap-3.5 sm:grid-cols-2">
                      <div>
                        <label htmlFor="onboard-acc-name" className="mb-1.5 block font-medium text-stone-700">
                          Account Name
                        </label>
                        <input
                          id="onboard-acc-name"
                          type="text"
                          value={accName}
                          onChange={(e) => setAccName(e.target.value)}
                          placeholder="GPay UPI Wallet"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label htmlFor="onboard-acc-type" className="mb-1.5 block font-medium text-stone-700">
                          Account Type
                        </label>
                        <select
                          id="onboard-acc-type"
                          value={accType}
                          onChange={(e) => setAccType(e.target.value as AccountType)}
                          className={INPUT_CLASS}
                        >
                          {ACCOUNT_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="onboard-acc-provider" className="mb-1.5 block font-medium text-stone-700">
                          Provider / Bank Code
                        </label>
                        <input
                          id="onboard-acc-provider"
                          type="text"
                          value={providerCode}
                          onChange={(e) => setProviderCode(e.target.value)}
                          placeholder="GPAY / SBI / HDFC"
                          className={`${INPUT_CLASS} uppercase`}
                        />
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {QUICK_PROVIDERS.map((code) => (
                            <button
                              key={code}
                              type="button"
                              onClick={() => setProviderCode(code)}
                              className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition ${
                                providerCode.toUpperCase() === code
                                  ? 'border-[#0F5E4E] bg-[#0F5E4E]/10 font-semibold text-[#0F5E4E]'
                                  : 'border-stone-200 bg-stone-50 text-stone-600 hover:border-stone-300'
                              }`}
                            >
                              {code}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label htmlFor="onboard-acc-ref" className="mb-1.5 block font-medium text-stone-700">
                          Account Reference (e.g. SBI0628)
                        </label>
                        <input
                          id="onboard-acc-ref"
                          type="text"
                          value={externalRef}
                          onChange={(e) => setExternalRef(e.target.value)}
                          placeholder="SBI0628"
                          className={`${INPUT_CLASS} font-mono`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="onboard-acc-mask" className="mb-1.5 block font-medium text-stone-700">
                          Last 4 Digits (Optional, helps match internal transfers)
                        </label>
                        <input
                          id="onboard-acc-mask"
                          type="text"
                          maxLength={8}
                          value={maskedNumber}
                          onChange={(e) => setMaskedNumber(e.target.value)}
                          placeholder="0628"
                          className={`${INPUT_CLASS} font-mono`}
                        />
                      </div>
                    </div>

                    {/* Subtle ledger tag preview */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 text-[11px]">
                      <span className="text-stone-500">Ledger label preview</span>
                      <span className="font-mono font-medium text-stone-800">
                        {(providerCode.trim() || 'BANK').toUpperCase()} · {accName.trim() || 'Account'} ({activeAccountTypeLabel}
                        {maskedNumber.trim() ? ` · •••• ${maskedNumber.trim().slice(-4)}` : ''})
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-stone-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 font-medium text-stone-700 transition hover:bg-stone-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      if (validatePrimaryAccountStep()) {
                        setStep(4);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-4 py-2 font-semibold text-white transition hover:bg-[#0B4A3D]"
                  >
                    Continue <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </Card>
          )}

          {step === 4 && (
            <Card
              title={`4. Financial Context (Optional — ${SEGMENT_LABELS[defaultSegment]})`}
              subtitle="Provides gentle tie-breaking context when categorizing ambiguous descriptions. Explicit rules and transaction evidence always take priority."
            >
              <div className="space-y-5">
                <FinancialContextFields
                  segment={defaultSegment}
                  currency={defaultCurrency}
                  value={financialContext}
                  onChange={setFinancialContext}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-4 text-xs">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 font-medium text-stone-700 transition hover:bg-stone-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitOnboarding({ financialContextSkipped: true })}
                      className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
                    >
                      Skip Context & Finish
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitOnboarding({ financialContextSkipped: false })}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-4 py-2 font-semibold text-white transition hover:bg-[#0B4A3D] disabled:opacity-50"
                    >
                      {submitting ? 'Saving...' : 'Complete Setup'}
                    </button>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>

        {/* Live Setup Summary Rail */}
        <aside className="rounded-xl border border-stone-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(20,20,19,0.04)] lg:sticky lg:top-6">
          <div className="border-b border-stone-100 pb-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Setup Summary
            </h2>
            <p className="mt-0.5 text-sm font-semibold text-stone-900">Your Workspace Defaults</p>
          </div>

          <dl className="mt-3 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <dt className="text-stone-500">Currency</dt>
              <dd className="text-right font-medium text-stone-900">
                {CURRENCY_LABELS[defaultCurrency] ?? defaultCurrency}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-2">
              <dt className="text-stone-500">Profile</dt>
              <dd className="text-right font-medium text-stone-900">
                {SEGMENT_LABELS[defaultSegment]}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-2">
              <dt className="text-stone-500">Date windows</dt>
              <dd className="text-right font-mono text-stone-900">
                {crossSourceDays}d cross · {sameAccountDays}d same
              </dd>
            </div>

            <div className="border-t border-stone-100 pt-2.5">
              <dt className="text-stone-500">First account</dt>
              <dd className="mt-1 font-medium text-stone-900">
                {addAccountNow ? (
                  <span>
                    {accName.trim() || 'Unnamed'}{' '}
                    <span className="font-mono text-[11px] text-stone-500">
                      ({(providerCode.trim() || 'BANK').toUpperCase()})
                    </span>
                  </span>
                ) : (
                  <span className="text-stone-500">
                    {existingAccountsCount > 0
                      ? `Using ${existingAccountsCount} existing account(s)`
                      : 'Skipped for now'}
                  </span>
                )}
              </dd>
            </div>

            {selectedContextLabels.length > 0 && (
              <div className="border-t border-stone-100 pt-2.5">
                <dt className="text-stone-500">Context signals</dt>
                <dd className="mt-1.5 flex flex-wrap gap-1">
                  {selectedContextLabels.slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10px] font-medium capitalize text-stone-700"
                    >
                      {tag.toLowerCase()}
                    </span>
                  ))}
                </dd>
              </div>
            )}
          </dl>

          <p className="mt-4 rounded-lg border border-stone-200 bg-stone-50/80 p-2.5 text-[11px] leading-relaxed text-stone-500">
            All defaults can be changed anytime later in Accounts & Settings.
          </p>
        </aside>
      </div>
    </div>
  );
};
