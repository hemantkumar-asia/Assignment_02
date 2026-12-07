import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, setStoredSession } from '../api/client';
import { authService } from '../api/services/auth';
import { transactionsService } from '../api/services/transactions';
import { accountsService } from '../api/services/accounts';
import { categoriesService } from '../api/services/categoriesRules';
import { AuthProvider } from '../contexts/AuthContext';
import { DashboardPage } from '../features/dashboard/DashboardPage';

describe('API Error Handling & Recovery', () => {
  it('renders ErrorState with backend error message and retries successfully', async () => {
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

    const searchSpy = vi
      .spyOn(transactionsService, 'search')
      .mockRejectedValueOnce(new ApiClientError('Database temporarily unavailable', 503, 'DATABASE_ERROR'))
      .mockResolvedValueOnce([]);
    vi.spyOn(accountsService, 'list').mockResolvedValue([]);
    vi.spyOn(categoriesService, 'getTree').mockResolvedValue([]);
    vi.spyOn(transactionsService, 'getNetSpendSummary').mockResolvedValue({ INR: '0.0000' });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthProvider>
          <DashboardPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Database temporarily unavailable');

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText(/Financial Overview/i)).toBeInTheDocument();
    expect(searchSpy).toHaveBeenCalledTimes(2);
  });
});
