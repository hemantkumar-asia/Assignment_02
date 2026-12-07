import { apiClient, unwrapData } from '../client';
import type {
  ApiSuccessResponse,
  PendingDuplicateItem,
  TransactionRelationshipRecord,
  TransactionRelationshipType,
} from '../../types/api';

export const reconciliationService = {
  async listPendingDuplicates(): Promise<PendingDuplicateItem[]> {
    const res = await apiClient.get<ApiSuccessResponse<PendingDuplicateItem[]>>('/api/duplicates');
    return unwrapData(res.data);
  },

  async confirmDuplicate(linkId: string, notes?: string): Promise<unknown> {
    const res = await apiClient.post<ApiSuccessResponse<unknown>>(
      `/api/duplicates/${linkId}/confirm`,
      { notes },
    );
    return unwrapData(res.data);
  },

  async rejectDuplicate(linkId: string, notes?: string): Promise<unknown> {
    const res = await apiClient.post<ApiSuccessResponse<unknown>>(
      `/api/duplicates/${linkId}/reject`,
      { notes },
    );
    return unwrapData(res.data);
  },

  async listAllRelationships(status?: string): Promise<TransactionRelationshipRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<TransactionRelationshipRecord[]>>(
      '/api/relationships',
      { params: status ? { status } : undefined },
    );
    return unwrapData(res.data);
  },

  async getRelationshipsForTransaction(id: string): Promise<TransactionRelationshipRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<TransactionRelationshipRecord[]>>(
      `/api/transactions/${id}/relationships`,
    );
    return unwrapData(res.data);
  },

  async runControlledReconciliation(): Promise<{
    createdRelationships: TransactionRelationshipRecord[];
    evaluatedCount: number;
  }> {
    const res = await apiClient.post<
      ApiSuccessResponse<{
        createdRelationships: TransactionRelationshipRecord[];
        evaluatedCount: number;
      }>
    >('/api/reconciliation/run', {});
    return unwrapData(res.data);
  },

  async confirmRelationship(id: string, notes?: string): Promise<TransactionRelationshipRecord> {
    const res = await apiClient.post<ApiSuccessResponse<TransactionRelationshipRecord>>(
      `/api/relationships/${id}/confirm`,
      { notes },
    );
    return unwrapData(res.data);
  },

  async rejectRelationship(id: string, notes?: string): Promise<TransactionRelationshipRecord> {
    const res = await apiClient.post<ApiSuccessResponse<TransactionRelationshipRecord>>(
      `/api/relationships/${id}/reject`,
      { notes },
    );
    return unwrapData(res.data);
  },

  async createSplitLink(input: {
    sourceCanonicalId: string;
    targetCanonicalId: string;
    relationshipType: TransactionRelationshipType;
    allocatedAmount: string;
  }): Promise<TransactionRelationshipRecord> {
    const res = await apiClient.post<ApiSuccessResponse<TransactionRelationshipRecord>>(
      '/api/relationships/split',
      input,
    );
    return unwrapData(res.data);
  },
};
