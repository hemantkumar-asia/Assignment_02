import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { setStoredSession } from '../api/client';
import { accountsService } from '../api/services/accounts';
import { authService } from '../api/services/auth';
import { categoriesService } from '../api/services/categoriesRules';
import {
  entitiesService,
  onboardingService,
  preferencesService,
} from '../api/services/entitiesPreferences';
import { transactionsService } from '../api/services/transactions';
import { AuthProvider } from '../contexts/AuthContext';
import { AccountsSettingsPage } from '../features/accounts-settings/AccountsSettingsPage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';

function seedUserSession() {
  const user = {
    id: 'u-1',
    email: 'user@smartspend.test',
    displayName: 'User One',
    isActive: true,
    createdAt: '2026-06-01T00:00:00Z',
    updatedAt: '2026-06-01T00:00:00Z',
  };
  setStoredSession('valid.jwt.token', JSON.stringify(user));
  vi.spyOn(authService, 'getMe').mockResolvedValue(user);
}

const emptyOnboardingState = {
  completed: false,
  skipped: false,
  accountsCount: 0,
  profile: {
    defaultCurrency: 'INR',
    defaultSegment: 'PERSONAL' as const,
    sameAccountDateWindowDays: 1,
    crossSourceDateWindowDays: 2,
    financialContext: {},
    financialContextSkipped: false,
    primaryAccountId: null,
    completedAt: null,
  },
};

describe('Onboarding Flow (Steps 1-4), Settings Editing & Transaction Provenance Display', () => {
  it('renders profile-specific Step 4 questions for each profile and submits validated preferences + account', async () => {
    seedUserSession();
    vi.spyOn(onboardingService, 'getStatus').mockResolvedValue(emptyOnboardingState);
    const completeSpy = vi.spyOn(onboardingService, 'complete').mockResolvedValue({
      ...emptyOnboardingState,
      completed: true,
      profile: {
        ...emptyOnboardingState.profile,
        defaultCurrency: 'USD',
        defaultSegment: 'SALARIED',
        crossSourceDateWindowDays: 3,
        financialContext: { salaryFrequency: 'MONTHLY', tracksReimbursements: true },
        primaryAccountId: 'acc-new',
        completedAt: '2026-06-02T00:00:00Z',
      },
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/onboarding']}>
        <AuthProvider>
          <OnboardingPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Workspace Onboarding/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Primary Reporting Currency/i), 'USD');
    await user.click(screen.getByText(/Salaried Individual/i));
    await user.click(screen.getByRole('button', { name: /Continue/i }));

    const crossInput = screen.getByLabelText(/Cross-Source Date Window/i);
    await user.clear(crossInput);
    await user.type(crossInput, '3');
    await user.click(screen.getByRole('button', { name: /Continue/i }));

    await user.type(screen.getByLabelText(/Account Reference/i), 'GPAY0628');
    await user.click(screen.getByRole('button', { name: /Continue/i }));

    // Step 4 shows Salaried Individual context questions
    expect(await screen.findByText(/4\. Financial Context \(Optional — Salaried Individual\)/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Salary Pay Frequency/i), 'MONTHLY');
    await user.click(screen.getByLabelText(/Highlight expense reimbursements/i));
    await user.click(screen.getByRole('button', { name: /Complete Setup/i }));

    await waitFor(() => {
      expect(completeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          defaultCurrency: 'USD',
          defaultSegment: 'SALARIED',
          crossSourceDateWindowDays: 3,
          financialContextSkipped: false,
          financialContext: expect.objectContaining({
            salaryFrequency: 'MONTHLY',
            tracksReimbursements: true,
          }),
          primaryAccount: expect.objectContaining({ externalAccountRef: 'GPAY0628' }),
        }),
      );
    });
  });

  it('switches Step 4 questions dynamically across Personal, Freelance, Business & Student and allows skipping Step 4', async () => {
    seedUserSession();
    vi.spyOn(onboardingService, 'getStatus').mockResolvedValue(emptyOnboardingState);
    const completeSpy = vi.spyOn(onboardingService, 'complete').mockResolvedValue({
      ...emptyOnboardingState,
      completed: true,
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/onboarding']}>
        <AuthProvider>
          <OnboardingPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Workspace Onboarding/i)).toBeInTheDocument();

    // Check Student profile shows Student-specific budget & scholarship controls on Step 4
    await user.click(screen.getByText(/^Student$/i));
    await user.click(screen.getByRole('button', { name: /4\. Financial Context/i }));
    expect(await screen.findByLabelText(/Optional Monthly Spending Budget/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Receives scholarship/i)).toBeInTheDocument();

    // Switch to Personal Household
    await user.click(screen.getByRole('button', { name: /1\. Profile & Currency/i }));
    await user.click(screen.getByText(/Personal Household/i));
    await user.click(screen.getByRole('button', { name: /4\. Financial Context/i }));
    expect(screen.getByLabelText(/Shared Spending Preference/i)).toBeInTheDocument();

    // Switch to Freelancer / Consultant
    await user.click(screen.getByRole('button', { name: /1\. Profile & Currency/i }));
    await user.click(screen.getByText(/Freelancer \/ Consultant/i));
    await user.click(screen.getByRole('button', { name: /4\. Financial Context/i }));
    expect(screen.getByLabelText(/Income Pattern/i)).toBeInTheDocument();

    // Switch to Small Business / SaaS
    await user.click(screen.getByRole('button', { name: /1\. Profile & Currency/i }));
    await user.click(screen.getByText(/Small Business \/ SaaS/i));
    await user.click(screen.getByRole('button', { name: /4\. Financial Context/i }));
    expect(screen.getByLabelText(/Track business revenue/i)).toBeInTheDocument();

    // Uncheck account creation in Step 3 and Skip Step 4
    await user.click(screen.getByRole('button', { name: /3\. Primary Account/i }));
    await user.click(screen.getByLabelText(/Create a new account now/i));
    await user.click(screen.getByRole('button', { name: /4\. Financial Context/i }));
    await user.click(screen.getByRole('button', { name: /Skip Context & Finish/i }));

    await waitFor(() => {
      expect(completeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          defaultSegment: 'BUSINESS',
          financialContextSkipped: true,
        }),
      );
    });
  });

  it('allows editing profile and financial context later in Accounts & Settings', async () => {
    seedUserSession();
    vi.spyOn(accountsService, 'list').mockResolvedValue([]);
    vi.spyOn(transactionsService, 'search').mockResolvedValue([]);
    vi.spyOn(preferencesService, 'list').mockResolvedValue([
      {
        id: 'pref-1',
        userId: 'u-1',
        preferenceKey: 'categoryProfile',
        preferenceValue: {
          defaultSegment: 'PERSONAL',
          financialContext: { tracksUtilityBills: true },
        },
        updatedAt: '2026-06-01T00:00:00Z',
      },
    ]);
    const upsertSpy = vi.spyOn(preferencesService, 'upsert').mockResolvedValue({
      id: 'pref-1',
      userId: 'u-1',
      preferenceKey: 'categoryProfile',
      preferenceValue: {
        defaultSegment: 'STUDENT',
        financialContext: { monthlyBudget: 12000 },
        financialContextSkipped: false,
      },
      updatedAt: '2026-06-02T00:00:00Z',
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/accounts-settings']}>
        <AuthProvider>
          <AccountsSettingsPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const segSelect = await screen.findByLabelText(/Workspace Profile/i);
    await user.selectOptions(segSelect, 'STUDENT');
    const budgetInput = await screen.findByLabelText(/Optional Monthly Spending Budget/i);
    await user.type(budgetInput, '12000');
    await user.click(screen.getByRole('button', { name: /Save Financial Context/i }));

    await waitFor(() => {
      expect(upsertSpy).toHaveBeenCalledWith(
        'categoryProfile',
        expect.objectContaining({
          defaultSegment: 'STUDENT',
          financialContext: expect.objectContaining({ monthlyBudget: 12000 }),
          financialContextSkipped: false,
        }),
      );
    });
  });

  it('displays applied rule name, rule version provenance, and category suggestions in transaction details', async () => {
    seedUserSession();
    vi.spyOn(accountsService, 'list').mockResolvedValue([
      {
        id: 'acc-1',
        userId: 'u-1',
        name: 'Primary UPI',
        accountType: 'UPI_WALLET',
        providerCode: 'GPAY',
        externalAccountRef: 'GPAY0628',
        maskedNumber: '0628',
        currency: 'INR',
        isOwnedByUser: true,
        isActive: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      },
    ]);
    vi.spyOn(categoriesService, 'getTree').mockResolvedValue([
      {
        id: 'cat-food',
        userId: null,
        scopeKey: 'GLOBAL',
        parentId: null,
        slug: 'food',
        name: 'Food & Dining',
        applicableEventTypes: ['EXPENSE'],
        isSystem: true,
        isCustom: false,
        isActive: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
        children: [
          {
            id: 'cat-del',
            userId: null,
            scopeKey: 'GLOBAL',
            parentId: 'cat-food',
            slug: 'food-delivery',
            name: 'Food delivery',
            applicableEventTypes: ['EXPENSE'],
            isSystem: true,
            isCustom: false,
            isActive: true,
            createdAt: '2026-06-01T00:00:00Z',
            updatedAt: '2026-06-01T00:00:00Z',
          },
        ],
      },
    ]);
    vi.spyOn(entitiesService, 'list').mockResolvedValue([
      {
        id: 'ent-swiggy',
        userId: null,
        scopeKey: 'GLOBAL',
        entityType: 'MERCHANT',
        canonicalName: 'Swiggy',
        normalizedName: 'SWIGGY',
        defaultEventType: 'EXPENSE',
        isSystem: true,
        isVerified: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      },
    ]);
    const txn = {
      id: 'txn-swiggy',
      userId: 'u-1',
      accountId: 'acc-1',
      primarySourceTransactionId: 'src-1',
      amount: '450.0000',
      currency: 'INR',
      direction: 'DEBIT' as const,
      transactionDate: '2026-10-01T10:00:00Z',
      postedDate: '2026-10-01T00:00:00Z',
      originalDescription: 'UPI/DR/123456789012/SWIGGY',
      normalizedDescription: 'UPI DR 123456789012 SWIGGY',
      paymentReference: '123456789012',
      paymentMethod: 'UPI' as const,
      entityId: 'ent-swiggy',
      eventType: 'EXPENSE' as const,
      categoryId: 'cat-del',
      lifecycleStatus: 'POSTED' as const,
      lifecycleUpdatedAt: '2026-10-01T10:00:00Z',
      status: 'MATCHED' as const,
      isUserConfirmed: false,
      isExcludedFromSpend: false,
      createdAt: '2026-10-01T10:00:00Z',
      updatedAt: '2026-10-01T10:00:00Z',
    };
    vi.spyOn(transactionsService, 'search').mockResolvedValue([txn]);
    vi.spyOn(transactionsService, 'getDetails').mockResolvedValue({
      canonical: txn,
      links: [],
      sources: [],
      identifiers: [],
      classifications: [
        {
          id: 'clf-1',
          userId: 'u-1',
          canonicalTransactionId: 'txn-swiggy',
          eventType: 'EXPENSE',
          categoryId: 'cat-del',
          entityId: 'ent-swiggy',
          appliedRuleId: 'rule-swiggy',
          appliedRuleVersionId: 'ver-swiggy-1',
          status: 'MATCHED',
          confidenceScore: '0.9000',
          isUserConfirmed: false,
          isCurrent: true,
          version: 1,
          reason: 'Matched rule "System merchant mapping: Swiggy" (tier 4, v1)',
          createdAt: '2026-10-01T10:00:00Z',
        },
      ],
      relationships: [],
      evidence: [
        {
          id: 'ev-1',
          userId: 'u-1',
          canonicalTransactionId: 'txn-swiggy',
          sourceTransactionId: null,
          stage: 'CATEGORY_CLASSIFICATION',
          decisionMade: 'Categorized as Food delivery via "System merchant mapping: Swiggy" (v1)',
          status: 'MATCHED',
          evidenceUsed: {
            ruleName: 'System merchant mapping: Swiggy',
            ruleVersionNumber: 1,
          },
          matchingRuleId: 'rule-swiggy',
          matchingRuleVersionId: 'ver-swiggy-1',
          entityId: 'ent-swiggy',
          classificationResult: { categoryId: 'cat-del', eventType: 'EXPENSE' },
          confidenceScore: '0.9000',
          requiresUserConfirmation: false,
          decidedAt: '2026-10-01T10:00:00Z',
        },
      ],
      lifecycleHistory: [],
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthProvider>
          <TransactionsPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const row = await screen.findByText('UPI/DR/123456789012/SWIGGY');
    await user.click(row);

    expect(await screen.findByText(/Applied Rule & Version/i)).toBeInTheDocument();
    expect(screen.getAllByText(/System merchant mapping: Swiggy \(v1\)/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Ver: ver-swiggy-1/i)).toBeInTheDocument();
  });

  it('scopes Student monthly budget progress to current calendar month and configured currency, and handles missing/skipped context safely', async () => {
    seedUserSession();
    const currentMonth = new Date().toISOString().slice(0, 7);
    const priorMonth = currentMonth === '2026-01' ? '2025-12' : '2026-01';

    vi.spyOn(accountsService, 'list').mockResolvedValue([]);
    vi.spyOn(categoriesService, 'getTree').mockResolvedValue([]);
    vi.spyOn(transactionsService, 'getNetSpendSummary').mockResolvedValue({ INR: '7000.0000' });
    vi.spyOn(transactionsService, 'search').mockResolvedValue([
      {
        id: 't-cur',
        userId: 'u-1',
        accountId: 'acc-1',
        primarySourceTransactionId: 's-1',
        amount: '2000.0000',
        currency: 'INR',
        direction: 'DEBIT',
        transactionDate: `${currentMonth}-10T10:00:00Z`,
        postedDate: `${currentMonth}-10T00:00:00Z`,
        originalDescription: 'TEXTBOOK',
        normalizedDescription: 'TEXTBOOK',
        paymentReference: null,
        paymentMethod: 'UPI',
        entityId: null,
        eventType: 'EXPENSE',
        categoryId: null,
        lifecycleStatus: 'POSTED',
        lifecycleUpdatedAt: `${currentMonth}-10T10:00:00Z`,
        status: 'MATCHED',
        isUserConfirmed: false,
        isExcludedFromSpend: false,
        createdAt: `${currentMonth}-10T10:00:00Z`,
        updatedAt: `${currentMonth}-10T10:00:00Z`,
      },
      {
        id: 't-old',
        userId: 'u-1',
        accountId: 'acc-1',
        primarySourceTransactionId: 's-2',
        amount: '5000.0000',
        currency: 'INR',
        direction: 'DEBIT',
        transactionDate: `${priorMonth}-10T10:00:00Z`,
        postedDate: `${priorMonth}-10T00:00:00Z`,
        originalDescription: 'PRIOR MONTH EXPENSE',
        normalizedDescription: 'PRIOR MONTH EXPENSE',
        paymentReference: null,
        paymentMethod: 'UPI',
        entityId: null,
        eventType: 'EXPENSE',
        categoryId: null,
        lifecycleStatus: 'POSTED',
        lifecycleUpdatedAt: `${priorMonth}-10T10:00:00Z`,
        status: 'MATCHED',
        isUserConfirmed: false,
        isExcludedFromSpend: false,
        createdAt: `${priorMonth}-10T10:00:00Z`,
        updatedAt: `${priorMonth}-10T10:00:00Z`,
      },
    ]);

    const prefSpy = vi.spyOn(preferencesService, 'list').mockResolvedValue([
      {
        id: 'p-eng',
        userId: 'u-1',
        preferenceKey: 'enginePreferences',
        preferenceValue: { defaultCurrency: 'INR' },
        updatedAt: '2026-06-01T00:00:00Z',
      },
      {
        id: 'p-cat',
        userId: 'u-1',
        preferenceKey: 'categoryProfile',
        preferenceValue: {
          defaultSegment: 'STUDENT',
          financialContext: { monthlyBudget: 10000 },
          financialContextSkipped: false,
        },
        updatedAt: '2026-06-01T00:00:00Z',
      },
    ]);

    const user = userEvent.setup();
    const { unmount } = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthProvider>
          <DashboardPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    // Must measure only the current month (2,000), NOT all-time (7,000)
    expect(
      await screen.findByText(new RegExp(`Student Monthly Budget \\(${currentMonth}\\)`, 'i')),
    ).toBeInTheDocument();
    expect(screen.getByText(/2,000\.00 spent of .*10,000\.00 budget/i)).toBeInTheDocument();

    // Switching currency filter to USD must NOT compare USD spend against INR budget
    await user.selectOptions(screen.getByLabelText(/Currency/i), 'USD');
    expect(
      await screen.findByText(/Switch the currency filter to INR to compare monthly spending/i),
    ).toBeInTheDocument();
    unmount();

    // Missing/null financialContext must render safely without insight banner or crash
    prefSpy.mockResolvedValueOnce([
      {
        id: 'p-cat-null',
        userId: 'u-1',
        preferenceKey: 'categoryProfile',
        preferenceValue: { defaultSegment: 'STUDENT', financialContext: null },
        updatedAt: '2026-06-01T00:00:00Z',
      },
    ]);
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthProvider>
          <DashboardPage />
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Financial Overview/i)).toBeInTheDocument();
    expect(screen.queryByText(/Student Monthly Budget/i)).not.toBeInTheDocument();
  });
});
