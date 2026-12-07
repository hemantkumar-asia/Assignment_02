# SmartSpend Backend (Express + Mongoose + MongoDB)

SmartSpend is a payment and credit card statement analyzer backend built on an **Express 5 + Mongoose + MongoDB** MVC architecture. It ingests multi-format bank, UPI, and credit card statements, deduplicates records into a canonical ledger, classifies events and categories using a rule and intelligence engine, and reconciles transfers, refunds, reversals, and card settlements.

## Key Functions & Capabilities

- **Authentication & Tenant Isolation:** User registration and sign-in with scrypt password hashing, HS256 JWT bearer authentication, and strict per-user data isolation.
- **Onboarding & Preferences:** Stores default reporting currency, financial profile segment (`PERSONAL`, `SALARIED`, `FREELANCE`, `BUSINESS`, `STUDENT`), duplicate/cross-source date windows, and per-user preferences (such as UI theme settings).
- **Accounts & Account Links:** Manages bank accounts, credit cards, UPI wallets, cash, loan, and investment accounts along with account relationships (such as `UPI_LINKED_BANK` and `CREDIT_CARD_AUTOPAY_BANK`).
- **Statement Ingestion & Pre-Commit Preview:** Parses and validates CSV, XLS/XLSX, PDF (including encrypted PDFs), and JSON statements via Multer, detects duplicate files by content checksum, tracks processing jobs, and supports job retry and original document downloads.
- **7-Tier Transaction Identification & Duplicate Review:** Uses strict fingerprints, extracted UTR/payment references, fuzzy token/Levenshtein description matching, and lifecycle correlation (`PENDING`, `POSTED`, `REVERSED`, `CANCELLED`) to merge or flag `POTENTIAL_DUPLICATE` items for manual confirmation or separation.
- **Entity, Category & Versioned Rule Engine:** Recognizes merchants and aliases, maintains hierarchical parent/child categories, runs prioritized rules with immutable version history (`RuleVersion`), detects rule conflicts, and supports bulk reclassification and historical rule re-evaluation.
- **Category Intelligence & Feedback:** Learns from user corrections (`UserCategoryPattern`), links merchants to products and categories, and supports opt-in pseudonymized collective graph predictions.
- **Reconciliation & Net Spend Calculation:** Automatically and manually links `REVERSAL`, `REFUND` (including partial refunds), `INTERNAL_TRANSFER`, `BANK_TO_UPI`, `CREDIT_CARD_SETTLEMENT` (including FIFO partial settlements), and `SPLIT_PAYMENT` relationships, computing net spend per currency with full `DecisionEvidence` and `AuditLog` traceability.
- **Transaction Search & Export:** Supports filtered, sorted, paginated ledger queries with aggregated credit/debit/review totals, bulk corrections, and CSV/XLSX exports.

## Folder Structure (MVC)

- `config/`: Environment loader (`env.js`) and MongoDB connection manager (`db.js`)
- `models/`: 30 Mongoose schemas across 8 domain modules (`User`, `Account`, `Ingestion`, `Transaction`, `Entity`, `CategoryRule`, `Audit`, `Intelligence`)
- `controllers/`: Express request/response handlers (`auth`, `preference`, `account`, `import`, `transaction`, `duplicate`, `entity`, `category`, `rule`, `reconciliation`)
- `routes/`: Versioned API routers mounted under `/api` with JWT authentication middleware (`index.js`)
- `services/`: Core domain and engine services (`identification`, `entity`, `understanding`, `categorization`, `category-intelligence`, `collective-intelligence`, `reconciliation`, `knowledge`, `decision`, `engine`)
- `middleware/`: Auth verification, Zod body validation, Multer upload handling, and centralized error formatting
- `utils/`: Arbitrary-precision decimal helpers, JWT/hashing utilities, lifecycle state machine, response normalizers, and validation schemas
- `scripts/`: Database seeding (`seed.js`)
- `tests/`: End-to-end API integration test suite (`vitest` + `supertest`)

## Main API Modules

- `GET /health` — Service and MongoDB readiness check
- `/api/auth/*`, `/api/users/*` — Registration, login, and user profile
- `/api/onboarding`, `/api/preferences/*` — Workspace onboarding and user preferences
- `/api/accounts/*` — Account creation and account-to-account linking
- `/api/statements/*`, `/api/documents/*`, `/api/jobs/*` — Statement preview, upload, file downloads, and job retries
- `/api/transactions/*` — Creation, batch import, search, pagination, details, corrections, bulk updates, evidence, and CSV/XLSX export
- `/api/duplicates/*` — Pending duplicate queue with confirm/reject resolution
- `/api/entities/*`, `/api/categories/*`, `/api/rules/*` — Entities/aliases, category tree, predictions, versioned rules, conflicts, and feedback
- `/api/relationships/*`, `/api/reconciliation/run`, `/api/summary/net-spend` — Reconciliation execution, link confirmation/rejection, manual split linking, and net spend summary

## Setup & Running Locally

1. Copy `.env.example` to `.env` and configure `MONGO_URI`, `AUTH_SECRET`, and `COLLECTIVE_PSEUDONYM_SECRET`.
2. Install dependencies and start the server:

```bash
npm install
npm run seed      # Seeds system categories, entities, and default rules
npm run dev       # Starts API with watch mode on PORT=3000
npm start         # Starts production Express server
npm test          # Runs Vitest + Supertest integration tests (smartspend_mern_test)
```
