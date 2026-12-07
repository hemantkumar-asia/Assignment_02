import { apiClient, unwrapData } from '../client';
import type {
  AccountRecord,
  AccountRelationshipRecord,
  AccountRelationshipType,
  AccountType,
  ApiSuccessResponse,
} from '../../types/api';

export const accountsService = {
  async list(): Promise<AccountRecord[]> {
    const res = await apiClient.get<ApiSuccessResponse<AccountRecord[]>>('/api/accounts');
    return unwrapData(res.data);
  },

  async getById(id: string): Promise<AccountRecord> {
    const res = await apiClient.get<ApiSuccessResponse<AccountRecord>>(`/api/accounts/${id}`);
    return unwrapData(res.data);
  },

  async create(input: {
    name: string;
    accountType: AccountType;
    providerCode: string;
    externalAccountRef: string;
    maskedNumber?: string | null;
    currency?: string;
    isOwnedByUser?: boolean;
  }): Promise<AccountRecord> {
    const res = await apiClient.post<ApiSuccessResponse<AccountRecord>>('/api/accounts', input);
    return unwrapData(res.data);
  },

  async linkAccounts(input: {
    sourceAccountId: string;
    targetAccountId: string;
    relationshipType: AccountRelationshipType;
  }): Promise<AccountRelationshipRecord> {
    const res = await apiClient.post<ApiSuccessResponse<AccountRelationshipRecord>>(
      '/api/accounts/relationships',
      input,
    );
    return unwrapData(res.data);
  },
};
