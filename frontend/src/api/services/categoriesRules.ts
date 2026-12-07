import { apiClient, unwrapData } from '../client';
import type {
  ApiSuccessResponse,
  CategoryRecord,
  CategoryTreeNode,
  DecisionEvidenceRecord,
  EventType,
  RuleConditions,
  RuleRecord,
  RuleVersionRecord,
  StandardCanonicalTransaction,
} from '../../types/api';

export const categoriesService = {
  async getTree(): Promise<CategoryTreeNode[]> {
    const res = await apiClient.get<ApiSuccessResponse<CategoryTreeNode[]>>('/api/categories');
    return unwrapData(res.data);
  },

  async create(input: {
    name: string;
    slug?: string;
    parentId?: string | null;
    applicableEventTypes?: EventType[];
  }): Promise<CategoryRecord> {
    const res = await apiClient.post<ApiSuccessResponse<CategoryRecord>>('/api/categories', input);
    return unwrapData(res.data);
  },

  async update(
    id: string,
    input: { name?: string; isActive?: boolean },
  ): Promise<CategoryRecord> {
    const res = await apiClient.patch<ApiSuccessResponse<CategoryRecord>>(
      `/api/categories/${id}`,
      input,
    );
    return unwrapData(res.data);
  },
};

export const rulesService = {
  async list(): Promise<RuleRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<RuleRecord[]>>('/api/rules');
    return unwrapData(res.data);
  },

  async create(input: {
    name: string;
    scope: 'TRANSACTION_SPECIFIC' | 'USER_SPECIFIC' | 'USER_MERCHANT';
    priority?: number;
    conditions: RuleConditions;
    targetEntityId?: string | null;
    targetEventType?: EventType | null;
    targetCategoryId?: string | null;
    expiresAt?: string | null;
    changeNote?: string;
  }): Promise<RuleRecord> {
    const res = await apiClient.post<ApiSuccessResponse<RuleRecord>>('/api/rules', input);
    return unwrapData(res.data);
  },

  async update(
    id: string,
    input: {
      name?: string;
      priority?: number;
      conditions?: RuleConditions;
      targetEntityId?: string | null;
      targetEventType?: EventType | null;
      targetCategoryId?: string | null;
      expiresAt?: string | null;
      isActive?: boolean;
      changeNote?: string;
    },
  ): Promise<RuleRecord> {
    const res = await apiClient.patch<ApiSuccessResponse<RuleRecord>>(`/api/rules/${id}`, input);
    return unwrapData(res.data);
  },

  async disable(id: string, reason?: string): Promise<RuleRecord> {
    const res = await apiClient.post<ApiSuccessResponse<RuleRecord>>(`/api/rules/${id}/disable`, {
      reason,
    });
    return unwrapData(res.data);
  },

  async enable(id: string, reason?: string): Promise<RuleRecord> {
    const res = await apiClient.post<ApiSuccessResponse<RuleRecord>>(`/api/rules/${id}/enable`, {
      reason,
    });
    return unwrapData(res.data);
  },

  async listConflicts(): Promise<
    Array<{ transaction: StandardCanonicalTransaction; evidence: DecisionEvidenceRecord | null }>
  > {
    const res = await apiClient.get<
      ApiSuccessResponse<
        Array<{ transaction: StandardCanonicalTransaction; evidence: DecisionEvidenceRecord | null }>
      >
    >('/api/rules/conflicts');
    return unwrapData(res.data);
  },

  async getVersions(id: string): Promise<RuleVersionRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<RuleVersionRecord[]>>(
      `/api/rules/${id}/versions`,
    );
    return unwrapData(res.data);
  },

  async reclassifyHistorical(
    id: string,
    includeConfirmed = false,
  ): Promise<{ evaluated: number; updated: number; skippedConfirmed: number }> {
    const res = await apiClient.post<
      ApiSuccessResponse<{ evaluated: number; updated: number; skippedConfirmed: number }>
    >(`/api/rules/${id}/reclassify`, { includeConfirmed });
    return unwrapData(res.data);
  },
};
