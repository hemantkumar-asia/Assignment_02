import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { ProtectedRoute } from './components/routing/ProtectedRoute';
import { LoadingState } from './components/ui/Primitives';
import { AuthProvider } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';

const DashboardPage = lazy(() =>
  import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const TransactionsPage = lazy(() =>
  import('./features/transactions/TransactionsPage').then((m) => ({ default: m.TransactionsPage })),
);
const ImportCenterPage = lazy(() =>
  import('./features/imports/ImportCenterPage').then((m) => ({ default: m.ImportCenterPage })),
);
const ReconciliationPage = lazy(() =>
  import('./features/reconciliation/ReconciliationPage').then((m) => ({
    default: m.ReconciliationPage,
  })),
);
const CategoriesRulesPage = lazy(() =>
  import('./features/categories-rules/CategoriesRulesPage').then((m) => ({
    default: m.CategoriesRulesPage,
  })),
);
const AccountsSettingsPage = lazy(() =>
  import('./features/accounts-settings/AccountsSettingsPage').then((m) => ({
    default: m.AccountsSettingsPage,
  })),
);
const OnboardingPage = lazy(() =>
  import('./features/onboarding/OnboardingPage').then((m) => ({
    default: m.OnboardingPage,
  })),
);

export const AppRoutes: React.FC = () => (
  <Suspense fallback={<LoadingState label="Loading view..." />}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/imports" element={<ImportCenterPage />} />
          <Route path="/reconciliation" element={<ReconciliationPage />} />
          <Route path="/categories-rules" element={<CategoriesRulesPage />} />
          <Route path="/accounts-settings" element={<AccountsSettingsPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  </Suspense>
);

export const App: React.FC = () => (
  <BrowserRouter>
    <AuthProvider>
      <ThemeProvider>
        <NotificationProvider>
          <AppRoutes />
        </NotificationProvider>
      </ThemeProvider>
    </AuthProvider>
  </BrowserRouter>
);

export default App;
