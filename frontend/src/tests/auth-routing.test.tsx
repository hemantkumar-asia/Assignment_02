import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { apiClient, clearStoredSession, getStoredToken, setStoredSession } from '../api/client';
import { authService } from '../api/services/auth';
import { AuthProvider } from '../contexts/AuthContext';

describe('Authentication, Protected Routes & Bearer JWT Handling', () => {
  it('redirects unauthenticated users from protected /dashboard to /login', async () => {
    clearStoredSession();
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: /Sign in to SmartSpend/i })).toBeInTheDocument();
  });

  it('registers a user via POST /api/auth/register, stores Bearer token, and never sets x-user-id', async () => {
    const regSpy = vi.spyOn(authService, 'register').mockResolvedValue({
      user: {
        id: 'u-1',
        email: 'hemant@smartspend.test',
        displayName: 'Hemant',
        isActive: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      },
      token: 'jwt.header.sig',
    });

    vi.spyOn(authService, 'getMe').mockResolvedValue({
      id: 'u-1',
      email: 'hemant@smartspend.test',
      displayName: 'Hemant',
      isActive: true,
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/register']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Full name/i), 'Hemant');
    await user.type(screen.getByLabelText(/Email address/i), 'hemant@smartspend.test');
    await user.type(screen.getByLabelText(/Password/i), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: /Create account/i }));

    await waitFor(() => {
      expect(regSpy).toHaveBeenCalledWith({
        email: 'hemant@smartspend.test',
        displayName: 'Hemant',
        password: 'StrongPass123',
      });
    });

    expect(getStoredToken()).toBe('jwt.header.sig');
    expect(apiClient.defaults.headers.common['x-user-id']).toBeUndefined();
  });

  it('clears expired/invalid token when getMe fails with 401 and redirects to /login', async () => {
    setStoredSession(
      'expired.jwt.token',
      JSON.stringify({
        id: 'u-1',
        email: 'hemant@smartspend.test',
        displayName: 'Hemant',
        isActive: true,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      }),
    );

    vi.spyOn(authService, 'getMe').mockRejectedValue(new Error('Token expired'));

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: /Sign in to SmartSpend/i })).toBeInTheDocument();
    expect(getStoredToken()).toBeNull();
  });
});
