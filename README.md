# SmartSpend — Payment & Statement Intelligence Workspace (MERN Stack)

SmartSpend is a full-stack personal finance and payment/statement intelligence engine built on the **MERN Stack** (**M**ongoDB, **E**xpress 5, **R**eact 19, **N**ode.js) with a clean **MVC backend** powered by direct Mongoose queries.

It ingests multi-account financial statements (CSV, Excel `.xls`/`.xlsx`, PDF — including password-protected PDFs — and JSON), performs deterministic 7-tier deduplication, recognizes merchants/counterparties, classifies events and categories with explainable decision evidence, reconciles reversals/refunds/internal transfers/credit-card settlements, and visualizes net spend analytics.

---

## Key Features

- **Multi-Format Statement Ingestion & Idempotency**: Preview and import bank, UPI, and credit card statements (`CSV`, `XLSX`, `XLS`, `PDF`, `JSON`) with checksum deduplication, raw file archival, and retryable background processing jobs.
- **7-Tier Deduplication Engine**: Detects exact strict fingerprints, strong payment references (UTR/RRN/Bank Ref), same-account fuzzy duplicates, cross-source enrichments, and transaction lifecycle transitions (`PENDING → POSTED → REVERSED / CANCELLED`), while preserving original reversals (`REV-...`) separately for reconciliation.
- **Explainable Categorization & Dynamic Intelligence**: Combines priority-tiered deterministic rules (`TRANSACTION_SPECIFIC`, `USER_SPECIFIC`, `USER_MERCHANT`, `SYSTEM_MERCHANT`, `SYSTEM_GENERAL`) with conflict detection, rule versioning, product/merchant catalogue signals, learned user patterns, and opt-in pseudonymous collective intelligence.
- **Reconciliation & Review Queue**: Matches `CREDIT` & `DEBIT` reversals, chronological/partial refunds, 1-to-1 internal transfers (`BANK_TO_UPI` / `INTERNAL_TRANSFER`), and FIFO credit card settlements (`CREDIT_CARD_SETTLEMENT` / `PARTIAL_SETTLEMENT`), plus manual counterpart linking and bulk classification corrections.
- **Interactive Dashboard & Customization**: Multi-currency Net Spend KPIs, interactive spend breakdown charts (parent + child category expansion), CSV/XLSX ledger export, **Light / Dark / System mode**, and per-user **Custom Theme Color** customization in Accounts & Settings.

---

## Folder Structure

```text
assignment/
├── backend/                 # Express 5 + Mongoose MVC API Server (Node.js)
│   ├── config/              # Environment loader & MongoDB connection (Mongoose)
│   ├── controllers/         # Request/response MVC controllers
│   ├── middleware/          # JWT auth, Zod validation, Multer upload, error handler
│   ├── models/              # 30 Mongoose schemas & indexes
│   ├── routes/              # REST API routers (/api/*)
│   ├── scripts/             # Idempotent system taxonomy/catalogue/rules seeder
│   ├── services/            # Domain engines (identification, categorization, reconciliation, etc.)
│   ├── tests/               # Vitest + Supertest API integration suite
│   ├── utils/               # Decimal.js money math, auth, lifecycle FSM, Zod schemas
│   ├── Dockerfile           # Backend container image (node:22-slim)
│   └── .env.example         # Local environment template
├── frontend/                # React 19 + TypeScript + Vite 6 + Tailwind v4 SPA
│   ├── src/
│   │   ├── api/             # Axios client & typed API service modules
│   │   ├── components/      # AppShell layout, Theme/Auth/Notification UI, Primitives
│   │   ├── contexts/        # AuthContext, NotificationContext, ThemeContext
│   │   ├── features/        # Dashboard, Transactions, Imports, Reconciliation, Rules, Settings, Onboarding
│   │   ├── tests/           # Vitest + React Testing Library suite
│   │   └── types/           # Shared TypeScript API contracts
│   ├── nginx.conf           # Nginx SPA fallback + internal reverse proxy (/api -> backend:3000)
│   ├── Dockerfile           # Multi-stage frontend build + Nginx runner
│   └── .env.example         # Local environment template
├── mongodb/
│   └── Dockerfile           # MongoDB 7 container image
└── docker-compose.yml       # Orchestrates mongodb, backend, and frontend internally (no volumes)
```

---

## Option 1: Running with Docker (Recommended)

Docker builds fresh images for `mongodb`, `backend`, and `frontend`, connects them automatically on an internal bridge network (`smartspend-net`), seeds initial system data automatically on boot, and requires **no external volume setup**.

### Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine + Docker Compose v2)

### Start the Stack
```bash
cd assignment
docker compose up -d --build
```

### How It Connects Internally
1. **`mongodb`** runs MongoDB 7 internally on `mongodb:27017` inside `smartspend-net` (not exposed on host port `27017` to avoid conflicts with any local MongoDB instance).
2. **`backend`** waits for `mongodb` to become healthy, connects to `mongodb://mongodb:27017/smartspend`, runs `seedSystemData()`, and listens on port `3000`.
3. **`frontend`** waits for `backend` to become healthy, builds with same-origin API routing (`VITE_API_BASE_URL=""`), and Nginx proxies `/api/` and `/health` internally to `http://backend:3000`.

### Access URLs
- **Web Application**: `http://localhost:5173`
- **Health Check (via Nginx proxy)**: `http://localhost:5173/health`
- **Direct Backend Health Check**: `http://localhost:3000/health`

### Useful Docker Commands
```bash
# View running container status
docker compose ps

# Follow logs from all services
docker compose logs -f

# Stop and remove containers
docker compose down
```

---

## Option 2: Running Without Docker (Local Node.js + MongoDB)

Use this option if you want to run the backend and frontend directly on your machine with Node.js and a local MongoDB server.

### Prerequisites
- **Node.js** v20+ or v22+ and **npm**
- **MongoDB Community Server** (running locally on `mongodb://localhost:27017`)

---

### Step 1: Configure & Start the Backend (`assignment/backend`)

1. Open a terminal and install dependencies:
   ```bash
   cd assignment/backend
   npm install
   ```

2. Create `.env` from `.env.example`:
   - **Windows (PowerShell)**:
     ```powershell
     Copy-Item .env.example .env
     ```
   - **macOS / Linux**:
     ```bash
     cp .env.example .env
     ```
   Default `.env` values:
   ```env
   PORT=3000
   MONGO_URI=mongodb://localhost:27017/smartspend
   NODE_ENV=development
   LOG_LEVEL=info
   AUTH_SECRET=smartspend-local-dev-secret-key-please-change-in-prod-32
   COLLECTIVE_PSEUDONYM_SECRET=smartspend-collective-hmac-dev-secret-separate-from-auth-32
   CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
   ```

3. *(Optional)* Seed system categories, merchants, products, and rules manually (`server.js` also runs this automatically at startup):
   ```bash
   npm run seed
   ```

4. Start the backend server:
   ```bash
   npm start
   # Or with file-watch auto-reload during development:
   npm run dev
   ```
   Verify it is listening at `http://localhost:3000/health`.

---

### Step 2: Configure & Start the Frontend (`assignment/frontend`)

1. Open a **second terminal** and install dependencies:
   ```bash
   cd assignment/frontend
   npm install
   ```

2. Create `.env` from `.env.example`:
   - **Windows (PowerShell)**:
     ```powershell
     Copy-Item .env.example .env
     ```
   - **macOS / Linux**:
     ```bash
     cp .env.example .env
     ```
   Default `.env` value:
   ```env
   VITE_API_BASE_URL=http://localhost:3000
   ```

3. Start the frontend Vite dev server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173` in your browser. *(Note: Vite also configures a `/api` and `/health` proxy to `http://localhost:3000` in `vite.config.ts`.)*

---

## Running Tests & Type Checks

### Backend Integration Tests (Vitest + Supertest)
Requires local MongoDB running on `mongodb://localhost:27017` (runs isolated against `smartspend_mern_test`):
```bash
cd assignment/backend
npm test
```

### Frontend Type Check, Build & Tests (Vitest + Testing Library)
```bash
cd assignment/frontend
npm run typecheck
npm run build
npm test
```

---

## Core API Overview

| Area | Endpoints |
| :--- | :--- |
| **Health** | `GET /health` |
| **Auth & Users** | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/users/me` |
| **Onboarding & Settings** | `GET /api/onboarding`, `POST /api/onboarding`, `GET /api/preferences`, `PUT /api/preferences/:key` |
| **Accounts** | `GET /api/accounts`, `POST /api/accounts`, `POST /api/accounts/relationships` |
| **Statements & Jobs** | `POST /api/statements/preview`, `POST /api/statements/upload`, `GET /api/documents`, `GET /api/documents/:id/download`, `GET /api/jobs`, `POST /api/jobs/:jobId/retry` |
| **Transactions** | `GET /api/transactions`, `GET /api/transactions/export`, `POST /api/transactions`, `POST /api/transactions/bulk-correct`, `GET /api/transactions/:id/details`, `PATCH /api/transactions/:id`, `POST /api/transactions/:id/correct`, `POST /api/transactions/:id/lifecycle` |
| **Duplicates & Entities** | `GET /api/duplicates`, `POST /api/duplicates/:linkId/confirm`, `POST /api/duplicates/:linkId/reject`, `GET /api/entities`, `POST /api/entities`, `POST /api/entities/:id/aliases` |
| **Categories & Intelligence** | `GET /api/categories`, `POST /api/categories`, `PATCH /api/categories/:id`, `GET /api/categories/intelligence/catalogue`, `POST /api/categories/intelligence/predict`, `GET /api/categories/collective/consent`, `PUT /api/categories/collective/consent` |
| **Rules & Conflicts** | `GET /api/rules`, `POST /api/rules`, `PATCH /api/rules/:id`, `GET /api/rules/:id/versions`, `GET /api/rules/conflicts`, `POST /api/rules/:id/reclassify`, `POST /api/rules/:id/disable`, `POST /api/rules/:id/enable` |
| **Reconciliation & Summary** | `GET /api/relationships`, `POST /api/relationships/split`, `POST /api/relationships/:id/confirm`, `POST /api/relationships/:id/reject`, `POST /api/reconciliation/run`, `GET /api/summary/net-spend` |

---

## Quick Usage Notes
- **First Login**: On a fresh container/database, click **Create an account** on `/register` to register your first user, then complete or skip the onboarding wizard.
- **Custom Theme & Dark Mode**: Use the Sun/Moon toggle in the top bar for instant Light/Dark switching, or open **Accounts & Settings → Appearance & Custom Theme** to pick presets or any custom `#HEX` accent color.
- **Port Conflicts**: If running Docker (`Option 1`), make sure nothing else is bound to ports `3000` or `5173` on your host machine.
