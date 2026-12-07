import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { accountsService } from '../../api/services/accounts';
import { transactionsService } from '../../api/services/transactions';
import { ProcessingBanner, ProcessingLogo } from '../../components/ui/BrandLogo';
import { Card, EmptyState, ErrorState, StatusBadge } from '../../components/ui/Primitives';
import { useNotifications } from '../../contexts/NotificationContext';
import type {
  AccountRecord,
  AccountType,
  BatchProcessResponse,
  ProcessingJobRecord,
  RawTransactionSubmitInput,
  SourceDocumentSummary,
  SourceType,
  StatementPreviewResponse,
} from '../../types/api';
import { formatCurrency } from '../../utils/money';

type SupportedFormat = 'PDF' | 'CSV' | 'XLS' | 'XLSX' | 'JSON';

interface QueuedStatementFile {
  id: string;
  file: File;
  format: SupportedFormat;
  sourceType: SourceType;
  uploadProgress: number;
  status: 'QUEUED' | 'UPLOADING' | 'NEEDS_PASSWORD' | 'COMPLETED' | 'DUPLICATE_DOC' | 'FAILED';
  pdfPassword?: string;
  showPassword?: boolean;
  passwordPrompt?: 'REQUIRED' | 'INCORRECT' | null;
  pendingAction?: 'preview' | 'upload';
  message?: string;
  response?: BatchProcessResponse;
}

function detectFormat(filename: string): SupportedFormat | null {
  const ext = filename.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'PDF';
  if (ext === 'csv') return 'CSV';
  if (ext === 'xls') return 'XLS';
  if (ext === 'xlsx') return 'XLSX';
  if (ext === 'json') return 'JSON';
  return null;
}

function defaultSourceForFormat(fmt: SupportedFormat): SourceType {
  if (fmt === 'CSV') return 'BANK_CSV';
  if (fmt === 'PDF') return 'UPI_EXPORT';
  if (fmt === 'XLS' || fmt === 'XLSX') return 'BANK_CSV';
  return 'JSON_FEED';
}

export const ImportCenterPage: React.FC = () => {
  const { notify, syncWorkspaceAlerts } = useNotifications();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [showQuickAccountForm, setShowQuickAccountForm] = useState(false);
  const [quickAccName, setQuickAccName] = useState('');
  const [quickAccType, setQuickAccType] = useState<AccountType>('UPI_WALLET');
  const [quickAccProvider, setQuickAccProvider] = useState('');
  const [quickAccRef, setQuickAccRef] = useState('');
  const [quickAccError, setQuickAccError] = useState<string | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<QueuedStatementFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);

  // Batch JSON payload submission (POST /api/transactions/batch)
  const [batchJsonText, setBatchJsonText] = useState('');
  const [batchSourceType, setBatchSourceType] = useState<SourceType>('BANK_CSV');
  const [batchFileName, setBatchFileName] = useState('statement-batch.json');
  const [batchProgress, setBatchProgress] = useState<number>(0);
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [latestBatchResult, setLatestBatchResult] = useState<BatchProcessResponse | null>(null);

  // Import job history & retained source documents
  const [jobs, setJobs] = useState<ProcessingJobRecord[]>([]);
  const [documents, setDocuments] = useState<SourceDocumentSummary[]>([]);
  const [preCommitPreview, setPreCommitPreview] = useState<{
    queueItemId: string | null;
    file: File | null;
    sourceType: SourceType;
    pdfPassword?: string;
    edited: boolean;
    selectedIndices: Set<number>;
    preview: StatementPreviewResponse;
  } | null>(null);
  const [previewFilter, setPreviewFilter] = useState<
    'ALL' | 'NEW' | 'MATCHES' | 'LINKS' | 'REVIEW'
  >('ALL');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [commitPreviewLoading, setCommitPreviewLoading] = useState(false);
  const [lookupJobId, setLookupJobId] = useState('');
  const [jobActionError, setJobActionError] = useState<string | null>(null);

  const loadAccountsAndJobs = useCallback(async () => {
    try {
      const [accs, jobList] = await Promise.all([
        accountsService.list(),
        transactionsService.listJobs().catch(() => []),
      ]);
      setAccounts(accs);
      if (accs[0]) {
        const firstId = accs[0].id;
        setSelectedAccountId((prev) => prev || firstId);
      }
      if (accs.length === 0) {
        setShowQuickAccountForm(true);
      }
      setJobs(jobList);
      syncWorkspaceAlerts({
        failedJobsCount: jobList.filter((j) => j.status === 'FAILED').length,
      });
      void transactionsService
        .listDocuments?.()
        .then(setDocuments)
        .catch(() => {});
    } catch {
      // ignore initial load failures; handled on action
    }
  }, [syncWorkspaceAlerts]);

  const handleQuickCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickAccError(null);
    try {
      const created = await accountsService.create({
        name: quickAccName.trim(),
        accountType: quickAccType,
        providerCode: quickAccProvider.trim() || 'BANK',
        externalAccountRef: quickAccRef.trim() || `ACC-${Date.now()}`,
        currency: 'INR',
      });
      setAccounts((prev) => [...prev, created]);
      setSelectedAccountId(created.id);
      setShowQuickAccountForm(false);
      setQuickAccName('');
      setQuickAccProvider('');
      setQuickAccRef('');
      setFormatError(null);
      notify({
        type: 'success',
        title: 'Account created',
        message: `"${created.name}" is ready to receive imported statements.`,
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to create account';
      setQuickAccError(msg);
      notify({ type: 'error', title: 'Account creation failed', message: msg });
    }
  };

  useEffect(() => {
    void loadAccountsAndJobs();
  }, [loadAccountsAndJobs]);

  const rememberJob = (job: ProcessingJobRecord) => {
    setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
  };

  const addFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    setFormatError(null);
    const additions: QueuedStatementFile[] = [];

    for (const file of Array.from(fileList)) {
      const fmt = detectFormat(file.name);
      if (!fmt) {
        setFormatError(
          `Unsupported file "${file.name}". Supported formats: PDF, CSV, XLS, XLSX, JSON.`,
        );
        continue;
      }
      additions.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        format: fmt,
        sourceType: defaultSourceForFormat(fmt),
        uploadProgress: 0,
        status: 'QUEUED',
      });
    }

    if (additions.length > 0) {
      setQueuedFiles((prev) => [...prev, ...additions]);
    }
  };

  const getPdfPasswordErrorKind = (err: unknown): 'REQUIRED' | 'INCORRECT' | null => {
    if (!(err instanceof ApiClientError)) return null;
    if (err.code === 'PDF_INCORRECT_PASSWORD') return 'INCORRECT';
    if (err.code === 'PDF_PASSWORD_REQUIRED') return 'REQUIRED';
    return null;
  };

  const uploadSingleQueuedFile = async (item: QueuedStatementFile) => {
    if (!selectedAccountId) return;
    setQueuedFiles((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? { ...q, status: 'UPLOADING', uploadProgress: 10, message: undefined }
          : q,
      ),
    );

    try {
      const resp = await transactionsService.uploadStatement(
        {
          file: item.file,
          accountId: selectedAccountId,
          sourceType: item.sourceType,
          ...(item.pdfPassword ? { pdfPassword: item.pdfPassword } : {}),
        },
        (ev) => {
          const pct = ev.total ? Math.round((ev.loaded / ev.total) * 100) : 85;
          setQueuedFiles((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, uploadProgress: pct } : q)),
          );
        },
      );

      rememberJob(resp.job);
      setLatestBatchResult(resp);
      void transactionsService
        .listDocuments?.()
        .then(setDocuments)
        .catch(() => {});
      setQueuedFiles((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                uploadProgress: 100,
                status: resp.isDuplicateDocument ? 'DUPLICATE_DOC' : 'COMPLETED',
                pdfPassword: '',
                passwordPrompt: null,
                pendingAction: undefined,
                message: resp.isDuplicateDocument
                  ? 'Duplicate statement checksum detected; existing canonical events preserved.'
                  : `Parsed & processed ${resp.job.processedItems}/${resp.job.totalItems} rows (${resp.job.failedItems} errors).`,
                response: resp,
              }
            : q,
        ),
      );
      if (resp.isDuplicateDocument) {
        notify({
          type: 'warning',
          title: 'Duplicate statement detected',
          message: `"${item.file.name}" matches a previously imported statement checksum; existing entries were preserved.`,
        });
      } else {
        notify({
          type: 'success',
          title: 'Statement processed',
          message: `${item.file.name}: ${resp.job.processedItems}/${resp.job.totalItems} rows imported.`,
          actionLabel: 'View transactions',
          actionPath: '/transactions',
        });
      }
    } catch (err) {
      const pwdKind = getPdfPasswordErrorKind(err);
      if (pwdKind) {
        setQueuedFiles((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  uploadProgress: 0,
                  status: 'NEEDS_PASSWORD',
                  passwordPrompt: pwdKind,
                  pendingAction: 'upload',
                  message:
                    pwdKind === 'INCORRECT'
                      ? 'Incorrect PDF password. Please verify and try again.'
                      : 'This PDF is password-protected. Enter its password to unlock.',
                }
              : q,
          ),
        );
        notify({
          type: 'warning',
          title: pwdKind === 'INCORRECT' ? 'Incorrect PDF password' : 'PDF password required',
          message: `Enter the password for "${item.file.name}" to unlock and extract transactions.`,
        });
        return;
      }

      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Upload failed';
      setQueuedFiles((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'FAILED',
                passwordPrompt: null,
                pendingAction: undefined,
                message: msg,
              }
            : q,
        ),
      );
      notify({ type: 'error', title: `Import failed: ${item.file.name}`, message: msg });
    }
  };

  const processQueuedFiles = async () => {
    if (!selectedAccountId) {
      setFormatError('Select a target account before importing statements.');
      return;
    }

    for (const item of queuedFiles) {
      if (item.status === 'COMPLETED' || item.status === 'DUPLICATE_DOC') continue;
      await uploadSingleQueuedFile(item);
    }
  };

  const previewSingleQueuedFile = async (target: QueuedStatementFile) => {
    if (!selectedAccountId) {
      setFormatError('Select a target account before previewing statements.');
      return;
    }
    setFormatError(null);
    setPreviewLoading(true);
    try {
      const preview = await transactionsService.previewStatement({
        file: target.file,
        accountId: selectedAccountId,
        sourceType: target.sourceType,
        ...(target.pdfPassword ? { pdfPassword: target.pdfPassword } : {}),
      });
      const validIndices = new Set(
        preview.previewRows.filter((r) => r.status === 'VALID').map((r) => r.index),
      );
      setPreviewFilter('ALL');
      setPreCommitPreview({
        queueItemId: target.id,
        file: target.file,
        sourceType: target.sourceType,
        pdfPassword: target.pdfPassword,
        edited: false,
        selectedIndices: validIndices,
        preview,
      });
      setQueuedFiles((prev) =>
        prev.map((q) =>
          q.id === target.id
            ? { ...q, status: 'QUEUED', passwordPrompt: null, pendingAction: undefined, message: undefined }
            : q,
        ),
      );
      notify({
        type: 'info',
        title: `Preview ready: ${target.file.name}`,
        message: `${preview.mixSummary?.newCount ?? preview.validCount} new entry(s), ${preview.mixSummary?.existingMatchCount ?? 0} already in ledger, ${preview.mixSummary?.duplicateRiskCount ?? 0} duplicate risk.`,
      });
    } catch (err) {
      const pwdKind = getPdfPasswordErrorKind(err);
      if (pwdKind) {
        setQueuedFiles((prev) =>
          prev.map((q) =>
            q.id === target.id
              ? {
                  ...q,
                  status: 'NEEDS_PASSWORD',
                  passwordPrompt: pwdKind,
                  pendingAction: 'preview',
                  message:
                    pwdKind === 'INCORRECT'
                      ? 'Incorrect PDF password. Please verify and try again.'
                      : 'This PDF is password-protected. Enter its password to unlock.',
                }
              : q,
          ),
        );
        return;
      }
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Preview extraction failed';
      setFormatError(msg);
      setQueuedFiles((prev) =>
        prev.map((q) =>
          q.id === target.id
            ? {
                ...q,
                status: 'FAILED',
                passwordPrompt: null,
                pendingAction: undefined,
                message: msg,
              }
            : q,
        ),
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePreviewFirstQueued = async () => {
    if (!selectedAccountId) {
      setFormatError('Select a target account before previewing statements.');
      return;
    }
    const target = queuedFiles.find(
      (q) => q.status === 'QUEUED' || q.status === 'FAILED' || q.status === 'NEEDS_PASSWORD',
    );
    if (!target) {
      setFormatError('Queue at least one statement file to preview.');
      return;
    }
    await previewSingleQueuedFile(target);
  };

  const updatePreviewRowField = (
    idx: number,
    field: 'date' | 'description' | 'amount',
    value: string,
  ) => {
    setPreCommitPreview((prev) => {
      if (!prev) return null;
      const nextItems = prev.preview.commitItems.map((item, i) =>
        i === idx ? { ...item, [field]: value } : item,
      );
      const nextRows = prev.preview.previewRows.map((row, i) => {
        if (i !== idx) return row;
        return {
          ...row,
          rawDate: field === 'date' ? value : row.rawDate,
          description: field === 'description' ? value : row.description,
          amount: field === 'amount' ? value : row.amount,
          status:
            row.status === 'ERROR' && (field === 'date' || field === 'amount') && value.trim()
              ? ('VALID' as const)
              : row.status,
          error:
            row.status === 'ERROR' && (field === 'date' || field === 'amount') && value.trim()
              ? null
              : row.error,
        };
      });
      const nextIndices = new Set(prev.selectedIndices);
      if (
        nextRows[idx]?.status === 'VALID' &&
        prev.preview.previewRows[idx]?.status === 'ERROR'
      ) {
        nextIndices.add(idx);
      }
      const validCount = nextRows.filter((r) => r.status === 'VALID').length;
      return {
        ...prev,
        edited: true,
        selectedIndices: nextIndices,
        preview: {
          ...prev.preview,
          commitItems: nextItems,
          previewRows: nextRows,
          validCount,
          errorCount: nextRows.length - validCount,
        },
      };
    });
  };

  const togglePreviewRowSelection = (rowIndex: number) => {
    setPreCommitPreview((prev) => {
      if (!prev) return null;
      const next = new Set(prev.selectedIndices);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return { ...prev, selectedIndices: next };
    });
  };

  const excludeAlreadyMatchedInPreview = () => {
    setPreCommitPreview((prev) => {
      if (!prev) return null;
      const next = new Set(
        prev.preview.previewRows
          .filter((r) => r.status === 'VALID' && r.mixImpact !== 'EXISTING_MATCH')
          .map((r) => r.index),
      );
      return { ...prev, selectedIndices: next };
    });
  };

  const handleCommitPreview = async () => {
    if (!preCommitPreview || !selectedAccountId) return;
    setCommitPreviewLoading(true);
    setFormatError(null);
    try {
      const { preview, file, sourceType, queueItemId, edited, pdfPassword, selectedIndices } =
        preCommitPreview;
      const selectedValidIndices = preview.previewRows
        .filter((r) => r.status === 'VALID' && selectedIndices.has(r.index))
        .map((r) => r.index);

      if (selectedValidIndices.length === 0) {
        setFormatError('Select at least one valid row to import.');
        return;
      }

      const allValidSelected = selectedValidIndices.length === preview.validCount;
      const resp =
        file && preview.errorCount === 0 && !edited && allValidSelected
          ? await transactionsService.uploadStatement({
              file,
              accountId: selectedAccountId,
              sourceType,
              ...(pdfPassword ? { pdfPassword } : {}),
            })
          : await transactionsService.submitBatch({
              sourceType: preview.sourceType,
              fileName: preview.fileName,
              idempotencyKey: `FILE:${preview.sourceType}:${selectedAccountId}:${preview.fileChecksum}${edited || !allValidSelected ? `-sel${selectedValidIndices.length}` : ''}`,
              items: selectedValidIndices
                .map((idx) => preview.commitItems[idx])
                .filter((item): item is RawTransactionSubmitInput => Boolean(item)),
            });

      rememberJob(resp.job);
      setLatestBatchResult(resp);
      if (queueItemId) {
        setQueuedFiles((prev) =>
          prev.map((q) =>
            q.id === queueItemId
              ? {
                  ...q,
                  uploadProgress: 100,
                  status: resp.isDuplicateDocument ? 'DUPLICATE_DOC' : 'COMPLETED',
                  pdfPassword: '',
                  passwordPrompt: null,
                  pendingAction: undefined,
                  message: resp.isDuplicateDocument
                    ? 'Duplicate statement checksum detected; existing canonical events preserved.'
                    : `Committed ${resp.job.processedItems}/${resp.job.totalItems} previewed rows.`,
                  response: resp,
                }
              : q,
          ),
        );
      }
      setPreCommitPreview(null);
      notify({
        type: resp.isDuplicateDocument ? 'warning' : 'success',
        title: resp.isDuplicateDocument ? 'Duplicate checksum preserved' : 'Preview committed to ledger',
        message: resp.isDuplicateDocument
          ? 'Existing canonical records were preserved without duplicating entries.'
          : `Committed ${resp.job.processedItems}/${resp.job.totalItems} row(s).`,
        actionLabel: 'Open ledger',
        actionPath: '/transactions',
      });
      void transactionsService
        .listDocuments?.()
        .then(setDocuments)
        .catch(() => {});
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to commit previewed rows';
      setFormatError(msg);
      notify({ type: 'error', title: 'Commit failed', message: msg });
    } finally {
      setCommitPreviewLoading(false);
    }
  };

  const parseBatchItemsFromText = (): RawTransactionSubmitInput[] => {
    const parsed = JSON.parse(batchJsonText) as Array<Partial<RawTransactionSubmitInput>>;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('Provide a non-empty JSON array of transaction records.');
    }
    return parsed.map((row, idx) => ({
      accountId: row.accountId ?? selectedAccountId,
      sourceType: (row.sourceType as SourceType) ?? batchSourceType,
      sourceRowRef: row.sourceRowRef ?? `batch-row-${idx + 1}`,
      description: row.description,
      date: row.date ?? new Date().toISOString().slice(0, 10),
      amount: row.amount,
      debitAmount: row.debitAmount,
      creditAmount: row.creditAmount,
      direction: row.direction,
      currency: row.currency ?? 'INR',
      utr: row.utr,
      rrn: row.rrn,
      bankRef: row.bankRef,
    }));
  };

  const handlePreviewJsonBatch = async () => {
    if (!selectedAccountId) {
      setBatchError('Please select a target account first.');
      return;
    }
    setBatchError(null);
    setPreviewLoading(true);
    try {
      const items = parseBatchItemsFromText();
      const preview = await transactionsService.previewBatch({
        sourceType: batchSourceType,
        fileName: batchFileName || 'statement-batch.json',
        items,
      });
      const validIndices = new Set(
        preview.previewRows.filter((r) => r.status === 'VALID').map((r) => r.index),
      );
      setPreviewFilter('ALL');
      setPreCommitPreview({
        queueItemId: null,
        file: null,
        sourceType: batchSourceType,
        edited: false,
        selectedIndices: validIndices,
        preview,
      });
      notify({
        type: 'info',
        title: 'Batch mix preview ready',
        message: `${preview.mixSummary?.newCount ?? preview.validCount} new, ${preview.mixSummary?.existingMatchCount ?? 0} already in ledger.`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Batch preview failed';
      setBatchError(msg);
      notify({ type: 'error', title: 'Preview failed', message: msg });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSubmitJsonBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccountId) {
      setBatchError('Please select a target account first.');
      return;
    }
    setBatchError(null);
    setBatchSubmitting(true);
    setBatchProgress(15);

    try {
      const items = parseBatchItemsFromText();

      const resp = await transactionsService.submitBatch(
        {
          sourceType: batchSourceType,
          fileName: batchFileName || undefined,
          items,
        },
        (ev) => {
          const pct = ev.total ? Math.round((ev.loaded / ev.total) * 100) : 90;
          setBatchProgress(pct);
        },
      );
      setBatchProgress(100);
      setLatestBatchResult(resp);
      rememberJob(resp.job);
      notify({
        type: 'success',
        title: 'JSON batch processed',
        message: `Processed ${resp.job.processedItems}/${resp.job.totalItems} items.`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Batch submission failed';
      setBatchError(msg);
      notify({ type: 'error', title: 'Batch ingestion failed', message: msg });
    } finally {
      setBatchSubmitting(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setJobActionError(null);
    try {
      const resp = await transactionsService.retryJob(jobId);
      rememberJob(resp.job);
      setLatestBatchResult(resp);
      notify({
        type: 'success',
        title: 'Job retried',
        message: `Processed ${resp.job.processedItems}/${resp.job.totalItems} rows.`,
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Retry failed';
      setJobActionError(msg);
      notify({ type: 'error', title: 'Retry failed', message: msg });
    }
  };

  const handleLookupJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupJobId.trim()) return;
    setJobActionError(null);
    try {
      const job = await transactionsService.getJob(lookupJobId.trim());
      rememberJob(job);
      setLookupJobId('');
    } catch (err) {
      setJobActionError(err instanceof ApiClientError ? err.message : 'Job not found');
    }
  };

  const activeUploadingFile = queuedFiles.find((q) => q.status === 'UPLOADING');
  const isAnyProcessing =
    Boolean(activeUploadingFile) || previewLoading || commitPreviewLoading || batchSubmitting;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">Statement Import Center</h1>
        <p className="mt-1 text-sm text-stone-500">
          Upload bank, credit card, and UPI statements for parsing, deduplication, and review
        </p>
      </div>

      {isAnyProcessing && (
        <ProcessingBanner
          title={
            activeUploadingFile
              ? `Processing "${activeUploadingFile.file.name}"`
              : previewLoading
                ? 'Extracting statement rows for preview'
                : commitPreviewLoading
                  ? 'Committing verified rows to ledger'
                  : 'Running JSON batch ingestion'
          }
          detail="Decrypting, normalizing descriptions, detecting duplicates, and applying classification rules..."
          progress={
            activeUploadingFile
              ? activeUploadingFile.uploadProgress
              : batchSubmitting
                ? batchProgress
                : undefined
          }
        />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Multi-file Drag & Drop Zone */}
        <Card
          title="Statement File Upload"
          subtitle="Supports PDF, CSV, XLS, XLSX (plus structured JSON batch)"
        >
          <div className="mb-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="import-account" className="block text-xs font-medium text-stone-700">
                Target Account
              </label>
              <button
                type="button"
                onClick={() => setShowQuickAccountForm((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5E4E] hover:text-[#0B4A3D]"
              >
                <Plus className="h-3 w-3" />
                {showQuickAccountForm ? 'Cancel' : 'New Account'}
              </button>
            </div>
            <select
              id="import-account"
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 outline-none focus:border-[#0F5E4E]"
            >
              {accounts.length === 0 && (
                <option value="">No accounts yet — create one below</option>
              )}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.providerCode})
                </option>
              ))}
            </select>

            {showQuickAccountForm && (
              <form
                onSubmit={handleQuickCreateAccount}
                className="space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs"
              >
                <p className="font-semibold text-stone-900">Quick Create Target Account</p>
                {quickAccError && <p className="text-[11px] text-rose-700">{quickAccError}</p>}
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Account name (e.g. GPay / SBI 0628)"
                    value={quickAccName}
                    onChange={(e) => setQuickAccName(e.target.value)}
                    className="col-span-2 rounded border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900"
                  />
                  <select
                    aria-label="New account type"
                    value={quickAccType}
                    onChange={(e) => setQuickAccType(e.target.value as AccountType)}
                    className="rounded border border-stone-300 bg-white px-2 py-1.5 text-stone-900"
                  >
                    <option value="UPI_WALLET">UPI_WALLET</option>
                    <option value="BANK_SAVINGS">BANK_SAVINGS</option>
                    <option value="BANK_CURRENT">BANK_CURRENT</option>
                    <option value="CREDIT_CARD">CREDIT_CARD</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Provider (GPAY, SBI, HDFC)"
                    value={quickAccProvider}
                    onChange={(e) => setQuickAccProvider(e.target.value)}
                    className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Account Ref / Phone / Last 4"
                    value={quickAccRef}
                    onChange={(e) => setQuickAccRef(e.target.value)}
                    className="col-span-2 rounded border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded bg-[#0F5E4E] py-1.5 font-semibold text-white hover:bg-[#0B4A3D]"
                >
                  Create & Select Account
                </button>
              </form>
            )}
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              addFiles(e.dataTransfer.files);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
              isDragging
                ? 'border-[#0F5E4E] bg-[#0F5E4E]/5'
                : 'border-stone-300 bg-stone-50/70 hover:border-stone-400 hover:bg-stone-50'
            }`}
          >
            <UploadCloud className="mb-3 h-9 w-9 text-[#0F5E4E]" />
            <p className="text-sm font-medium text-stone-800">
              Drag & drop statements here, or click to browse
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Accepted formats: .pdf, .csv, .xls, .xlsx, .json (multi-file supported)
            </p>
            <input
              type="file"
              aria-label="Select statement files"
              multiple
              accept=".pdf,.csv,.xls,.xlsx,.json"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
              className="sr-only"
            />
          </label>

          {formatError && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{formatError}</span>
            </div>
          )}

          {queuedFiles.length > 0 && (
            <div className="mt-4 space-y-2.5">
              {queuedFiles.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-stone-200 bg-stone-50/70 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {item.format === 'PDF' ? (
                        <FileText className="h-4 w-4 shrink-0 text-rose-600" />
                      ) : (
                        <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-medium text-stone-900">{item.file.name}</p>
                          {item.status === 'UPLOADING' && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-medium text-[#0F5E4E]">
                              <ProcessingLogo size="xs" />
                              Processing
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500">
                          {item.format} · {(item.file.size / 1024).toFixed(1)} KB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {(item.status === 'QUEUED' ||
                        item.status === 'FAILED' ||
                        item.status === 'NEEDS_PASSWORD') && (
                        <button
                          type="button"
                          disabled={previewLoading}
                          onClick={() => void previewSingleQueuedFile(item)}
                          className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-medium text-[#0F5E4E] hover:bg-teal-100 disabled:opacity-50"
                        >
                          <Eye className="h-3 w-3" /> Preview
                        </button>
                      )}
                      <select
                        aria-label={`Source type for ${item.file.name}`}
                        value={item.sourceType}
                        onChange={(e) =>
                          setQueuedFiles((prev) =>
                            prev.map((q) =>
                              q.id === item.id
                                ? { ...q, sourceType: e.target.value as SourceType }
                                : q,
                            ),
                          )
                        }
                        className="rounded border border-stone-300 bg-white px-2 py-1 text-[11px] text-stone-800"
                      >
                        <option value="UPI_EXPORT">UPI_EXPORT</option>
                        <option value="BANK_CSV">BANK_CSV</option>
                        <option value="CREDIT_CARD_STATEMENT">CREDIT_CARD_STATEMENT</option>
                        <option value="BANK_API">BANK_API</option>
                        <option value="JSON_FEED">JSON_FEED</option>
                      </select>
                      <button
                        type="button"
                        aria-label={`Remove ${item.file.name}`}
                        onClick={() =>
                          setQueuedFiles((prev) => prev.filter((q) => q.id !== item.id))
                        }
                        className="text-stone-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {item.uploadProgress > 0 && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                      <div
                        className="h-full bg-[#0F5E4E] transition-all"
                        style={{ width: `${item.uploadProgress}%` }}
                      />
                    </div>
                  )}

                  {item.message && (
                    <p
                      className={`mt-2 text-[11px] ${
                        item.status === 'COMPLETED'
                          ? 'text-emerald-700'
                          : item.status === 'DUPLICATE_DOC' || item.status === 'NEEDS_PASSWORD'
                            ? 'text-amber-800'
                            : 'text-rose-700'
                      }`}
                    >
                      {item.message}
                    </p>
                  )}

                  {(item.status === 'NEEDS_PASSWORD' ||
                    (item.status === 'UPLOADING' && Boolean(item.passwordPrompt))) && (
                    <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-amber-900">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {item.passwordPrompt === 'INCORRECT'
                            ? 'Incorrect password — enter the correct PDF password:'
                            : 'Enter password to unlock this PDF statement:'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative flex-1 min-w-[160px]">
                          <input
                            type={item.showPassword ? 'text' : 'password'}
                            disabled={item.status === 'UPLOADING'}
                            aria-label={`PDF password for ${item.file.name}`}
                            value={item.pdfPassword ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setQueuedFiles((prev) =>
                                prev.map((q) => (q.id === item.id ? { ...q, pdfPassword: val } : q)),
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && (item.pdfPassword ?? '').trim()) {
                                e.preventDefault();
                                if (item.pendingAction === 'preview') {
                                  void previewSingleQueuedFile(item);
                                } else {
                                  void uploadSingleQueuedFile(item);
                                }
                              }
                            }}
                            placeholder="Enter PDF password..."
                            className="w-full rounded border border-amber-300 bg-white py-1.5 pl-2.5 pr-8 text-xs text-stone-900 outline-none focus:border-[#0F5E4E]"
                          />
                          <button
                            type="button"
                            aria-label={item.showPassword ? 'Hide PDF password' : 'Show PDF password'}
                            onClick={() =>
                              setQueuedFiles((prev) =>
                                prev.map((q) =>
                                  q.id === item.id ? { ...q, showPassword: !q.showPassword } : q,
                                ),
                              )
                            }
                            className="absolute right-2 top-1.5 text-stone-400 hover:text-stone-700"
                          >
                            {item.showPassword ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={item.status === 'UPLOADING' || !(item.pdfPassword ?? '').trim()}
                          onClick={() => {
                            if (item.pendingAction === 'preview') {
                              void previewSingleQueuedFile(item);
                            } else {
                              void uploadSingleQueuedFile(item);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          {item.status === 'UPLOADING' && <ProcessingLogo size="xs" tone="light" />}
                          {item.pendingAction === 'preview' ? 'Unlock & Preview' : 'Unlock & Upload'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              <p className="rounded-lg border border-teal-200/80 bg-teal-50/70 px-3 py-2 text-[11px] text-stone-700">
                Inspect extracted rows with <strong className="font-semibold text-[#0F5E4E]">Preview Before Upload</strong> to verify duplicates, categories, and cross-account links before mixing with your ledger.
              </p>

              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={() => void handlePreviewFirstQueued()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F5E4E] py-2 text-xs font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-50"
                >
                  {previewLoading ? <ProcessingLogo size="xs" tone="light" /> : <Eye className="h-3.5 w-3.5" />}
                  {previewLoading ? 'Simulating Mix Preview...' : 'Preview Before Upload'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(activeUploadingFile)}
                  onClick={() => void processQueuedFiles()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                >
                  {activeUploadingFile && <ProcessingLogo size="xs" />}
                  {activeUploadingFile
                    ? 'Processing Files...'
                    : `Submit Selected Files (${queuedFiles.length})`}
                </button>
              </div>
            </div>
          )}
        </Card>

        {/* Direct Backend Batch Submission (POST /api/transactions/batch) */}
        <Card
          title="Structured Batch Ingestion"
          subtitle="Submit parsed transaction records directly to POST /api/transactions/batch"
        >
          <form onSubmit={handleSubmitJsonBatch} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium text-stone-700">Source Type</label>
                <select
                  value={batchSourceType}
                  onChange={(e) => setBatchSourceType(e.target.value as SourceType)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900"
                >
                  <option value="BANK_CSV">BANK_CSV</option>
                  <option value="UPI_EXPORT">UPI_EXPORT</option>
                  <option value="CREDIT_CARD_STATEMENT">CREDIT_CARD_STATEMENT</option>
                  <option value="JSON_FEED">JSON_FEED</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-stone-700">Document Name</label>
                <input
                  type="text"
                  value={batchFileName}
                  onChange={(e) => setBatchFileName(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900"
                />
              </div>
            </div>

            <div>
              <label htmlFor="batch-json" className="mb-1 block font-medium text-stone-700">
                Transaction Batch JSON Array
              </label>
              <textarea
                id="batch-json"
                rows={7}
                value={batchJsonText}
                onChange={(e) => setBatchJsonText(e.target.value)}
                placeholder='[{"description":"UPI/DR/604412345678/SWIGGY","date":"2026-06-01","amount":"540.00","direction":"DEBIT","utr":"604412345678"}]'
                className="w-full rounded-lg border border-stone-300 bg-stone-50 p-3 font-mono text-[11px] text-stone-900 outline-none focus:border-[#0F5E4E] focus:bg-white"
              />
            </div>

            {batchSubmitting && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                <div
                  className="h-full bg-[#0F5E4E] transition-all"
                  style={{ width: `${batchProgress}%` }}
                />
              </div>
            )}

            {batchError && <ErrorState message={batchError} />}

            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={previewLoading || batchSubmitting || !batchJsonText.trim()}
                onClick={() => void handlePreviewJsonBatch()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white py-2 font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
              >
                {previewLoading ? <ProcessingLogo size="xs" /> : <Eye className="h-3.5 w-3.5" />}
                Preview Batch Mix
              </button>
              <button
                type="submit"
                disabled={batchSubmitting || !batchJsonText.trim()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-stone-300 bg-stone-900 py-2 font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
              >
                {batchSubmitting && <ProcessingLogo size="xs" tone="light" />}
                {batchSubmitting ? `Uploading (${batchProgress}%)...` : 'Run Batch Intelligence'}
              </button>
            </div>
          </form>
        </Card>
      </div>

      {/* Pre-Commit Extraction Preview & Ledger Mix Simulation */}
      {preCommitPreview && (() => {
        const selectedValidCount = preCommitPreview.preview.previewRows.filter(
          (r) => r.status === 'VALID' && preCommitPreview.selectedIndices.has(r.index),
        ).length;
        const mix = preCommitPreview.preview.mixSummary;
        const filteredRows = preCommitPreview.preview.previewRows.filter((row) => {
          if (previewFilter === 'NEW') return row.status === 'VALID' && row.mixImpact === 'NEW_ENTRY';
          if (previewFilter === 'MATCHES') {
            return (
              row.mixImpact === 'EXISTING_MATCH' ||
              row.mixImpact === 'DUPLICATE_RISK' ||
              row.mixImpact === 'NEEDS_REVIEW'
            );
          }
          if (previewFilter === 'LINKS') return Boolean(row.reconciliationMatch);
          if (previewFilter === 'REVIEW') {
            return (
              row.status === 'ERROR' ||
              row.classificationStatus === 'UNKNOWN' ||
              row.classificationStatus === 'NEEDS_REVIEW' ||
              row.classificationStatus === 'SUGGESTED'
            );
          }
          return true;
        });

        return (
          <Card
            title={`Pre-Upload Preview & Ledger Mix — ${preCommitPreview.preview.fileName}`}
            subtitle={`Format: ${preCommitPreview.preview.detectedFormat} · Adapter: ${preCommitPreview.preview.adapterId} · Dry-run simulation against your existing ledger (no changes saved yet)`}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreCommitPreview(null)}
                  className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50"
                >
                  Discard Preview
                </button>
                <button
                  type="button"
                  disabled={commitPreviewLoading || selectedValidCount === 0}
                  onClick={() => void handleCommitPreview()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F5E4E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B4A3D] disabled:opacity-50"
                >
                  {commitPreviewLoading && <ProcessingLogo size="xs" tone="light" />}
                  {commitPreviewLoading
                    ? 'Committing...'
                    : `Confirm & Mix ${selectedValidCount} Row(s) Into Ledger`}
                </button>
              </div>
            }
          >
            {preCommitPreview.preview.isDuplicateDocument && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  This exact document checksum was already uploaded previously; committing will safely preserve existing records without creating duplicates.
                </span>
              </div>
            )}

            {/* Mix Simulation Summary Strip */}
            {mix && (
              <div className="mb-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-emerald-800">New to Ledger</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-emerald-900 tabular-nums">
                    {mix.newCount}
                  </p>
                </div>
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-sky-800">Already in Ledger</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-sky-900 tabular-nums">
                    {mix.existingMatchCount}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-amber-800">Duplicate Risks</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-amber-900 tabular-nums">
                    {mix.duplicateRiskCount}
                  </p>
                </div>
                <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-teal-800">Auto-Categorized</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-teal-900 tabular-nums">
                    {mix.autoCategorizedCount}
                    <span className="ml-1.5 text-[11px] font-normal text-stone-600">
                      ({mix.suggestedCount} suggested)
                    </span>
                  </p>
                </div>
                <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-stone-700">Transfers & Links</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-stone-900 tabular-nums">
                    {mix.reconciliationLinkCount}
                  </p>
                </div>
              </div>
            )}

            {preCommitPreview.preview.skippedSummaryRows.length > 0 && (
              <div className="mb-3 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
                <p className="font-semibold text-stone-900">
                  Skipped Non-Transaction Summary Rows ({preCommitPreview.preview.skippedSummaryRows.length})
                </p>
                <ul className="mt-1 list-disc pl-4 text-stone-600">
                  {preCommitPreview.preview.skippedSummaryRows.slice(0, 6).map((s, idx) => (
                    <li key={idx}>
                      {s.sourceRowRef}: {s.description} ({s.reason})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Preview filter & selection helpers */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'ALL', label: `All (${preCommitPreview.preview.previewRows.length})` },
                    { id: 'NEW', label: `New (${mix?.newCount ?? preCommitPreview.preview.validCount})` },
                    {
                      id: 'MATCHES',
                      label: `Duplicates & Matches (${(mix?.existingMatchCount ?? 0) + (mix?.duplicateRiskCount ?? 0)})`,
                    },
                    { id: 'LINKS', label: `Transfers & Links (${mix?.reconciliationLinkCount ?? 0})` },
                    {
                      id: 'REVIEW',
                      label: `Needs Review (${(mix?.needsReviewCount ?? 0) + (mix?.suggestedCount ?? 0) + preCommitPreview.preview.errorCount})`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPreviewFilter(f.id)}
                    className={`rounded-md border px-2.5 py-1 font-medium transition ${
                      previewFilter === f.id
                        ? 'border-[#0F5E4E] bg-[#0F5E4E]/10 text-[#0F5E4E]'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {(mix?.existingMatchCount ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={excludeAlreadyMatchedInPreview}
                  className="rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-700 hover:bg-stone-50"
                >
                  Uncheck Already-Matched Rows
                </button>
              )}
            </div>

            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-stone-200 text-stone-500">
                  <tr>
                    <th className="pb-2 pr-2">Include</th>
                    <th className="pb-2 pr-3">Date</th>
                    <th className="pb-2 pr-3">Description</th>
                    <th className="pb-2 pr-3">How It Mixes With Ledger</th>
                    <th className="pb-2 pr-3">Entity & Event</th>
                    <th className="pb-2 pr-3">Predicted Category</th>
                    <th className="pb-2 pr-4 text-right">Amount</th>
                    <th className="pb-2 pl-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredRows.slice(0, 100).map((row) => {
                    const isChecked = row.status === 'VALID' && preCommitPreview.selectedIndices.has(row.index);
                    const mixBadge =
                      row.mixImpact === 'EXISTING_MATCH'
                        ? {
                            label: row.isRepeatedUpload ? 'Already Imported' : 'Cross-Source Match',
                            cls: 'border-sky-200 bg-sky-50 text-sky-800',
                          }
                        : row.mixImpact === 'DUPLICATE_RISK' || row.mixImpact === 'NEEDS_REVIEW'
                          ? {
                              label: 'Duplicate Risk',
                              cls: 'border-amber-200 bg-amber-50 text-amber-800',
                            }
                          : {
                              label: 'New Entry',
                              cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
                            };

                    return (
                      <tr key={row.index} className="hover:bg-stone-50 align-top">
                        <td className="py-2.5 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Include ${row.sourceRowRef}`}
                            disabled={row.status !== 'VALID'}
                            checked={isChecked}
                            onChange={() => togglePreviewRowSelection(row.index)}
                            className="mt-0.5 rounded border-stone-300 accent-[#0F5E4E] disabled:opacity-40"
                          />
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-stone-700">
                          {row.status === 'ERROR' ? (
                            <input
                              type="text"
                              aria-label={`Fix date for ${row.sourceRowRef}`}
                              value={row.rawDate ?? ''}
                              onChange={(e) => updatePreviewRowField(row.index, 'date', e.target.value)}
                              placeholder="YYYY-MM-DD"
                              className="w-28 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] text-stone-900"
                            />
                          ) : (
                            row.rawDate ?? '—'
                          )}
                        </td>
                        <td className="max-w-xs py-2.5 pr-3">
                          <p className="truncate font-medium text-stone-900">{row.description ?? '—'}</p>
                          <p className="font-mono text-[10px] text-stone-500">
                            {row.sourceRowRef}
                            {row.paymentReference ? ` · Ref: ${row.paymentReference}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3">
                          {row.status === 'VALID' ? (
                            <div className="space-y-1">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${mixBadge.cls}`}
                              >
                                {mixBadge.label}
                              </span>
                              {row.matchedExisting && (
                                <p className="max-w-[220px] truncate text-[10px] text-stone-500" title={row.matchedExisting.description}>
                                  Matches: {row.matchedExisting.description} ({row.matchedExisting.accountName})
                                </p>
                              )}
                              {row.reconciliationMatch && (
                                <p className="max-w-[220px] truncate text-[10px] font-medium text-[#0F5E4E]" title={row.reconciliationMatch.pairedDescription}>
                                  Links ({row.reconciliationMatch.relationshipType.replace(/_/g, ' ')}): {row.reconciliationMatch.pairedDescription}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-stone-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-stone-800">{row.predictedEntity ?? 'Unidentified'}</p>
                          <p className="text-[10px] text-stone-500">
                            {(row.predictedEventType ?? row.direction ?? '—').replace(/_/g, ' ')}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3">
                          {row.predictedCategory ? (
                            <div>
                              <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                                {row.predictedCategory}
                              </span>
                              {row.appliedRuleName && (
                                <p className="mt-0.5 max-w-[160px] truncate text-[10px] text-stone-500">
                                  {row.appliedRuleName}
                                </p>
                              )}
                            </div>
                          ) : row.suggestedCategory ? (
                            <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                              Suggested: {row.suggestedCategory}
                            </span>
                          ) : (
                            <span className="text-[11px] text-stone-400">
                              {row.predictedEventType &&
                              ['INTERNAL_TRANSFER', 'CREDIT_CARD_SETTLEMENT', 'REFUND', 'REVERSAL'].includes(
                                row.predictedEventType,
                              )
                                ? 'N/A (Non-expense)'
                                : 'Needs review'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-stone-900 whitespace-nowrap tabular-nums">
                          {row.status === 'ERROR' ? (
                            <input
                              type="text"
                              aria-label={`Fix amount for ${row.sourceRowRef}`}
                              value={row.amount ?? ''}
                              onChange={(e) => updatePreviewRowField(row.index, 'amount', e.target.value)}
                              placeholder="Amount"
                              className="w-20 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-right text-[11px] text-stone-900"
                            />
                          ) : row.amount ? (
                            `${row.direction === 'CREDIT' ? '+' : '-'}${formatCurrency(row.amount, row.currency ?? 'INR')}`
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 pl-2">
                          {row.status === 'VALID' ? (
                            <span className="text-emerald-700">
                              Ready{row.warnings.length > 0 ? ` (${row.warnings.length} note)` : ''}
                            </span>
                          ) : (
                            <span className="text-rose-700">{row.error}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredRows.length > 100 && (
                <p className="mt-2 text-[11px] text-stone-500">
                  Showing first 100 of {filteredRows.length} rows in current filter.
                </p>
              )}
            </div>
          </Card>
        );
      })()}

      {/* Latest Batch Extraction & Review Preview */}
      {latestBatchResult && (
        <Card
          title="Import Preview & Matching Summary"
          subtitle={`Job ${latestBatchResult.job.id} · Status: ${latestBatchResult.job.status}`}
          action={
            <Link
              to="/reconciliation"
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F5E4E] hover:bg-stone-50"
            >
              Review Duplicates & Conflicts →
            </Link>
          }
        >
          {latestBatchResult.isDuplicateDocument && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Repeated upload detected by SHA-256 document checksum (
                {latestBatchResult.sourceDocument.contentChecksum.slice(0, 12)}...). Existing
                records preserved idempotently.
              </span>
            </div>
          )}

          {latestBatchResult.errors.length > 0 && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              <p className="font-semibold">
                Processing Errors ({latestBatchResult.errors.length})
              </p>
              <ul className="mt-1 list-disc pl-4">
                {latestBatchResult.errors.map((er) => (
                  <li key={er.index}>
                    Row {er.sourceRowRef}: {er.error}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {latestBatchResult.results.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-600">
                <span>
                  Auto-categorized:{' '}
                  <strong className="text-emerald-700">
                    {latestBatchResult.results.filter((r) => Boolean(r.categorization?.category?.name)).length}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Suggested:{' '}
                  <strong className="text-amber-700">
                    {
                      latestBatchResult.results.filter(
                        (r) =>
                          !r.categorization?.category?.name &&
                          Boolean(r.categorization?.dynamicPrediction?.selectedCategory?.name),
                      ).length
                    }
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Unclassified / Review:{' '}
                  <strong className="text-stone-900">
                    {
                      latestBatchResult.results.filter(
                        (r) =>
                          !r.categorization?.category?.name &&
                          !r.categorization?.dynamicPrediction?.selectedCategory?.name &&
                          (r.categorization?.status === 'UNKNOWN' ||
                            r.categorization?.status === 'NEEDS_REVIEW' ||
                            r.identification.status === 'NEEDS_REVIEW' ||
                            r.identification.status === 'UNKNOWN'),
                      ).length
                    }
                  </strong>
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500">
                    <tr>
                      <th className="pb-2">Description</th>
                      <th className="pb-2">Identification</th>
                      <th className="pb-2">Event</th>
                      <th className="pb-2">Category</th>
                      <th className="pb-2">Review Status</th>
                      <th className="pb-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {latestBatchResult.results.map((r, idx) => {
                      const assignedCat = r.categorization?.category?.name;
                      const suggestedCat =
                        r.categorization?.dynamicPrediction?.selectedCategory?.name;
                      return (
                        <tr key={idx} className="hover:bg-stone-50">
                          <td className="py-2 pr-3 font-medium text-stone-900">
                            {r.identification.sourceTransaction.rawDescription}
                          </td>
                          <td className="py-2 pr-3 text-stone-600">
                            {r.identification.decision} (Tier {r.identification.matchTier})
                          </td>
                          <td className="py-2 pr-3 text-stone-600">
                            {r.understanding?.eventType ?? 'Held for Review'}
                          </td>
                          <td className="py-2 pr-3">
                            {assignedCat ? (
                              <span className="inline-flex rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                                {assignedCat}
                              </span>
                            ) : suggestedCat ? (
                              <span className="inline-flex rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                                Suggested: {suggestedCat}
                              </span>
                            ) : (
                              <span className="text-[11px] text-stone-400">—</span>
                            )}
                          </td>
                          <td className="py-2 pr-3">
                            <StatusBadge
                              status={r.categorization?.status ?? r.identification.status}
                            />
                          </td>
                          <td className="py-2 text-right font-mono font-medium text-stone-900">
                            {formatCurrency(
                              r.identification.sourceTransaction.amount,
                              r.identification.sourceTransaction.currency,
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Retained Original Source Documents */}
      {documents.length > 0 && (
        <Card
          title="Retained Original Statements"
          subtitle="Audit archive of uploaded statement files with SHA-256 verification"
        >
          <div className="space-y-2 text-xs">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50/70 p-3"
              >
                <div>
                  <p className="font-medium text-stone-900">
                    {doc.fileName ?? 'JSON Batch Upload'} ·{' '}
                    <span className="text-stone-500">{doc.sourceType}</span>
                  </p>
                  <p className="font-mono text-[11px] text-stone-500">
                    {doc.recordCount} rows · SHA-256: {doc.contentChecksum.slice(0, 14)}...
                  </p>
                </div>
                {doc.hasStoredFile && (
                  <button
                    type="button"
                    onClick={() => void transactionsService.downloadDocument(doc.id, doc.fileName)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-medium text-stone-700 hover:bg-stone-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Original
                  </button>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Import Job History & Retry */}
      <Card
        title="Import Job History"
        subtitle="Track processing jobs and retry failed batches (GET /api/jobs/:jobId)"
      >
        <form onSubmit={handleLookupJob} className="mb-4 flex flex-wrap gap-2 text-xs">
          <input
            type="text"
            value={lookupJobId}
            onChange={(e) => setLookupJobId(e.target.value)}
            placeholder="Lookup existing job ID..."
            className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 font-medium text-stone-700 hover:bg-stone-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Fetch Job
          </button>
        </form>

        {jobActionError && <ErrorState message={jobActionError} />}

        {jobs.length === 0 ? (
          <EmptyState
            title="No tracked import jobs yet"
            description="Batch imports submitted in this workspace appear here for status inspection and retry."
          />
        ) : (
          <div className="space-y-2">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50/70 p-3 text-xs"
              >
                <div>
                  <p className="font-mono font-medium text-stone-900">{job.id}</p>
                  <p className="text-stone-500">
                    Status: <span className="font-medium text-stone-800">{job.status}</span> · Processed:{' '}
                    {job.processedItems}/{job.totalItems} · Failed: {job.failedItems} · Retries:{' '}
                    {job.retryCount}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {job.status === 'COMPLETED' && (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                    </span>
                  )}
                  {(job.status === 'PARTIAL_FAILURE' || job.status === 'FAILED') && (
                    <button
                      type="button"
                      onClick={() => void handleRetryJob(job.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retry Job
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
