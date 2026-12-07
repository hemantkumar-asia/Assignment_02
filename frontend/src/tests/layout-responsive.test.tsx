import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { setStoredSession } from '../api/client';
import { authService } from '../api/services/auth';
import { AppShell } from '../components/layout/AppShell';
import { AuthProvider } from '../contexts/AuthContext';
import { NotificationProvider, useNotifications } from '../contexts/NotificationContext';

describe('Responsive Layout & Sidebar Navigation', () => {
  it('supports desktop sidebar collapse and mobile navigation drawer', async () => {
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

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthProvider>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/dashboard" element={<div>Dashboard Content</div>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    const collapseBtn = await screen.findByLabelText(/Collapse sidebar/i);
    await user.click(collapseBtn);
    expect(screen.getByLabelText(/Expand sidebar/i)).toBeInTheDocument();

    const mobileOpenBtn = screen.getByLabelText(/Open navigation menu/i);
    await user.click(mobileOpenBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(screen.getByLabelText(/Close mobile menu/i));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('displays live notifications and toast alerts via NotificationProvider & bell popover', async () => {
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

    const DemoTrigger = () => {
      const { notify, syncWorkspaceAlerts } = useNotifications();
      return (
        <button
          type="button"
          onClick={() => {
            syncWorkspaceAlerts({ needsReviewCount: 3 });
            notify({
              type: 'success',
              title: 'Statement processed',
              message: '12 rows imported cleanly.',
            });
          }}
        >
          Trigger Notification
        </button>
      );
    };

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthProvider>
          <NotificationProvider>
            <Routes>
              <Route element={<AppShell />}>
                <Route path="/dashboard" element={<DemoTrigger />} />
              </Route>
            </Routes>
          </NotificationProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Trigger Notification' }));
    expect(screen.getByText('Statement processed')).toBeInTheDocument();

    const bellButton = screen.getByRole('button', { name: 'Notifications' });
    await user.click(bellButton);
    expect(screen.getByText(/3 transaction\(s\) awaiting manual review/i)).toBeInTheDocument();
  });
});
