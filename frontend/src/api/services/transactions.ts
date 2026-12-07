import type { AxiosProgressEvent } from 'axios';
import { apiClient, unwrapData } from '../client';
import type {
  ApiSuccessResponse,
  BatchProcessResponse,
  BulkCorrectResponse,
  ClassificationRecord,
  DecisionEvidenceRecord,
  DecisionStage,
  EventType,
  ProcessedTransactionOutput,
  ProcessingJobRecord,
  RawTransactionSubmitInput,
  SourceDocumentSummary,
  SourceType,
  StandardCanonicalTransaction,
  StatementPreviewResponse,
  TransactionDetailsResponse,
  TransactionDirection,
  TransactionLifecycleStatus,
} from '../../types/api';

export interface TransactionSearchParams {
  accountId?: string;
  direction?: TransactionDirection;
  eventType?: EventType;
  categoryId?: string;
  entityId?: string;
  paymentMethod?: string;
  status?: string;
  lifecycleStatus?: string;
  currency?: string;
  q?: string;
  fromDate?: string;
  toDate?: string;
  sortBy?: 'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC';
  page?: number;
  limit?: number;
}

export interface TransactionPaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  creditTotal?: string;
  debitTotal?: string;
  needsReviewCount?: number;
}

const searchMetaMap = new WeakMap<StandardCanonicalTransaction[], TransactionPaginationMeta>();

export const transactionsService = {
  async search(params: TransactionSearchParams = {}): Promise<StandardCanonicalTransaction[]> {
    const cleaned = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
    );
    const res = await apiClient.get<
      ApiSuccessResponse<StandardCanonicalTransaction[]> & { meta?: TransactionPaginationMeta }
    >('/api/transactions', { params: cleaned });
    const data = unwrapData(res.data);
    if (res.data.meta) {
      searchMetaMap.set(data, res.data.meta);
    }
    return data;
  },

  getLastPaginationMeta(items: StandardCanonicalTransaction[]): TransactionPaginationMeta | undefined {
    return searchMetaMap.get(items);
  },

  async getById(id: string): Promise<StandardCanonicalTransaction> {
    const res = await apiClient.get<ApiSuccessResponse<StandardCanonicalTransaction>>(
      `/api/transactions/${id}`,
    );
    return unwrapData(res.data);
  },

  async getDetails(id: string): Promise<TransactionDetailsResponse> {
    const res = await apiClient.get<ApiSuccessResponse<TransactionDetailsResponse>>(
      `/api/transactions/${id}/details`,
    );
    return unwrapData(res.data);
  },

  async submit(input: RawTransactionSubmitInput): Promise<ProcessedTransactionOutput> {
    const res = await apiClient.post<ApiSuccessResponse<ProcessedTransactionOutput>>(
      '/api/transactions',
      input,
    );
    return unwrapData(res.data);
  },

  async submitBatch(
    input: {
      sourceType: SourceType;
      fileName?: string | null;
      idempotencyKey?: string;
      items: RawTransactionSubmitInput[];
    },
    onUploadProgress?: (event: AxiosProgressEvent) => void,
  ): Promise<BatchProcessResponse> {
    const res = await apiClient.post<ApiSuccessResponse<BatchProcessResponse>>(
      '/api/transactions/batch',
      input,
      { onUploadProgress },
    );
    return unwrapData(res.data);
  },

  async previewBatch(input: {
    sourceType: SourceType;
    fileName?: string | null;
    items: RawTransactionSubmitInput[];
  }): Promise<StatementPreviewResponse> {
    const res = await apiClient.post<ApiSuccessResponse<StatementPreviewResponse>>(
      '/api/transactions/batch/preview',
      input,
    );
    return unwrapData(res.data);
  },

  async uploadStatement(
    input: { file: File; accountId: string; sourceType?: SourceType; pdfPassword?: string },
    onUploadProgress?: (event: AxiosProgressEvent) => void,
  ): Promise<BatchProcessResponse> {
    const formData = new FormData();
    formData.append('file', input.file);
    formData.append('accountId', input.accountId);
    if (input.sourceType) {
      formData.append('sourceType', input.sourceType);
    }
    if (input.pdfPassword) {
      formData.append('pdfPassword', input.pdfPassword);
    }

    const res = await apiClient.post<ApiSuccessResponse<BatchProcessResponse>>(
      '/api/statements/upload',
      formData,
      {
        onUploadProgress,
      },
    );
    return unwrapData(res.data);
  },

  async listJobs(): Promise<ProcessingJobRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<ProcessingJobRecord[]>>('/api/jobs');
    return unwrapData(res.data);
  },

  async getJob(jobId: string): Promise<ProcessingJobRecord> {
    const res = await apiClient.get<ApiSuccessResponse<ProcessingJobRecord>>(`/api/jobs/${jobId}`);
    return unwrapData(res.data);
  },

  async retryJob(jobId: string): Promise<BatchProcessResponse> {
    const res = await apiClient.post<ApiSuccessResponse<BatchProcessResponse>>(
      `/api/jobs/${jobId}/retry`,
      {},
    );
    return unwrapData(res.data);
  },

  async updateLifecycle(
    id: string,
    input: {
      newStatus: TransactionLifecycleStatus;
      reason: string;
      referenceTransactionId?: string | null;
    },
  ): Promise<StandardCanonicalTransaction> {
    const res = await apiClient.post<ApiSuccessResponse<StandardCanonicalTransaction>>(
      `/api/transactions/${id}/lifecycle`,
      input,
    );
    return unwrapData(res.data);
  },

  async getEvidence(id: string, stage?: DecisionStage): Promise<DecisionEvidenceRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<DecisionEvidenceRecord[]>>(
      `/api/transactions/${id}/evidence`,
      { params: stage ? { stage } : undefined },
    );
    return unwrapData(res.data);
  },

  async getClassifications(id: string): Promise<ClassificationRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<ClassificationRecord[]>>(
      `/api/transactions/${id}/classifications`,
    );
    return unwrapData(res.data);
  },

  async correctClassification(
    id: string,
    input: {
      mode: 'SINGLE_TRANSACTION' | 'CREATE_REUSABLE_RULE';
      categoryId?: string | null;
      eventType?: EventType;
      entityId?: string | null;
      ruleScope?: 'USER_MERCHANT' | 'USER_SPECIFIC';
      ruleName?: string;
      ruleConditions?: Record<string, unknown>;
      notes?: string;
    },
  ): Promise<{ classification: ClassificationRecord; createdRule: unknown }> {
    const res = await apiClient.post<
      ApiSuccessResponse<{ classification: ClassificationRecord; createdRule: unknown }>
    >(`/api/transactions/${id}/correct`, input);
    return unwrapData(res.data);
  },

  async previewStatement(input: {
    file: File;
    accountId: string;
    sourceType?: SourceType;
    pdfPassword?: string;
  }): Promise<StatementPreviewResponse> {
    const formData = new FormData();
    formData.append('file', input.file);
    formData.append('accountId', input.accountId);
    if (input.sourceType) {
      formData.append('sourceType', input.sourceType);
    }
    if (input.pdfPassword) {
      formData.append('pdfPassword', input.pdfPassword);
    }

    const res = await apiClient.post<ApiSuccessResponse<StatementPreviewResponse>>(
      '/api/statements/preview',
      formData,
    );
    return unwrapData(res.data);
  },

  async listDocuments(): Promise<SourceDocumentSummary[]> {
    const res = await apiClient.get<ApiSuccessResponse<SourceDocumentSummary[]>>('/api/documents');
    return unwrapData(res.data);
  },

  async downloadDocument(docId: string, fileName?: string | null): Promise<void> {
    const res = await apiClient.get(`/api/documents/${docId}/download`, {
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(res.data as Blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName || `statement-${docId}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },

  async bulkCorrect(input: {
    transactionIds: string[];
    categoryId?: string | null;
    entityId?: string | null;
    eventType?: EventType;
    notes?: string;
    overrideConfirmed?: boolean;
  }): Promise<BulkCorrectResponse> {
    const res = await apiClient.post<ApiSuccessResponse<BulkCorrectResponse>>(
      '/api/transactions/bulk-correct',
      input,
    );
    return unwrapData(res.data);
  },

  async updateDetails(
    id: string,
    input: {
      normalizedDescription?: string;
      counterpartyRaw?: string | null;
      notes?: string | null;
    },
  ): Promise<StandardCanonicalTransaction> {
    const res = await apiClient.patch<ApiSuccessResponse<StandardCanonicalTransaction>>(
      `/api/transactions/${id}`,
      input,
    );
    return unwrapData(res.data);
  },

  async exportTransactions(
    format: 'csv' | 'xlsx',
    params: TransactionSearchParams = {},
  ): Promise<void> {
    const cleaned = Object.fromEntries(
      Object.entries({ ...params, format }).filter(([, v]) => v !== undefined && v !== ''),
    );
    const res = await apiClient.get('/api/transactions/export', {
      params: cleaned,
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(res.data as Blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = format === 'xlsx' ? 'smartspend-transactions.xlsx' : 'smartspend-transactions.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },

  async getNetSpendSummary(): Promise<Record<string, string>> {
    const res = await apiClient.get<ApiSuccessResponse<Record<string, string>>>(
      '/api/summary/net-spend',
    );
    return unwrapData(res.data);
  },
};
