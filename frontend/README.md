# SmartSpend Frontend

React 19 + TypeScript + Vite 6 + Tailwind CSS v4 frontend for the **SmartSpend Payment & Credit Card Statement Analyzer**.

## Features & Responsibilities

- **Authentication & Onboarding:** JWT-based sign-in and registration (`LoginPage`, `RegisterPage`) paired with a 4-step **Workspace Onboarding** wizard (`OnboardingPage`, `FinancialContextFields`) to configure reporting currency, profile segment, matching windows, first account, and optional financial context.
- **Dashboard & Spend Analytics:** Multi-currency Net Spend KPIs, interactive Recharts monthly cashflow and category breakdown visualizations (with parent/child expansion), and account activity summaries.
- **Transactions Ledger:** Server-side paginated, sorted, and filtered ledger view with detail inspection, rule/category provenance, single-item & bulk classification corrections, lifecycle updates, and CSV/XLSX exports.
- **Import Center:** Drag-and-drop multi-file uploader (`.pdf` including password-protected PDFs, `.csv`, `.xls`, `.xlsx`, `.json`) with pre-commit preview, duplicate document detection, batch JSON submission, job monitoring, retries, and source document downloads.
- **Reconciliation & Review Queue:** Side-by-side resolution for Potential Duplicates (`Confirm Match` / `Keep Separate`), Manual Review queue, Matched Relationships (`REVERSAL`, `REFUND`, `INTERNAL_TRANSFER`, `BANK_TO_UPI`, `CREDIT_CARD_SETTLEMENT`, `PARTIAL_SETTLEMENT`), and manual counterpart linking.
- **Categories, Rules & Intelligence:** Hierarchical category management, prioritized rules with immutable version history, rule conflict inspection, historical reclassification, and collective intelligence opt-in controls.
- **Accounts, Settings & Appearance:** Multi-account setup, account linking, reconciliation window preferences, **Light / Dark / System mode**, and per-user **Custom Theme Color** customization persisted per user profile.

## Folder Structure (`src/`)

```text
src/
  api/
    client.ts                  # Centralized Axios instance, Bearer JWT interceptor, 401 handler
    services/                  # Typed API modules (auth, accounts, transactions, reconciliation, categoriesRules, entitiesPreferences)
  components/
    categories/                # QuickCategoryForm
    layout/AppShell.tsx        # Sidebar, top bar, notifications, Light/Dark quick toggle, mobile drawer
    onboarding/                # Profile-specific FinancialContextFields
    routing/ProtectedRoute.tsx # JWT-guarded route wrapper
    ui/                        # BrandLogo, ProcessingBanner, Cards, Badges, Loading/Empty/Error states
  contexts/
    AuthContext.tsx            # Session persistence, login, register, logout, /users/me validation
    NotificationContext.tsx    # Workspace alerts & toast notifications
    ThemeContext.tsx           # Per-user Light/Dark/System mode + custom hex accent palette
  features/
    auth/                      # Login & Register pages (React Hook Form + Zod)
    onboarding/                # 4-step Workspace Onboarding wizard
    dashboard/                 # KPIs, Recharts charts, account summaries
    transactions/              # Ledger filters, sorting, pagination, bulk updates, exports
    imports/                   # Multi-format upload queue, pre-commit preview, job retries
    reconciliation/            # Potential duplicates, manual review, relationships & manual linking
    categories-rules/          # Category tree, versioned rules, conflicts & reclassify
    accounts-settings/         # Accounts, account links, preferences, dark mode & custom theme picker
  types/api.ts                 # Shared TypeScript API contracts
  utils/                       # Decimal.js money math & category tree helpers
  tests/                       # Automated Vitest + React Testing Library test suite
```

## Setup & Running Locally

1. Copy `.env.example` to `.env` (defaults to `VITE_API_BASE_URL=http://localhost:3000`):

```bash
cp .env.example .env
```

2. Install dependencies and start the development server:

```bash
npm install
npm run dev
```

3. Other commands:

```bash
npm run typecheck   # TypeScript type check (tsc --noEmit)
npm test            # Vitest + React Testing Library test suite
npm run build       # TypeScript check + Vite production bundle (dist/)
npm run preview     # Preview production bundle locally
```
