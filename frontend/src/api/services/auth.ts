import { apiClient, unwrapData } from '../client';
import type { ApiSuccessResponse, AuthResponseData, SafeUserRecord } from '../../types/api';

export const authService = {
  async register(input: {
    email: string;
    displayName: string;
    password: string;
  }): Promise<AuthResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<AuthResponseData>>(
      '/api/auth/register',
      input,
    );
    return unwrapData(res.data);
  },

  async login(input: { email: string; password: string }): Promise<AuthResponseData> {
    const res = await apiClient.post<ApiSuccessResponse<AuthResponseData>>('/api/auth/login', input);
    return unwrapData(res.data);
  },

  async getMe(): Promise<SafeUserRecord> {
    const res = await apiClient.get<ApiSuccessResponse<SafeUserRecord>>('/api/users/me');
    return unwrapData(res.data);
  },
};
