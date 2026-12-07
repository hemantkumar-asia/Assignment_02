import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, setStoredSession } from '../api/client';
import { accountsService } from '../api/services/accounts';
import { authService } from '../api/services/auth';
import { transactionsService } from '../api/services/transactions';
import { AuthProvider } from '../contexts/AuthContext';
import { ImportCenterPage } from '../features/imports/ImportCenterPage';

function seedAuth() {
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
  vi.spyOn(accountsService, 'list').mockResolvedValue([
    {
      id: 'acc-1',
      userId: 'u-1',
      name: 'SBI Savings 0628',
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
}

describe('Statement Import Center — Formats, Duplicate Document & Retry States', () => {
  it('uploads PDF, CSV, XLS, XLSX files directly to POST /api/statements/upload without client-side parsing', async () => {
    seedAuth();
    vi.spyOn(transactionsService, 'listJobs').mockResolvedValue([]);
    const uploadSpy = vi.spyOn(transactionsService, 'uploadStatement').mockResolvedValue({
      job: {
        id: 'job-upload-1',
        userId: 'u-1',
        sourceDocumentId: 'doc-1',
        idempotencyKey: 'k-upload',
        status: 'COMPLETED',
        totalItems: 10,
        processedItems: 10,
        failedItems: 0,
        errorDetails: null,
        retryCount: 0,
        startedAt: '2026-06-01T00:00:00Z',
        completedAt: '2026-06-01T00:00:01Z',
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:01Z',
      },
      sourceDocument: {
        id: 'doc-1',
        sourceType: 'UPI_EXPORT',
        fileName: 'gpay.pdf',
        contentChecksum: 'abc123',
        recordCount: 10,
        uploadedAt: '2026-06-01T00:00:00Z',
      },
      isDuplicateDocument: false,
      results: [],
      errors: [],
      detectedFormat: 'PDF',
      parsedCount: 10,
    });
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <AuthProvider>
          <ImportCenterPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const fileInput = await screen.findByLabelText(/Select statement files/i);
    const files = [
      new File(['%PDF-1.4'], 'gpay.pdf', { type: 'application/pdf' }),
      new File(['date,amount'], 'bank.csv', { type: 'text/csv' }),
      new File(['xlsbytes'], 'legacy.xls', { type: 'application/vnd.ms-excel' }),
      new File(['xlsxbytes'], 'modern.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    ];

    await user.upload(fileInput, files);

    expect(screen.getByText('gpay.pdf')).toBeInTheDocument();
    expect(screen.getByText('bank.csv')).toBeInTheDocument();
    expect(screen.getByText('legacy.xls')).toBeInTheDocument();
    expect(screen.getByText('modern.xlsx')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Submit Selected Files \(4\)/i }));

    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(4));
    expect(uploadSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ accountId: 'acc-1', sourceType: 'UPI_EXPORT' }),
      expect.any(Function),
    );
    expect(
      (await screen.findAllByText(/Parsed & processed 10\/10 rows/i)).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('submits structured JSON batch, displays duplicate warning, and retries failed jobs', async () => {
    seedAuth();
    vi.spyOn(transactionsService, 'listJobs').mockResolvedValue([]);
    const user = userEvent.setup();

    const submitBatchSpy = vi
      .spyOn(transactionsService, 'submitBatch')
      .mockResolvedValueOnce({
        job: {
          id: 'job-1',
          userId: 'u-1',
          sourceDocumentId: 'doc-1',
          idempotencyKey: 'k1',
          status: 'PARTIAL_FAILURE',
          totalItems: 2,
          processedItems: 1,
          failedItems: 1,
          errorDetails: { errors: [{ index: 1, sourceRowRef: 'r2', error: 'Invalid date' }] },
          retryCount: 0,
          startedAt: '2026-06-01T00:00:00Z',
          completedAt: '2026-06-01T00:00:01Z',
          createdAt: '2026-06-01T00:00:00Z',
          updatedAt: '2026-06-01T00:00:01Z',
        },
        sourceDocument: {
          id: 'doc-1',
          sourceType: 'BANK_CSV',
          fileName: 'statement-batch.json',
          contentChecksum: 'abcdef1234567890',
          recordCount: 2,
          uploadedAt: '2026-06-01T00:00:00Z',
        },
        isDuplicateDocument: true,
        results: [],
        errors: [{ index: 1, sourceRowRef: 'r2', error: 'Invalid date' }],
      });

    const retrySpy = vi.spyOn(transactionsService, 'retryJob').mockResolvedValueOnce({
      job: {
        id: 'job-1',
        userId: 'u-1',
        sourceDocumentId: 'doc-1',
        idempotencyKey: 'k1',
        status: 'COMPLETED',
        totalItems: 2,
        processedItems: 2,
        failedItems: 0,
        errorDetails: null,
        retryCount: 1,
        startedAt: '2026-06-01T00:00:00Z',
        completedAt: '2026-06-01T00:00:02Z',
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:02Z',
      },
      sourceDocument: {
        id: 'doc-1',
        sourceType: 'BANK_CSV',
        fileName: 'statement-batch.json',
        contentChecksum: 'abcdef1234567890',
        recordCount: 2,
        uploadedAt: '2026-06-01T00:00:00Z',
      },
      isDuplicateDocument: false,
      results: [],
      errors: [],
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <ImportCenterPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByDisplayValue(/SBI Savings 0628/i)).toBeInTheDocument());

    const textarea = screen.getByLabelText(/Transaction Batch JSON Array/i);
    await user.click(textarea);
    await user.paste('[{"description":"SWIGGY","date":"2026-06-01","amount":"300.00","direction":"DEBIT"}]');
    await user.click(screen.getByRole('button', { name: /Run Batch Intelligence/i }));

    expect(await screen.findByText(/Repeated upload detected by SHA-256 document checksum/i)).toBeInTheDocument();
    expect(screen.getByText(/Row r2: Invalid date/i)).toBeInTheDocument();
    expect(submitBatchSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Retry Job/i }));
    await waitFor(() => expect(retrySpy).toHaveBeenCalledWith('job-1'));
    expect(await screen.findByText('Complete')).toBeInTheDocument();
  });

  it('shows Quick Create Target Account when user has zero accounts and auto-selects it for PDF upload', async () => {
    seedAuth();
    vi.spyOn(accountsService, 'list').mockResolvedValueOnce([]);
    vi.spyOn(transactionsService, 'listJobs').mockResolvedValue([]);
    const createAccSpy = vi.spyOn(accountsService, 'create').mockResolvedValueOnce({
      id: 'acc-new',
      userId: 'u-1',
      name: 'GPay SBI 0628',
      accountType: 'UPI_WALLET',
      providerCode: 'GPAY',
      externalAccountRef: '6299283081',
      maskedNumber: null,
      currency: 'INR',
      isOwnedByUser: true,
      isActive: true,
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthProvider>
          <ImportCenterPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Quick Create Target Account/i)).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/Account name/i), 'GPay SBI 0628');
    await user.type(screen.getByPlaceholderText(/Provider/i), 'GPAY');
    await user.type(screen.getByPlaceholderText(/Account Ref/i), '6299283081');
    await user.click(screen.getByRole('button', { name: /Create & Select Account/i }));

    await waitFor(() => expect(createAccSpy).toHaveBeenCalledTimes(1));
    expect((screen.getByLabelText(/Target Account/i) as HTMLSelectElement).value).toBe('acc-new');
  });

  it('prompts user for PDF password when locked PDF returns PDF_PASSWORD_REQUIRED / PDF_INCORRECT_PASSWORD and unlocks cleanly', async () => {
    seedAuth();
    vi.spyOn(transactionsService, 'listJobs').mockResolvedValue([]);
    const uploadSpy = vi
      .spyOn(transactionsService, 'uploadStatement')
      .mockRejectedValueOnce(new ApiClientError('Password required', 422, 'PDF_PASSWORD_REQUIRED'))
      .mockRejectedValueOnce(new ApiClientError('Incorrect password', 422, 'PDF_INCORRECT_PASSWORD'))
      .mockResolvedValueOnce({
        job: {
          id: 'job-unlocked-1',
          userId: 'u-1',
          sourceDocumentId: 'doc-unlocked-1',
          idempotencyKey: 'k-unlocked',
          status: 'COMPLETED',
          totalItems: 18,
          processedItems: 18,
          failedItems: 0,
          errorDetails: null,
          retryCount: 0,
          startedAt: '2026-06-01T00:00:00Z',
          completedAt: '2026-06-01T00:00:01Z',
          createdAt: '2026-06-01T00:00:00Z',
          updatedAt: '2026-06-01T00:00:01Z',
        },
        sourceDocument: {
          id: 'doc-unlocked-1',
          sourceType: 'UPI_EXPORT',
          fileName: 'locked.pdf',
          contentChecksum: 'lockedchk',
          recordCount: 18,
          uploadedAt: '2026-06-01T00:00:00Z',
        },
        isDuplicateDocument: false,
        results: [
          {
            canonicalTransaction: null,
            identification: {
              decision: 'NEW_TRANSACTION',
              matchTier: 1,
              confidenceScore: '0.9900',
              status: 'MATCHED',
              requiresUserConfirmation: false,
              isRepeatedUpload: false,
              matchedCanonicalId: 'canon-1',
              sourceTransaction: {
                id: 'src-1',
                userId: 'u-1',
                accountId: 'acc-1',
                sourceType: 'UPI_EXPORT',
                sourceDocumentId: 'doc-unlocked-1',
                sourceRowRef: 'row-1',
                rawDescription: 'Paid to Swiggy',
                normalizedDesc: 'PAID TO SWIGGY',
                rawDate: '2026-06-01',
                occurredAt: '2026-06-01T00:00:00Z',
                postedDate: '2026-06-01T00:00:00Z',
                amount: '350.00',
                direction: 'DEBIT',
                currency: 'INR',
                paymentMethod: 'UPI',
                reportedLifecycle: 'POSTED',
                paymentReference: null,
                counterpartyRaw: 'Swiggy',
                counterpartyVpa: null,
                providerCode: 'GPAY',
                strictFingerprint: 'sf-1',
                semanticFingerprint: 'sem-1',
                rawPayload: {},
                createdAt: '2026-06-01T00:00:00Z',
              },
              canonicalTransaction: null,
              sourceLink: {
                id: 'lnk-1',
                userId: 'u-1',
                sourceTransactionId: 'src-1',
                canonicalTransactionId: 'canon-1',
                linkStatus: 'LINKED',
                decision: 'NEW_TRANSACTION',
                matchTier: 1,
                confidenceScore: '1.0000',
                matchEvidence: {},
                resolvedByUser: false,
                resolvedAt: null,
                createdAt: '2026-06-01T00:00:00Z',
                updatedAt: '2026-06-01T00:00:00Z',
              },
              lifecycleTransition: null,
              evidence: {},
            },
            entityRecognition: null,
            understanding: {
              eventType: 'EXPENSE',
              direction: 'DEBIT',
              isExcludedFromSpend: false,
              status: 'MATCHED',
            },
            categorization: {
              category: {
                id: 'cat-food',
                userId: null,
                scopeKey: 'GLOBAL',
                parentId: null,
                slug: 'food-delivery',
                name: 'Food delivery',
                applicableEventTypes: ['EXPENSE'],
                isSystem: true,
                isCustom: false,
                isActive: true,
                createdAt: '2026-06-01T00:00:00Z',
                updatedAt: '2026-06-01T00:00:00Z',
              },
              status: 'MATCHED',
              requiresUserConfirmation: false,
              conflictingRules: [],
              dynamicPrediction: null,
            },
            reconciliation: [],
          },
          {
            canonicalTransaction: null,
            identification: {
              decision: 'NEW_TRANSACTION',
              matchTier: 1,
              confidenceScore: '0.9900',
              status: 'MATCHED',
              requiresUserConfirmation: false,
              isRepeatedUpload: false,
              matchedCanonicalId: 'canon-2',
              sourceTransaction: {
                id: 'src-2',
                userId: 'u-1',
                accountId: 'acc-1',
                sourceType: 'UPI_EXPORT',
                sourceDocumentId: 'doc-unlocked-1',
                sourceRowRef: 'row-2',
                rawDescription: 'Paid to Santosh panipuri',
                normalizedDesc: 'PAID TO SANTOSH PANIPURI',
                rawDate: '2026-06-02',
                occurredAt: '2026-06-02T00:00:00Z',
                postedDate: '2026-06-02T00:00:00Z',
                amount: '40.00',
                direction: 'DEBIT',
                currency: 'INR',
                paymentMethod: 'UPI',
                reportedLifecycle: 'POSTED',
                paymentReference: null,
                counterpartyRaw: 'Santosh panipuri',
                counterpartyVpa: null,
                providerCode: 'GPAY',
                strictFingerprint: 'sf-2',
                semanticFingerprint: 'sem-2',
                rawPayload: {},
                createdAt: '2026-06-02T00:00:00Z',
              },
              canonicalTransaction: null,
              sourceLink: {
                id: 'lnk-2',
                userId: 'u-1',
                sourceTransactionId: 'src-2',
                canonicalTransactionId: 'canon-2',
                linkStatus: 'LINKED',
                decision: 'NEW_TRANSACTION',
                matchTier: 1,
                confidenceScore: '1.0000',
                matchEvidence: {},
                resolvedByUser: false,
                resolvedAt: null,
                createdAt: '2026-06-02T00:00:00Z',
                updatedAt: '2026-06-02T00:00:00Z',
              },
              lifecycleTransition: null,
              evidence: {},
            },
            entityRecognition: null,
            understanding: {
              eventType: 'EXPENSE',
              direction: 'DEBIT',
              isExcludedFromSpend: false,
              status: 'MATCHED',
            },
            categorization: {
              category: null,
              status: 'SUGGESTED',
              requiresUserConfirmation: true,
              conflictingRules: [],
              dynamicPrediction: {
                recommendationStatus: 'SUGGEST',
                selectedCategory: { id: 'cat-rest', slug: 'food-restaurants', name: 'Restaurants' },
              },
            },
            reconciliation: [],
          },
        ],
        errors: [],
        detectedFormat: 'PDF',
        parsedCount: 18,
      });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthProvider>
          <ImportCenterPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const fileInput = await screen.findByLabelText(/Select statement files/i);
    await user.upload(fileInput, new File(['%PDF-1.4'], 'locked.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect((screen.getByLabelText(/Target Account/i) as HTMLSelectElement).value).toBe('acc-1'));

    await user.click(screen.getByRole('button', { name: /Submit Selected Files \(1\)/i }));

    // Password prompt appears inline
    const pwdInput = await screen.findByLabelText(/PDF password for locked\.pdf/i);
    await user.type(pwdInput, 'WrongPass');
    await user.click(screen.getByRole('button', { name: /Unlock & Upload/i }));

    expect(await screen.findByText(/Incorrect password — enter the correct PDF password/i)).toBeInTheDocument();

    const retryPwdInput = screen.getByLabelText(/PDF password for locked\.pdf/i);
    await user.clear(retryPwdInput);
    await user.type(retryPwdInput, 'SmartSpend@2026');
    await user.click(screen.getByRole('button', { name: /Unlock & Upload/i }));

    expect(await screen.findByText(/Parsed & processed 18\/18 rows/i)).toBeInTheDocument();
    expect(await screen.findByText('Food delivery')).toBeInTheDocument();
    expect(await screen.findByText('Suggested: Restaurants')).toBeInTheDocument();
    expect(uploadSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ pdfPassword: 'SmartSpend@2026' }),
      expect.any(Function),
    );
  });

  it('previews ledger mix simulation before upload and lets user selectively confirm rows', async () => {
    seedAuth();
    vi.spyOn(transactionsService, 'listJobs').mockResolvedValue([]);
    const previewSpy = vi.spyOn(transactionsService, 'previewStatement').mockResolvedValueOnce({
      fileName: 'mix.csv',
      fileSizeBytes: 256,
      detectedFormat: 'CSV',
      adapterId: 'csv-generic',
      sourceType: 'BANK_CSV',
      fileChecksum: 'chk-mix-1',
      worksheetsProcessed: [],
      skippedSummaryRows: [],
      isDuplicateDocument: false,
      validCount: 2,
      errorCount: 0,
      mixSummary: {
        newCount: 1,
        existingMatchCount: 1,
        duplicateRiskCount: 0,
        autoCategorizedCount: 1,
        suggestedCount: 0,
        needsReviewCount: 0,
        reconciliationLinkCount: 0,
      },
      previewRows: [
        {
          index: 0,
          sourceRowRef: 'row-1',
          status: 'VALID',
          date: '2026-06-01T00:00:00Z',
          rawDate: '2026-06-01',
          description: 'UPI/DR/SWIGGY',
          amount: '350.00',
          direction: 'DEBIT',
          currency: 'INR',
          paymentMethod: 'UPI',
          paymentReference: '60441234',
          warnings: [],
          error: null,
          mixImpact: 'NEW_ENTRY',
          matchDecision: 'NEW_TRANSACTION',
          isRepeatedUpload: false,
          matchedExisting: null,
          predictedEntity: 'Swiggy',
          predictedEventType: 'EXPENSE',
          predictedCategory: 'Food delivery',
          suggestedCategory: null,
          classificationStatus: 'MATCHED',
          appliedRuleName: 'System merchant mapping: Swiggy',
          reconciliationMatch: null,
        },
        {
          index: 1,
          sourceRowRef: 'row-2',
          status: 'VALID',
          date: '2026-06-02T00:00:00Z',
          rawDate: '2026-06-02',
          description: 'RENT TRANSFER',
          amount: '15000.00',
          direction: 'DEBIT',
          currency: 'INR',
          paymentMethod: 'NEFT',
          paymentReference: 'NEFT11',
          warnings: [],
          error: null,
          mixImpact: 'EXISTING_MATCH',
          matchDecision: 'EXISTING_TRANSACTION',
          isRepeatedUpload: true,
          matchedExisting: {
            id: 'canon-rent',
            description: 'RENT TRANSFER MAY',
            date: '2026-06-02T00:00:00Z',
            amount: '15000.00',
            accountName: 'SBI Savings 0628',
          },
          predictedEntity: null,
          predictedEventType: 'EXPENSE',
          predictedCategory: null,
          suggestedCategory: null,
          classificationStatus: 'UNKNOWN',
          appliedRuleName: null,
          reconciliationMatch: null,
        },
      ],
      commitItems: [
        {
          accountId: 'acc-1',
          sourceType: 'BANK_CSV',
          sourceRowRef: 'row-1',
          description: 'UPI/DR/SWIGGY',
          date: '2026-06-01',
          amount: '350.00',
          direction: 'DEBIT',
        },
        {
          accountId: 'acc-1',
          sourceType: 'BANK_CSV',
          sourceRowRef: 'row-2',
          description: 'RENT TRANSFER',
          date: '2026-06-02',
          amount: '15000.00',
          direction: 'DEBIT',
        },
      ],
    });

    const submitBatchSpy = vi.spyOn(transactionsService, 'submitBatch').mockResolvedValueOnce({
      job: {
        id: 'job-mix-commit',
        userId: 'u-1',
        sourceDocumentId: 'doc-mix',
        idempotencyKey: 'k-mix',
        status: 'COMPLETED',
        totalItems: 1,
        processedItems: 1,
        failedItems: 0,
        errorDetails: null,
        retryCount: 0,
        startedAt: '2026-06-01T00:00:00Z',
        completedAt: '2026-06-01T00:00:01Z',
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:01Z',
      },
      sourceDocument: {
        id: 'doc-mix',
        sourceType: 'BANK_CSV',
        fileName: 'mix.csv',
        contentChecksum: 'chk-mix-1',
        recordCount: 1,
        uploadedAt: '2026-06-01T00:00:00Z',
      },
      isDuplicateDocument: false,
      results: [],
      errors: [],
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthProvider>
          <ImportCenterPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const fileInput = await screen.findByLabelText(/Select statement files/i);
    await user.upload(fileInput, new File(['date,amount'], 'mix.csv', { type: 'text/csv' }));
    await waitFor(() =>
      expect((screen.getByLabelText(/Target Account/i) as HTMLSelectElement).value).toBe('acc-1'),
    );

    await user.click(screen.getByRole('button', { name: /Preview Before Upload/i }));

    expect(await screen.findByText(/Pre-Upload Preview & Ledger Mix — mix\.csv/i)).toBeInTheDocument();
    expect(previewSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Already Imported')).toBeInTheDocument();
    expect(screen.getByText('Food delivery')).toBeInTheDocument();

    // Uncheck already-matched rows and commit only the 1 new row
    await user.click(screen.getByRole('button', { name: /Uncheck Already-Matched Rows/i }));
    await user.click(screen.getByRole('button', { name: /Confirm & Mix 1 Row\(s\) Into Ledger/i }));

    await waitFor(() => expect(submitBatchSpy).toHaveBeenCalledTimes(1));
    expect(submitBatchSpy.mock.calls[0]?.[0]?.items).toHaveLength(1);
  });
});
