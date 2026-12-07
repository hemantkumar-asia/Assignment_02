import axios, { AxiosError, type AxiosInstance } from 'axios';
import type { ApiErrorResponse, ApiSuccessResponse } from '../types/api';

const TOKEN_STORAGE_KEY = 'smartspend_auth_token';
const USER_STORAGE_KEY = 'smartspend_auth_user';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredSession(token: string, userJson: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  localStorage.setItem(USER_STORAGE_KEY, userJson);
}

export function clearStoredSession(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
}

export function getStoredUserJson(): string | null {
  try {
    return localStorage.getItem(USER_STORAGE_KEY);
  } catch {
    return null;
  }
}

const rawApiBase = import.meta.env.VITE_API_BASE_URL;
export const API_BASE_URL =
  rawApiBase === undefined ? 'http://localhost:3000' : rawApiBase.trim();

export function createApiClient(): AxiosInstance {
  const instance = axios.create({
    baseURL: API_BASE_URL,
    timeout: 15000,
    headers: {
      'Content-Type': 'application/json',
    },
  });

  instance.interceptors.request.use((config) => {
    const token = getStoredToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }
    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    (error: AxiosError<ApiErrorResponse>) => {
      const status = error.response?.status ?? 0;
      const errPayload = error.response?.data?.error;

      if (status === 401 && unauthorizedHandler) {
        const reqUrl = error.config?.url ?? '';
        if (!reqUrl.includes('/api/auth/login') && !reqUrl.includes('/api/auth/register')) {
          unauthorizedHandler();
        }
      }

      if (errPayload) {
        return Promise.reject(
          new ApiClientError(errPayload.message, status, errPayload.code, errPayload.details),
        );
      }

      return Promise.reject(
        new ApiClientError(
          error.message || 'Network error while contacting SmartSpend API',
          status,
          status === 0 ? 'NETWORK_ERROR' : 'HTTP_ERROR',
        ),
      );
    },
  );

  return instance;
}

export const apiClient = createApiClient();

export function unwrapData<T>(payload: ApiSuccessResponse<T>): T {
  return payload.data;
}
