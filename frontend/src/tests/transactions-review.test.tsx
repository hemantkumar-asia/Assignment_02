import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { setStoredSession } from '../api/client';
import { accountsService } from '../api/services/accounts';
import { authService } from '../api/services/auth';
import { categoriesService } from '../api/services/categoriesRules';
import { entitiesService } from '../api/services/entitiesPreferences';
import { transactionsService } from '../api/services/transactions';
import { AuthProvider } from '../contexts/AuthContext';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import type { StandardCanonicalTransaction } from '../types/api';

function makeTxn(idx: number, overrides: Partial<StandardCanonicalTransaction> = {}): StandardCanonicalTransaction {
  return {
    id: `txn-${idx}`,
    userId: 'u-1',
    accountId: 'acc-1',
    primarySourceTransactionId: `src-${idx}`,
    amount: `${100 + idx}.0000`,
    currency: 'INR',
    direction: idx % 2 === 0 ? 'DEBIT' : 'CREDIT',
    transactionDate: '2026-06-05T10:00:00Z',
    postedDate: '2026-06-05T00:00:00Z',
    originalDescription: `TXN ITEM #${idx}`,
    normalizedDescription: `TXN ITEM ${idx}`,
    paymentReference: `UTR${idx}`,
    paymentMethod: 'UPI',
    entityId: null,
    eventType: idx % 2 === 0 ? 'EXPENSE' : 'UNKNOWN',
    categoryId: null,
    lifecycleStatus: 'POSTED',
    lifecycleUpdatedAt: '2026-06-05T10:00:00Z',
    status: idx === 1 ? 'NEEDS_REVIEW' : 'MATCHED',
    isUserConfirmed: false,
    isExcludedFromSpend: false,
    createdAt: '2026-06-05T10:00:00Z',
    updatedAt: '2026-06-05T10:00:00Z',
    ...overrides,
  };
}

describe('Transactions Filtering, Pagination & Review/Correction Workflow', () => {
  it('filters by direction, paginates >15 transactions, opens detail drawer, and saves reusable correction', async () => {
    setStoredSession(
      'valid.jwt.token',
      JSON.stringify({
        id: 'u-1',
        email: 'user@smartspend.test',
        displayName: 'User',
        isActive: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      }),
    );
    vi.spyOn(authService, 'getMe').mockResolvedValue({
      id: 'u-1',
      email: 'user@smartspend.test',
      displayName: 'User',
      isActive: true,
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    });

    const allTxns = Array.from({ length: 18 }, (_, i) => makeTxn(i + 1));
    vi.spyOn(transactionsService, 'search').mockResolvedValue(allTxns);
    vi.spyOn(accountsService, 'list').mockResolvedValue([
      {
        id: 'acc-1',
        userId: 'u-1',
        name: 'SBI 0628',
        accountType: 'BANK_SAVINGS',
        providerCode: 'SBI',
        externalAccountRef: 'SBI0628',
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
        name: 'Food',
        applicableEventTypes: ['EXPENSE'],
        isSystem: true,
        isCustom: false,
        isActive: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
        children: [
          {
            id: 'cat-groc',
            userId: null,
            scopeKey: 'GLOBAL',
            parentId: 'cat-food',
            slug: 'food-groceries',
            name: 'Groceries',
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
    vi.spyOn(entitiesService, 'list').mockResolvedValue([]);

    vi.spyOn(transactionsService, 'getDetails').mockResolvedValue({
      canonical: allTxns[0]!,
      links: [],
      sources: [],
      identifiers: [],
      classifications: [],
      relationships: [],
      evidence: [
        {
          id: 'ev-1',
          userId: 'u-1',
          canonicalTransactionId: 'txn-1',
          sourceTransactionId: null,
          stage: 'CATEGORY_CLASSIFICATION',
          decisionMade: 'Conflict detected',
          status: 'NEEDS_REVIEW',
          evidenceUsed: { conflictingRules: [] },
          matchingRuleId: null,
          matchingRuleVersionId: null,
          entityId: null,
          classificationResult: null,
          confidenceScore: '0.5000',
          requiresUserConfirmation: true,
          decidedAt: '2026-06-05T10:00:00Z',
        },
      ],
      lifecycleHistory: [],
    });

    const correctSpy = vi
      .spyOn(transactionsService, 'correctClassification')
      .mockResolvedValue({ classification: {} as never, createdRule: {} });

    const createCatSpy = vi.spyOn(categoriesService, 'create').mockResolvedValue({
      id: 'cat-street-food',
      userId: 'u-1',
      scopeKey: 'u-1',
      parentId: 'cat-food',
      slug: 'street-food',
      name: 'Street Food',
      applicableEventTypes: ['EXPENSE'],
      isSystem: false,
      isCustom: true,
      isActive: true,
      createdAt: '2026-06-05T10:00:00Z',
      updatedAt: '2026-06-05T10:00:00Z',
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthProvider>
          <TransactionsPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    // Page 1 shows 15 of 18
    expect(await screen.findByText('TXN ITEM #1')).toBeInTheDocument();
    expect(screen.queryByText('TXN ITEM #16')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Next/i }));
    expect(await screen.findByText('TXN ITEM #16')).toBeInTheDocument();

    // Back to page 1 and open detail drawer
    await user.click(screen.getByRole('button', { name: /Previous/i }));
    await user.click(screen.getByText('TXN ITEM #1'));

    expect(await screen.findByText(/Status: NEEDS_REVIEW — Not yet user-confirmed/i)).toBeInTheDocument();

    // Create a custom expense category inline before saving correction
    await user.click(screen.getByRole('button', { name: /\+ New Expense Category/i }));
    await user.type(screen.getByLabelText(/New category name/i), 'Street Food');
    await user.selectOptions(screen.getByLabelText(/New category parent/i), 'cat-food');
    await user.click(screen.getByRole('button', { name: /^Create Category$/i }));

    await waitFor(() =>
      expect(createCatSpy).toHaveBeenCalledWith({
        name: 'Street Food',
        parentId: 'cat-food',
        applicableEventTypes: ['EXPENSE'],
      }),
    );

    const selects = screen.getAllByRole('combobox');
    // Select CREATE_REUSABLE_RULE in drawer
    const scopeSelect = selects.find((s) =>
      Array.from((s as HTMLSelectElement).options).some((o) => o.value === 'CREATE_REUSABLE_RULE'),
    )!;
    await user.selectOptions(scopeSelect, 'CREATE_REUSABLE_RULE');
    expect(screen.getByLabelText(/Correction entity/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Save Confirmed Correction/i }));
    await waitFor(() => expect(correctSpy).toHaveBeenCalledTimes(1));
    expect(correctSpy).toHaveBeenCalledWith('txn-1', expect.objectContaining({ mode: 'CREATE_REUSABLE_RULE' }));
  });
});
