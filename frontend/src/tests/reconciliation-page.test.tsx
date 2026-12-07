import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { accountsService } from '../api/services/accounts';
import { categoriesService } from '../api/services/categoriesRules';
import { reconciliationService } from '../api/services/reconciliation';
import { transactionsService } from '../api/services/transactions';
import { NotificationProvider } from '../contexts/NotificationContext';
import { ReconciliationPage } from '../features/reconciliation/ReconciliationPage';
import type { StandardCanonicalTransaction, TransactionRelationshipRecord } from '../types/api';

describe('ReconciliationPage — Logic & Tab Filtering Fixes', () => {
  it('excludes inactive/rejected links, supports changing Event Type in review, and allows manual counterpart linking', async () => {
    const revTxn: StandardCanonicalTransaction = {
      id: 'txn-rev-1',
      userId: 'user-1',
      accountId: 'acc-1',
      primarySourceTransactionId: 'src-1',
      amount: '2000.0000',
      currency: 'INR',
      direction: 'DEBIT',
      transactionDate: '2026-11-15T00:00:00Z',
      postedDate: '2026-11-15T00:00:00Z',
      originalDescription: 'REV-IMPS-818616336097-SUMIT DAS',
      normalizedDescription: 'REV IMPS 818616336097 SUMIT DAS',
      paymentReference: null,
      paymentMethod: 'IMPS',
      entityId: null,
      eventType: 'REVERSAL',
      categoryId: null,
      lifecycleStatus: 'POSTED',
      lifecycleUpdatedAt: '2026-11-15T00:00:00Z',
      status: 'UNKNOWN',
      isUserConfirmed: false,
      isExcludedFromSpend: true,
      createdAt: '2026-11-15T00:00:00Z',
      updatedAt: '2026-11-15T00:00:00Z',
    };

    const origTxn: StandardCanonicalTransaction = {
      ...revTxn,
      id: 'txn-orig-1',
      originalDescription: 'IMPS-818616336097-SUMIT DAS',
      normalizedDescription: 'IMPS 818616336097 SUMIT DAS',
      eventType: 'LOAN_REPAYMENT',
      status: 'MATCHED',
      isExcludedFromSpend: false,
    };

    const relationships: TransactionRelationshipRecord[] = [
      {
        id: 'rel-rejected',
        userId: 'user-1',
        sourceCanonicalId: 'txn-rev-1',
        targetCanonicalId: 'txn-orig-1',
        relationshipType: 'REVERSAL',
        allocatedAmount: '2000.0000',
        currency: 'INR',
        status: 'UNKNOWN',
        confidenceScore: '0.8000',
        evidenceSummary: {},
        isUserConfirmed: false,
        createdAt: '2026-11-15T00:00:00Z',
        updatedAt: '2026-11-15T00:00:00Z',
      },
    ];

    vi.spyOn(reconciliationService, 'listPendingDuplicates').mockResolvedValue([]);
    vi.spyOn(transactionsService, 'search').mockResolvedValue([revTxn, origTxn]);
    vi.spyOn(categoriesService, 'getTree').mockResolvedValue([]);
    vi.spyOn(accountsService, 'list').mockResolvedValue([
      {
        id: 'acc-1',
        userId: 'user-1',
        name: 'Primary Bank / UPI',
        accountType: 'UPI_WALLET',
        providerCode: 'HDFC',
        externalAccountRef: 'HDFC-1',
        maskedNumber: null,
        currency: 'INR',
        isOwnedByUser: true,
        isActive: true,
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ]);
    vi.spyOn(reconciliationService, 'listAllRelationships').mockResolvedValue(relationships);
    const correctSpy = vi
      .spyOn(transactionsService, 'correctClassification')
      .mockResolvedValue({ classification: {} as never, createdRule: null });
    const splitSpy = vi
      .spyOn(reconciliationService, 'createSplitLink')
      .mockResolvedValue({ ...relationships[0]!, status: 'VERIFIED', isUserConfirmed: true });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <NotificationProvider>
          <ReconciliationPage />
        </NotificationProvider>
      </MemoryRouter>,
    );

    // Rejected/UNKNOWN relationship must NOT count toward Matched Relationships,
    // and txn-rev-1 must remain in Unmatched Reconciliation Events (1).
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Matched Relationships \(0\)/i })).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Unmatched Reconciliation Events \(1\)/i }),
      ).toBeInTheDocument();
    });

    // Review queue must allow updating Event Type before Confirm
    await user.click(screen.getByRole('button', { name: /Needs Manual Review \(1\)/i }));
    const eventSelect = screen.getByLabelText(/Select event type for REV-IMPS-818616336097-SUMIT DAS/i);
    await user.selectOptions(eventSelect, 'EXPENSE');
    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    expect(correctSpy).toHaveBeenCalledWith(
      'txn-rev-1',
      expect.objectContaining({ eventType: 'EXPENSE' }),
    );

    // Unmatched tab exposes Link Counterpart form calling createSplitLink
    await user.click(screen.getByRole('button', { name: /Unmatched Reconciliation Events \(1\)/i }));
    await user.click(screen.getByRole('button', { name: /Link Counterpart/i }));
    const targetSelect = screen.getByLabelText(/Counterpart transaction/i);
    await user.selectOptions(targetSelect, 'txn-orig-1');
    await user.click(screen.getByRole('button', { name: /Save Link/i }));
    expect(splitSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceCanonicalId: 'txn-rev-1',
        targetCanonicalId: 'txn-orig-1',
        relationshipType: 'REVERSAL',
      }),
    );
  });
});
