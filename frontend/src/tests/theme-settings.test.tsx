import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { setStoredSession } from '../api/client';
import { accountsService } from '../api/services/accounts';
import { authService } from '../api/services/auth';
import { preferencesService } from '../api/services/entitiesPreferences';
import { transactionsService } from '../api/services/transactions';
import { AuthProvider } from '../contexts/AuthContext';
import { NotificationProvider } from '../contexts/NotificationContext';
import { ThemeProvider } from '../contexts/ThemeContext';
import { AccountsSettingsPage } from '../features/accounts-settings/AccountsSettingsPage';

describe('Dark Mode & Custom Theme Color Picker', () => {
  it('switches light/dark mode, updates custom accent CSS variable, and persists uiTheme preference', async () => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    const fakeUser = {
      id: 'user-1',
      email: 'tester@example.com',
      displayName: 'Tester',
      isActive: true,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };
    setStoredSession('tok-1', JSON.stringify(fakeUser));
    vi.spyOn(authService, 'getMe').mockResolvedValue(fakeUser);

    vi.spyOn(accountsService, 'list').mockResolvedValue([]);
    vi.spyOn(transactionsService, 'search').mockResolvedValue([]);
    vi.spyOn(preferencesService, 'list').mockResolvedValue([]);
    const upsertSpy = vi.spyOn(preferencesService, 'upsert').mockResolvedValue({
      id: 'pref-ui',
      userId: 'user-1',
      preferenceKey: 'uiTheme',
      preferenceValue: { mode: 'dark', accentColor: '#7C3AED' },
      updatedAt: '2026-12-07T00:00:00Z',
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthProvider>
          <ThemeProvider>
            <NotificationProvider>
              <AccountsSettingsPage />
            </NotificationProvider>
          </ThemeProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Appearance & Custom Theme/i)).toBeInTheDocument();
    });

    // Switch to Dark mode
    await user.click(screen.getByRole('button', { name: /^Dark$/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    // Pick a custom color via color picker / hex input
    const colorInput = screen.getByLabelText(/Custom theme color picker/i);
    fireEvent.input(colorInput, { target: { value: '#7c3aed' } });
    fireEvent.change(colorInput, { target: { value: '#7c3aed' } });
    expect(document.documentElement.style.getPropertyValue('--ss-accent')).toBe('#7C3AED');

    // Save appearance
    await user.click(screen.getByRole('button', { name: /Save Appearance/i }));
    await waitFor(() => {
      expect(upsertSpy).toHaveBeenCalledWith('uiTheme', {
        mode: 'dark',
        accentColor: '#7C3AED',
      });
    });
  });
});
