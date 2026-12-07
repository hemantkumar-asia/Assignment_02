import { apiClient, unwrapData } from '../client';
import type {
  AliasMatchType,
  ApiSuccessResponse,
  EntityAliasRecord,
  EntityRecord,
  EntityType,
  OnboardingCompleteInput,
  OnboardingState,
  StandardCanonicalTransaction,
  UserPreferenceRecord,
} from '../../types/api';

export const entitiesService = {
  async list(query?: string, entityType?: EntityType): Promise<EntityRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<EntityRecord[]>>('/api/entities', {
      params: {
        ...(query ? { q: query } : {}),
        ...(entityType ? { entityType } : {}),
      },
    });
    return unwrapData(res.data);
  },

  async create(input: { entityType: EntityType; canonicalName: string }): Promise<EntityRecord> {
    const res = await apiClient.post<ApiSuccessResponse<EntityRecord>>('/api/entities', input);
    return unwrapData(res.data);
  },

  async listAliases(entityId: string): Promise<EntityAliasRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<EntityAliasRecord[]>>(
      `/api/entities/${entityId}/aliases`,
    );
    return unwrapData(res.data);
  },

  async addAlias(
    entityId: string,
    input: { aliasRaw: string; matchType: AliasMatchType },
  ): Promise<EntityAliasRecord> {
    const res = await apiClient.post<ApiSuccessResponse<EntityAliasRecord>>(
      `/api/entities/${entityId}/aliases`,
      input,
    );
    return unwrapData(res.data);
  },

  async confirmTransactionEntity(
    txnId: string,
    entityId: string,
    createAlias = true,
  ): Promise<StandardCanonicalTransaction> {
    const res = await apiClient.post<ApiSuccessResponse<StandardCanonicalTransaction>>(
      `/api/transactions/${txnId}/entity/confirm`,
      { entityId, createAlias },
    );
    return unwrapData(res.data);
  },

  async rejectTransactionEntity(
    txnId: string,
    replacementEntityId: string | null = null,
  ): Promise<StandardCanonicalTransaction> {
    const res = await apiClient.post<ApiSuccessResponse<StandardCanonicalTransaction>>(
      `/api/transactions/${txnId}/entity/reject`,
      { replacementEntityId },
    );
    return unwrapData(res.data);
  },
};

export const preferencesService = {
  async list(): Promise<UserPreferenceRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<UserPreferenceRecord[]>>('/api/preferences');
    return unwrapData(res.data);
  },

  async upsert(key: string, value: Record<string, unknown>): Promise<UserPreferenceRecord> {
    const res = await apiClient.put<ApiSuccessResponse<UserPreferenceRecord>>(
      `/api/preferences/${encodeURIComponent(key)}`,
      { value },
    );
    return unwrapData(res.data);
  },
};

export const onboardingService = {
  async getStatus(): Promise<OnboardingState> {
    const res = await apiClient.get<ApiSuccessResponse<OnboardingState>>('/api/onboarding');
    return unwrapData(res.data);
  },

  async complete(input: OnboardingCompleteInput): Promise<OnboardingState> {
    const res = await apiClient.post<ApiSuccessResponse<OnboardingState>>('/api/onboarding', input);
    return unwrapData(res.data);
  },
};
